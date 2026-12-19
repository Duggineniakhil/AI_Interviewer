"""Optional private audio recording with LiveKit Egress and S3-compatible storage."""

import asyncio
import os

from aiohttp import ClientError
from livekit import api

from database import DB, Attempt, Recording

from telemetry import emit

ERRORS = (api.TwirpError, ClientError, OSError, ValueError)


def configuration():
    fields = ("BUCKET", "ACCESS_KEY", "SECRET")
    values = {field.lower(): os.getenv("RECORDING_S3_" + field) for field in fields}
    if not all(values.values()):
        return None
    return dict(
        values,
        region=os.getenv("RECORDING_S3_REGION", "us-east-1"),
        endpoint=os.getenv("RECORDING_S3_ENDPOINT", ""),
        force_path_style=bool(os.getenv("RECORDING_S3_ENDPOINT")),
    )


def allowed(sid, generation):
    with DB() as db:
        attempt = db.get(Attempt, sid)
        return (
            attempt
            and attempt.generation == generation
            and attempt.status == "in_progress"
            and bool(attempt.recording_consent_at)
        )


async def begin_recording(sid, generation, room):
    config = configuration()
    if not config or not await asyncio.to_thread(allowed, sid, generation):
        return None
    path = f"interviews/{sid}/{generation}.ogg"
    try:
        async with asyncio.timeout(8), api.LiveKitAPI() as lk:
            info = await lk.egress.start_room_composite_egress(
                api.RoomCompositeEgressRequest(
                    room_name=room,
                    audio_only=True,
                    file_outputs=[
                        api.EncodedFileOutput(
                            file_type=api.EncodedFileType.OGG,
                            filepath=path,
                            disable_manifest=True,
                            s3=api.S3Upload(**config),
                        )
                    ],
                )
            )
        if not info.egress_id:
            return None
        try:
            await asyncio.to_thread(save_recording, sid, generation, path, info.egress_id)
        except Exception:
            await stop_recording(info.egress_id, sid)
            raise
        if not await asyncio.to_thread(allowed, sid, generation):
            await stop_recording(info.egress_id, sid)
            return None
        return info.egress_id
    except ERRORS:
        emit(sid, "recording_start_error")
        return None


def save_recording(sid, generation, path, egress_id):
    with DB.begin() as db:
        db.add(Recording(id=egress_id, session_id=sid, generation=generation, object_key=path))


async def stop_recording(egress_id, sid=None):
    if not egress_id:
        return
    try:
        async with asyncio.timeout(6), api.LiveKitAPI() as lk:
            await lk.egress.stop_egress(api.StopEgressRequest(egress_id=egress_id))
    except ERRORS:
        emit(sid, "recording_stop_unconfirmed")


def store(config):
    import boto3
    from botocore.config import Config

    return boto3.client(
        "s3",
        endpoint_url=config["endpoint"] or None,
        region_name=config["region"],
        aws_access_key_id=config["access_key"],
        aws_secret_access_key=config["secret"],
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": "path" if config["force_path_style"] else "auto"},
        ),
    )


def discard(paths):
    """Remove stored audio for deleted interviews. Returns False when files may remain."""
    config = configuration()
    if not config or not paths:
        return True
    try:
        client = store(config)
        for at in range(0, len(paths), 1000):
            client.delete_objects(
                Bucket=config["bucket"],
                Delete={"Objects": [{"Key": key} for key in paths[at:at + 1000]], "Quiet": True},
            )
        return True
    except Exception:
        emit(None, "recording_delete_error")
        return False


def sign_url(config, path):
    return store(config).generate_presigned_url(
        "get_object", Params={"Bucket": config["bucket"], "Key": path}, ExpiresIn=300
    )


async def playback(room, records):
    config = configuration()
    if not config or not records:
        return []
    try:
        async with asyncio.timeout(6), api.LiveKitAPI() as lk:
            response = await lk.egress.list_egress(api.ListEgressRequest(room_name=room))
    except ERRORS:
        return []
    links = []
    for info in response.items:
        path = records.get(info.egress_id)
        if path and info.status == api.EgressStatus.EGRESS_COMPLETE and info.file_results:
            file = info.file_results[0]
            start = file.started_at or info.started_at
            if start and file.duration:
                links.append(
                    {
                        "url": await asyncio.to_thread(sign_url, config, path),
                        "start_ms": start // 1_000_000,
                        "end_ms": (start + file.duration) // 1_000_000,
                    }
                )
    return links
