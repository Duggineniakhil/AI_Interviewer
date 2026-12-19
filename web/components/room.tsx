"use client";

import { createLocalAudioTrack, LocalAudioTrack, Room, RoomEvent, Track } from "livekit-client";
import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, clock, errorText, terminal } from "@/lib/api";
import type { CandidateAuth, CandidateState } from "@/components/candidate";
import { departure, tabRule } from "@/lib/visibility";

type Connection = { room: Room; mic: LocalAudioTrack; generation?: number; retries: number; hidden: boolean; recovering:boolean; release?:()=>void };
type Speaker = {id:string; agent:boolean; text:string; question?:string};
const bars=[.45,.8,1,.65,.9,.5];

export function VoiceRoom({auth,initial,path}: {auth:CandidateAuth; initial:CandidateState; path:string}) {
  const router=useRouter();
  const container=useRef<HTMLDivElement>(null);
  const log=useRef<HTMLOListElement>(null);
  const subtitle=useRef<HTMLParagraphElement>(null);
  const question=useRef("");  // Id of the interviewer's latest line: one transcript entry per answer.
  const connection=useRef<Connection|null>(null);
  const starting=useRef(false);
  const alive=useRef(true);
  const [active,setActive]=useState(false), [busy,setBusy]=useState(false);
  const [muted,setMuted]=useState(false), [audioBlocked,setAudioBlocked]=useState(false);
  const [status,setStatus]=useState(initial.status==="invited"?"Ready to start":"Ready to resume");
  const [agent,setAgent]=useState("idle"), [speakers,setSpeakers]=useState({agent:0,user:0});
  const [caption,setCaption]=useState(""), [messages,setMessages]=useState<Speaker[]>([]);
  const [elapsed,setElapsed]=useState(initial.elapsed_active_ms);
  const [section,setSection]=useState(initial.section);
  const [sections,setSections]=useState(initial.sections);
  const [confirmEnd,setConfirmEnd]=useState(false);
  const [thinking,setThinking]=useState(false);
  const [error,setError]=useState("");
  const [warnings,setWarnings]=useState(initial.departures || 0);
  const reduced=useReducedMotion();
  const total=(initial.duration_min||auth.duration_min||12)*60_000;

  const call=useCallback(function call<T>(suffix="",body?:object,keepalive=false) {
    return api<T>("sessions/"+auth.id+suffix,{token:auth.token,body,keepalive});
  },[auth.id,auth.token]);

  const disconnect=useCallback(async (end:boolean, navigation=false) => {
    const current=connection.current;
    if (!current) return;
    connection.current=null;
    current.release?.();
    current.mic.stop();
    void current.room.disconnect();
    if (navigation) {
      if (current.generation) void call("/pause",{generation:current.generation},true).catch(()=>{});
      return;
    }
    setActive(false);setBusy(true);setAudioBlocked(false);setConfirmEnd(false);setAgent("idle");setSpeakers({agent:0,user:0});
    try {
      const result=current.generation ? await call<CandidateState>(end?"/end":"/pause",{generation:current.generation},true) : null;
      if (result && terminal(result.status)) router.replace(path+"/done");
      else setStatus("Paused. Resume within three minutes.");
    } catch(err) {setError(errorText(err));setStatus("Disconnected. Check your session before resuming.");}
    finally {setBusy(false);}
  },[call,path,router]);

  useEffect(() => {
    alive.current=true;
    const unload=()=>void disconnect(false,true);
    const visibility=()=>{
      const current=connection.current;
      if (!current || !departure(current,document.hidden,
        navigator.onLine && current.room.state==="connected",
        Array.from(current.room.remoteParticipants.values()).some(p=>p.isAgent))) return;
      const generation=current.generation;
      const body={generation,event_id:crypto.randomUUID()};
      async function report(retry:boolean) {
        try {
          const result=await call<Pick<CandidateState,"status"|"departures">>("/tab-blur",body,true);
          if (connection.current!==current || current?.generation!==generation) return;
          if (terminal(result.status)) {
            await disconnect(false,true);
            router.replace(path+"/done");
          } else setWarnings(n=>Math.max(n,result.departures));
        } catch {
          if (retry && current && current===connection.current && current.generation===generation &&
              !current.recovering && navigator.onLine && current.room.state==="connected") void report(false);
        }
      }
      void report(true);
    };
    window.addEventListener("pagehide",unload);
    document.addEventListener("visibilitychange",visibility);
    return ()=>{
      alive.current=false;unload();
      window.removeEventListener("pagehide",unload);
      document.removeEventListener("visibilitychange",visibility);
    };
  },[call,disconnect,path,router]);

  useEffect(() => {
    if (!active) return;
    let checking=false;
    const timer=setInterval(async ()=>{
      const current=connection.current;
      if (!current || checking || !current.generation) return;
      checking=true;
      try {
        const snapshot=await call<CandidateState>();
        if (current!==connection.current) return;
        setElapsed(snapshot.elapsed_active_ms);
        setWarnings(n=>Math.max(n,snapshot.departures||0));
        setSection(snapshot.section);setSections(snapshot.sections);
        if (terminal(snapshot.status)) {await disconnect(false,true);router.replace(path+"/done");}
        else if (snapshot.status==="interrupted") {
          current.recovering=true;
          if (current.retries++) {
            await disconnect(false);
            setError("The interviewer couldn’t connect. Resume to try again within three minutes.");
            return;
          }
          setStatus("Restoring the interviewer…");
          try {current.generation=(await call<{generation:number}>("/dispatch",{})).generation;current.recovering=false;}
          catch(err) {await disconnect(false);setError(errorText(err));}
        }
      } catch(err) {if (current===connection.current) setError(errorText(err));}
      finally {checking=false;}
    },4000);
    return ()=>clearInterval(timer);
  },[active,call,disconnect,path,router]);

  useEffect(()=>{
    if (!active || status!=="Connected") return;
    const second=setInterval(()=>{if(connection.current?.generation && !connection.current.recovering)setElapsed(value=>value+1000);},1000);
    return ()=>clearInterval(second);
  },[active,status]);

  async function join() {
    if (starting.current || connection.current) return;
    if (!navigator.locks) return connect();
    await navigator.locks.request("viva-room-"+auth.id,{ifAvailable:true},async lock=>{
      if (!lock) return setError("This interview is already open in another tab. Return to that tab to continue.");
      if (!alive.current) return;
      await connect();
      const current=connection.current;
      if (current) await new Promise<void>(resolve=>{current.release=resolve;});
    });
  }

  async function connect() {
    starting.current=true;setBusy(true);setError("");setStatus("Connecting…");
    let current:Connection|undefined;
    try {
      const mic=await createLocalAudioTrack({echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1});
      if (!alive.current || document.hidden) {
        mic.stop();
        if (alive.current) setStatus("Return to this tab and start again.");
        return;
      }
      const room=new Room();
      current={room,mic,retries:0,hidden:document.hidden,recovering:false};
      connection.current=current;
      const valid=()=>connection.current===current;
      room.on(RoomEvent.TrackSubscribed,track=>{if(valid() && track.kind===Track.Kind.Audio) container.current?.append(track.attach());});
      room.on(RoomEvent.TrackUnsubscribed,track=>track.detach().forEach(el=>el.remove()));
      room.on(RoomEvent.AudioPlaybackStatusChanged,()=>{if(valid())setAudioBlocked(!room.canPlaybackAudio);});
      room.on(RoomEvent.Reconnecting,()=>{if(valid()){current!.recovering=true;setStatus("Reconnecting…");}});
      room.on(RoomEvent.Reconnected,()=>{if(valid()){current!.recovering=false;setStatus("Connected");}});
      room.on(RoomEvent.Disconnected,()=>{if(valid())void disconnect(false);});
      room.on(RoomEvent.ParticipantConnected,p=>{
        if(valid() && p.isAgent) setStatus("Connected");
      });
      room.on(RoomEvent.ActiveSpeakersChanged,list=>{
        if (valid()) setSpeakers({
          agent:list.find(p=>p.identity!==room.localParticipant.identity)?.audioLevel||0,
          user:list.find(p=>p.identity===room.localParticipant.identity)?.audioLevel||0,
        });
      });
      room.on(RoomEvent.ParticipantAttributesChanged,(attributes,participant)=>{
        if(!valid() || !participant.isAgent) return;
        if("viva.state" in attributes) setThinking(attributes["viva.state"]==="thinking");
        if(attributes["lk.agent.state"]) {setAgent(attributes["lk.agent.state"]);setStatus("Connected");}
      });
      room.registerTextStreamHandler("lk.transcription",async(reader,who)=>{
        const fromAgent=who.identity!==room.localParticipant.identity;
        // The interviewer's stream is marked unfinished until it closes, and is read as it
        // arrives. Only unfinished text of the candidate's own speech is skipped.
        if(!fromAgent && reader.info.attributes?.["lk.transcription_final"]==="false") return;
        const id=reader.info.id;
        if(fromAgent) question.current=id;
        let text="";
        // The interviewer's words arrive as they are spoken, so show them as they come.
        for await (const chunk of reader) {
          text+=chunk;
          const shown=text.trim();
          if(!valid() || !shown) continue;
          // The interviewer's words are subtitles under the orb. The panel is the candidate's own words.
          if(fromAgent) {setCaption(shown);continue;}
          setMessages(prev=>{
            if(prev.some(m=>m.id===id)) return prev.map(m=>m.id===id?{...m,text:shown}:m);
            // The recogniser returns one answer in several pieces. Show them as one entry.
            const last=prev[prev.length-1];
            if(last && last.question===question.current) return [...prev.slice(0,-1),{...last,text:last.text+" "+shown}];
            return [...prev,{id,agent:false,text:shown,question:question.current}];
          });
        }
      });
      const credentials=await call<{url:string;token:string}>("/token",{});
      if(!valid())return;
      await room.connect(credentials.url,credentials.token);
      if(!valid()){void room.disconnect();return;}
      await room.localParticipant.publishTrack(mic);
      if(!valid())return;
      if(document.hidden) throw new Error("Keep this tab visible while connecting.");
      current.generation=(await call<{generation:number}>("/dispatch",{})).generation;
      if(!valid()) {
        void call("/pause",{generation:current.generation},true).catch(()=>{});
        return;
      }
      const interviewer=Array.from(room.remoteParticipants.values()).find(p=>p.isAgent);
      setMuted(false);setActive(true);
      setAgent(interviewer?.attributes["lk.agent.state"]||"idle");
      setStatus(interviewer?"Connected":"Waiting for interviewer…");
      // A request for the interviewer is occasionally lost. Ask once more instead of waiting it out.
      const joining=current;
      setTimeout(async()=>{
        if(connection.current!==joining || joining.recovering || Array.from(room.remoteParticipants.values()).some(p=>p.isAgent)) return;
        joining.recovering=true;
        try {joining.generation=(await call<{generation:number}>("/dispatch",{})).generation;}
        catch {/* The regular status check takes over. */}
        finally {joining.recovering=false;}
      },8000);
    } catch(err) {
      if (current && connection.current===current) {
        connection.current=null;current.mic.stop();void current.room.disconnect();
      }
      if(alive.current) {setError(errorText(err));setStatus("Ready to reconnect");}
    } finally {starting.current=false;if(alive.current)setBusy(false);}
  }

  async function mute() {
    const current=connection.current;
    if(!current)return;
    try {
      if(muted)await current.mic.unmute();
      else await current.mic.mute();
      if (connection.current===current)setMuted(!muted);
    } catch(err) {setError(errorText(err));}
  }
  useEffect(()=>{log.current?.scrollTo({top:log.current.scrollHeight});},[messages]);
  useEffect(()=>{subtitle.current?.scrollTo({top:subtitle.current.scrollHeight});},[caption]);
  const speaking=!active||status!=="Connected"?status:agent==="speaking"?"Interviewer speaking":muted?"Microphone muted":speakers.user>.02?"You’re speaking":thinking||agent==="thinking"?"Preparing the next question":"Listening";
  // Your words appear a moment after each sentence, so show that you are being heard meanwhile.
  const hearing=active && !muted && agent!=="speaking" && speakers.user>.02;
  const motionLevel=Math.max(speakers.agent,muted?0:speakers.user);
  const listening=active && status==="Connected" && agent!=="speaking" && agent!=="thinking" && !thinking;
  return <main className="voice-room" data-active={active} data-state={listening?"listening":"speaking"}>
    <header className="room-top"><div><p className="eyebrow">Viva voice interview</p><strong>{auth.title}</strong>{section && sections ? <p className="room-section">Section {section} of {sections}</p> : null}</div><div><p className="mono">{clock(elapsed)} / {clock(total)}</p><progress aria-label="Interview time elapsed" max={total} value={Math.min(elapsed,total)}/></div></header>
    <div ref={container}/>
    <div className="room-body">
    <section className="room-center">
      <div className="room-prompt">
      <div className="orb" aria-hidden="true">
        <motion.span className="orb-core" animate={{scale:reduced?1:1+Math.min(motionLevel*1.6,.32)}} transition={{duration:.18,ease:"easeOut"}}/>
        <span className="wave">{bars.map((bar,index)=><motion.i key={index} animate={{scaleY:reduced?bar:.25+bar*(.3+Math.min(3*motionLevel,.75))}} transition={{duration:.17,ease:"easeOut"}}/>)}</span>
      </div>
      <p className="eyebrow room-state" role="status">{speaking}</p>
      {active ? <p className="room-question" data-live={agent==="speaking"} ref={subtitle} aria-live="off">{caption || "Your interviewer will speak first."}</p> : <h1>Your interview room</h1>}
      {active && <p className="subtle">Say “repeat” to hear the current question again.</p>}
      {active && !warnings && <div className="tab-warning" role="note">
        <strong>Tab warnings · 0 of 3</strong>
        <p>Keep this tab visible. A fourth departure ends the interview and flags it for review. Connection interruptions don’t count.</p>
      </div>}
      {!active && <p className="subtle">Audio is shared only after you start. Use Pause to resume within three minutes.</p>}
      {!active && <p className="tab-rule">{tabRule}</p>}
      {warnings>0 && warnings<4 && <div key={warnings} className="tab-warning" role="alert">
        <strong>Warning {warnings} of 3 · Interview tab hidden</strong>
        <p>{warnings===3?"Leaving again will end your interview and flag it for review.":"Keep this tab visible. The fourth departure ends your interview."}</p>
      </div>}
      {error && <p className="notice" role="alert">{error}</p>}
      <div className="actions room-actions">
        {!active && <button className="button primary" disabled={busy} onClick={join}>{busy?"Connecting…":initial.status==="invited"&&elapsed===0?"Start interview":"Resume interview"}</button>}
        {active && <><button className="button outline" aria-pressed={muted} onClick={mute}>{muted?"Unmute":"Mute"}</button><button className="button outline" onClick={()=>disconnect(false)}>Pause</button><button className="button outline end-call" onClick={()=>setConfirmEnd(true)}>End interview</button></>}
        {audioBlocked && <button className="button primary" onClick={()=>void connection.current?.room.startAudio().catch(err=>setError(errorText(err)))}>Enable audio</button>}
      </div>
      </div>
      {confirmEnd && active && <div className="room-confirm"><p>End this interview permanently?</p><div className="actions"><button className="button outline" onClick={()=>setConfirmEnd(false)}>Keep talking</button><button className="button primary" onClick={()=>{setConfirmEnd(false);void disconnect(true);}}>End now</button></div></div>}
    </section>
    {active && <aside className="room-transcript" aria-label="Your answers">
      <h2>Your answers</h2>
      {messages.length || hearing ? <ol ref={log}>{messages.map(m=><li key={m.id}><span>{m.text}</span></li>)}
        {hearing && <li className="room-hearing"><span>Speaking…</span></li>}</ol>
        : <p className="room-transcript-empty">What you say appears here, a moment after each sentence.</p>}
    </aside>}
    </div>
  </main>;
}
