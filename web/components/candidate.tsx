"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, clock, errorText, terminal, type SessionStatus } from "@/lib/api";
import { Notice, VoicePhoto, Wordmark } from "@/components/chrome";
import { VoiceRoom } from "@/components/room";
import { tabRule } from "@/lib/visibility";

export type Invitation = {title: string; duration_min: number; consent: string; version: string; recording_available: boolean};
export type CandidateAuth = {id: string; token: string; title: string; duration_min?: number};
export type CandidateState = {status: SessionStatus; consented: boolean; elapsed_active_ms: number; duration_min?: number; section?: number | null; sections?: number; departures:number; suspicion:boolean; start_failed?:boolean};

function stored(slug:string): CandidateAuth | null {
  try {return JSON.parse(localStorage.getItem("viva:"+slug)||"null");} catch {return null;}
}

export function CandidateFlow({slug,stage}: {slug:string; stage:string}) {
  const router=useRouter();
  const path="/i/"+encodeURIComponent(slug);
  const [auth,setAuth]=useState<CandidateAuth|null>(null);
  const [state,setState]=useState<CandidateState>();
  const [invite,setInvite]=useState<Invitation>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [ready,setReady]=useState(false);
  useEffect(() => {
    let active=true;
    async function setup() {
      try {
        const saved=stored(slug);
        const current=saved && await api<CandidateState>("sessions/"+saved.id,{token:saved.token});
        if (!active) return;
        setAuth(saved);
        if (current) setState(current);
        if (current && terminal(current.status) && stage!=="done") return router.replace(path+"/done");
        if (!saved && stage!=="entry") return router.replace(path);
        if (saved && !current?.consented && stage!=="consent") return router.replace(path+"/consent");
        if (current?.consented && ["entry","consent","done"].includes(stage) && !terminal(current.status)) return router.replace(path+"/check");
        if (stage==="entry" || stage==="consent") {
          const details=await api<Invitation>("public/"+encodeURIComponent(slug));
          if (!active) return;
          setInvite(details);
        }
        setReady(true);
      } catch(err) {
        if (active) setError(errorText(err));
      }
    }
    void setup();
    return () => {active=false;};
  },[path,router,slug,stage]);

  async function submit(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    setBusy(true);setError("");
    try {
      if (stage==="entry" && invite) {
        const data=await api<{id:string;token:string}>("public/"+encodeURIComponent(slug)+"/sessions",{body:{name:fields.get("name"),email:fields.get("email")}});
        localStorage.setItem("viva:"+slug,JSON.stringify({...data,title:invite.title,duration_min:invite.duration_min}));
        router.push(path+"/consent");
      } else if (auth && invite) {
        await api("sessions/"+auth.id+"/consent",{token:auth.token,body:{accepted:true,version:invite.version,record:fields.get("record")==="on"}});
        router.push(path+"/check");
      }
    } catch(err) {setError(errorText(err));} finally {setBusy(false);}
  }

  if (stage==="room" && ready && auth && state) return <VoiceRoom auth={auth} initial={state} path={path}/>;
  const step=["entry","consent","check","room","done"].indexOf(stage);
  return <div className="product candidate-flow">
    <header className="site-header wrap"><Wordmark/><span className="subtle">Voice interview</span></header>
    <main className="entry-wrap wrap">
      <VoicePhoto photo={stage==="check"?"headphones":stage==="consent"?"candidate":stage==="done"?"wave":"hello"} label={stage==="done"?"Session ended":"Voice only · No camera"}/>
      <div className="entry-copy">
        {stage!=="done" && <ol className="setup-steps" aria-label="Interview progress">
          {["Details","Consent","Microphone","Room"].map((name,i)=><li key={name} aria-current={i===step?"step":undefined} data-reached={i<=step}>{name}</li>)}
        </ol>}
        {stage!=="entry" && auth && <p className="role-name">{auth.title}</p>}
        <h1>{stage==="done" ? state?.suspicion?"Interview ended.":state?.status==="abandoned"?"Session expired.":"Thank you." : stage==="check"?"Check your microphone.":stage==="consent"?"Before you begin.":invite?.title||auth?.title||"Interview"}</h1>
        <p className="lead">{stage==="done" ? state?.status==="abandoned" ? "The three-minute resume window has expired." : "Your interview is complete. The recruiter can review your transcript." : stage==="check" ? "Use headphones if you can. This check stays on your device." : stage==="consent" ? "Read how your interview data will be used before entering the room." : invite ? invite.duration_min+" minutes · Voice only" : ""}</p>
      <div className="stack">
        {stage==="done" && state?.start_failed && <button className="button primary" onClick={()=>{
          if (stored(slug)?.id===auth?.id) localStorage.removeItem("viva:"+slug);
          router.replace(path);
        }}>Start a new attempt</button>}
        {stage==="done" && state?.suspicion && <p className="notice" role="alert">The interview tab was hidden four times. This session was flagged for review. Please contact the recruiter if there was a technical issue.</p>}
        <Notice>{error || (!ready ? "Loading interview…" : "")}</Notice>
        {ready && stage==="entry" && <form className="paper stack" onSubmit={submit}>
          <label>Full name<input name="name" autoComplete="name" required maxLength={500}/></label><label>Email<input name="email" autoComplete="email" type="email" required/></label>
          <button className="button primary" disabled={busy}>Continue</button>
        </form>}
        {ready && stage==="consent" && invite && <form className="paper stack" onSubmit={submit}>
          <p>{invite.consent}</p>
          <p className="notice">{tabRule}</p>
          <label className="check"><input type="checkbox" required/>I agree to the AI interview and transcript processing.</label>
          {invite.recording_available && <label className="check"><input name="record" type="checkbox"/>I also agree to audio recording for recruiter playback.</label>}
          <button className="button primary" disabled={busy}>Continue to microphone check</button>
        </form>}
        {ready && stage==="check" && <MicCheck path={path} resume={state?.status!=="invited"}/>}
      </div></div>
    </main>
  </div>;
}

function MicCheck({path,resume}: {path:string; resume:boolean}) {
  const [level,setLevel]=useState(0);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const operation=useRef<AbortController|null>(null);
  useEffect(() => () => operation.current?.abort(),[]);
  async function check() {
    const controller=new AbortController();
    operation.current=controller;
    let stream:MediaStream|undefined,context:AudioContext|undefined;
    setBusy(true);setStatus("Allow microphone access when prompted.");
    try {
      context=new AudioContext();await context.resume();
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      const analyser=context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const data=new Float32Array(analyser.fftSize);
      let peak=0;
      setStatus("Speak for five seconds.");
      const until=performance.now()+5000;
      while (performance.now()<until && !controller.signal.aborted) {
        analyser.getFloatTimeDomainData(data);
        const volume=Math.min(1,4*Math.max(...data.map(Math.abs)));
        peak=Math.max(peak,volume);
        setLevel(volume);
        await new Promise(resolve=>setTimeout(resolve,60));
      }
      if (!controller.signal.aborted) setStatus(peak>.04?"Audio detected. Microphone is off.":"Low signal. Check your microphone and try again.");
    } catch(err) {if (!controller.signal.aborted) setStatus(errorText(err));}
    finally {
      stream?.getTracks().forEach(track=>track.stop());void context?.close();
      if (!controller.signal.aborted) {setBusy(false);setLevel(0);}
    }
  }
  return <section className="paper stack"><label>Microphone level<meter className="level" min={0} max={1} value={level}/></label>
    <button className="button outline" disabled={busy} onClick={check}>{busy?"Checking…":"Check microphone"}</button>
    <Notice>{status}</Notice>
    {!busy && <Link className="button primary" href={path+"/room"}>{resume?"Continue to resume":"Continue to interview"}</Link>}
  </section>;
}
