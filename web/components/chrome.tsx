import Link from "next/link";
import Image from "next/image";

export function VoicePhoto({photo, label}: {photo:string; label:string}) {
  return <div className="voice-photo">
    <Image src={"/"+photo+".jpg"} alt="" fill sizes="(max-width: 720px) 94vw, 510px" loading="eager"/>
    <div className="photo-caption"><span>{label}</span>
      <span className="signal" aria-hidden="true">
        {[10,18,28,16,22,34,17,26,13,19,9].map((height,i)=>
          <i key={i} style={{height,animationDelay:-i*.23+"s"}}/>)}
      </span>
    </div>
  </div>;
}

export function Wordmark() {
  return <Link className="wordmark" href="/" aria-label="Samvad home"><span className="brand-mark" aria-hidden="true"><i/><i/><i/></span>Samvad</Link>;
}

export function Notice({ children }: {children?: React.ReactNode}) {
  return children ? <p className="notice" role="status">{children}</p> : null;
}

export function Status({ value }: {value: string}) {
  return <span className="status" data-status={value}>{value.replaceAll("_", " ")}</span>;
}
