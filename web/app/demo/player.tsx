"use client";
import { useRef, useState } from "react";

const chapters = [
  [0, "Overview"], [13, "Role and rubric"], [41, "Consent and microphone"],
  [69, "Voice interview"], [112, "Reconnect and resume"], [141, "Evidence and scoring"],
  [169, "Recruiter decision"], [184, "Ops and architecture"],
] as const;

export default function Player() {
  const video = useRef<HTMLVideoElement>(null);
  const [at, setAt] = useState(0);
  return <div className="tour-film">
    <video controls playsInline preload="metadata" ref={video} src="/tour.mp4"
      aria-label="Samvad illustrated interview walkthrough" onTimeUpdate={e=>setAt(e.currentTarget.currentTime)}>
      <track kind="captions" src="/tour.vtt" srcLang="en" label="English" default/>
    </video>
    <nav aria-label="Video chapters">
      {chapters.map(([time,label],i)=><button key={time} type="button"
        aria-current={at>=time && at<(chapters[i+1]?.[0]??Infinity) ? "step" : undefined}
        onClick={()=>{
          if (!video.current) return;
          video.current.currentTime=time;
          void video.current.play().catch(()=>video.current?.focus());
        }}>
        <span className="mono">{Math.floor(time/60)}:{String(time%60).padStart(2,"0")}</span>{label}
      </button>)}
    </nav>
  </div>;
}
