"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, clock, errorText, statusLabel, terminal, type Candidate, type Turn } from "@/lib/api";
import { Notice, Status } from "@/components/chrome";
import { Workspace } from "@/components/workspace";

type Evidence = {id: string; turn_id: string; start_ms: number; quote: string};
type Competency = {id: string; name: string; score: number | null; status: string; anchor: string | null; rationale: string | null; evidence: Evidence[]};
type Decision = {outcome: string; at: number; note: string; overrides: Record<string,number>};
type Recording = {url: string; start_ms: number; end_ms: number};
type Report = Candidate & {
  evaluation_status: string; error: string | null; recording_consented: boolean; decisions: Decision[];
  report: null | {recommendation: string; confidence: string; partial: boolean; weighted_score: number | null; flags: string[]; formula: string; competencies: Competency[]};
};

export function SessionReport({id}: {id: string}) {
  return <Workspace>{token => <ReportContent id={id} token={token}/>}</Workspace>;
}

function ReportContent({id, token}: {id: string; token: string}) {
  const [value, setValue] = useState<Report>();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [audio, setAudio] = useState<Recording[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  const path = "sessions/" + id;
  const load = useCallback(async () => {
    try {
      const [report, transcript] = await Promise.all([api<Report>(path+"/report",{token}),api<{turns:Turn[]}>(path+"/transcript",{token})]);
      setValue(report);setTurns(transcript.turns);
      if (report.recording_consented && terminal(report.status)) {
        setAudio(await api<Recording[]>(path+"/recordings",{token}).catch(() => []));
      }
    } catch (err) {setError(errorText(err));}
  }, [path,token]);
  useEffect(() => {void load();},[load]);
  useEffect(() => {
    if (!["running","queued"].includes(value?.evaluation_status || "")) return;
    const poll = setInterval(() => void load(), 4500);
    return () => clearInterval(poll);
  },[value?.evaluation_status,load]);

  async function request() {
    setBusy(true);setError("");
    try {await api(path+"/report",{token,body:{}});await load();}
    catch (err) {setError(errorText(err));} finally {setBusy(false);}
  }

  function playback(turn: Turn | undefined) {
    if (!turn?.captured_at_ms) return;
    const at = turn.captured_at_ms;
    const recording = audio.find(r => at >= r.start_ms && at < r.end_ms);
    if (recording) return async () => {
      const element=player.current;
      if (!element) return;
      try {
        if (element.src !== recording.url) element.src=recording.url;
        element.currentTime=(at-recording.start_ms)/1000;
        await element.play();
      } catch {setError("Audio could not play. Refresh to get a current playback link.");}
    };
  }

  async function decide(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const overrides: Record<string,number> = {};
    for (const [key,val] of fields) if (key.startsWith("override:") && val) overrides[key.slice(9)]=Number(val);
    setBusy(true);setError("");
    try {
      await api(path+"/decisions",{token,body:{outcome:fields.get("outcome"),note:fields.get("note"),overrides}});
      form.reset();await load();
    } catch(err) {setError(errorText(err));} finally {setBusy(false);}
  }

  if (!value) return <Notice>{error || "Loading report…"}</Notice>;
  const report=value.report;
  return <>
    <Link className="back" href="/dashboard">← All interviews</Link>
    <div className="page-heading"><div><p className="eyebrow kicker">CANDIDATE ASSESSMENT</p><h1>{value.name}</h1><p className="subtle">{value.email} · {clock(value.elapsed_active_ms)} active time</p></div><div className="actions"><Status value={value.status}/><button className="button outline" onClick={load}>Refresh</button></div></div>
    <Notice>{error}</Notice>
    <div className="report-layout">
      <div className="stack">
        {report ? <>
          <section className="assessment"><div><p className="eyebrow">SUGGESTED OUTCOME</p><h2 className="capitalize">{report.recommendation}</h2><p>{report.confidence} confidence{report.partial ? " · partial interview" : ""}</p></div><p className="report-score">{report.weighted_score ?? "—"}<small> / 4</small></p></section>
          <details className="report-rule"><summary>How the recommendation is calculated</summary><p>{report.formula}</p></details>
          {!!report.flags.length && <Notice>Review flags · {report.flags.map(statusLabel).join(", ")}</Notice>}
          {audio.length > 0 && <audio ref={player} controls preload="none" aria-label="Interview recording"/>}
          {value.recording_consented && !audio.length && <p className="subtle">Recording is processing or unavailable. Refresh to check.</p>}
          {report.competencies.map(c => <article className="paper competency" key={c.id}>
            <div className="section-head"><h2>{c.name}</h2>{c.score === null ? <Status value={c.status}/> : <span className="mono">{c.score} / 4</span>}</div>
            {c.score !== null && <div className="score-segments" role="img" aria-label={c.score+" of 4"}>{[1,2,3,4].map(s => <i key={s} data-filled={s<=c.score!}/>)}</div>}
            {c.anchor && <p><strong>{c.anchor}</strong></p>}{c.rationale && <p>{c.rationale}</p>}
            {c.evidence.map(q => {
              const play = playback(turns.find(t => t.id === q.turn_id));
              return <figure className="quote" key={q.id}><blockquote>“{q.quote}”</blockquote><figcaption>{clock(q.start_ms)} {play && <button className="text-link" onClick={play}>Play answer</button>}</figcaption></figure>;
            })}
          </article>)}
        </> : <div className="paper stack"><h2>Evaluation</h2><p>{value.error || (terminal(value.status) ? statusLabel(value.evaluation_status) : "Available after the interview ends.")}</p>
          {terminal(value.status) && ["failed","unrequested"].includes(value.evaluation_status) && <button className="button primary" disabled={busy} onClick={request}>{value.evaluation_status==="failed" ? "Retry evaluation" : "Request evaluation"}</button>}
        </div>}
        <details className="paper" open={!report}><summary>Transcript <span className="subtle">({turns.length} turns)</span></summary>
          <ol className="transcript">{turns.map(turn => {
            const play=playback(turn);
            return <li key={turn.id}><span className="mono">{clock(turn.started_ms)}</span><div><strong>{turn.speaker==="agent"?"Interviewer":"Candidate"}</strong> <span className="subtle">{turn.kind}{turn.interrupted?" · interrupted":""}</span><p>{turn.text}</p>{play && <button className="text-link" onClick={play}>Play turn</button>}</div></li>;
          })}</ol>
        </details>
      </div>
      {terminal(value.status) && <aside className="stack"><form onSubmit={decide} className="paper stack"><h2>Recruiter decision</h2><label>Outcome<select name="outcome" defaultValue="hold"><option value="hold">Hold</option><option value="advance">Advance</option><option value="reject">Reject</option></select></label>
        <label>Decision note<textarea name="note" rows={3} maxLength={500} required/></label>
        {!!report?.competencies.length && <details><summary>Score overrides</summary>{report.competencies.map(c=><label key={c.id}>{c.name}<input name={"override:"+c.id} type="number" min={1} max={4} placeholder={c.score?.toString()||"Optional"}/></label>)}</details>}
        <button className="button primary" disabled={busy}>Save decision</button>
      </form>
      {value.decisions.length>0 && <div className="paper stack"><h2>Decision history</h2>{value.decisions.map((d,i)=><article key={d.at+"-"+i}><Status value={d.outcome}/><p>{d.note}</p><p className="subtle">{new Date(d.at).toLocaleString()}</p>{Object.entries(d.overrides).map(([key,score])=><p key={key}>{report?.competencies.find(c=>c.id===key)?.name||key} · {score}/4</p>)}</article>)}</div>}
      </aside>}
    </div>
  </>;
}
