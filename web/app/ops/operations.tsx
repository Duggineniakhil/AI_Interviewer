"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Workspace } from "@/components/workspace";
import { Notice, Status } from "@/components/chrome";
import { api, ApiError, clock, errorText, statusLabel, terminal, type SessionStatus } from "@/lib/api";

const stages = {response:"End of speech to reply", stt:"Final transcript", llm:"First model token", tts:"First audio byte"};
type Stage = keyof typeof stages;
const keys = Object.keys(stages) as Stage[];
type Entry = {
  at:number|null; kind:string; reason?:string; seq?:number; speaker?:string; interrupted?:boolean;
  timing?:Partial<Record<Stage,number>>; flags?:string[]; model_errors?:number;
};
type Session = {
  id:string; title:string; status:SessionStatus; updated:number; elapsed:number; budget:number|null;
  coverage:number; topics:number; probes:number; reconnects:number; restarts:number;
  stt_reconnects:number|null; errors:number; evaluation:string|null; reviewed:boolean;
  flags:number; talk:number|null; timeline:Entry[];
};
type Snapshot = {sessions:Session[]; at:number; limit:number};
const ms = (value?:number) => value === undefined ? "—" : value + " ms";
const rate = (n:number, total:number) => total ? Math.round(100*n/total) + "%" : "—";
const over = (s:Session) => s.budget !== null && s.elapsed > s.budget;
const failed = (s:Session) => s.errors > 0 || s.evaluation === "failed";
const time = (at:number) => new Date(at).toLocaleTimeString([], {hour12:false});

function percentiles(entries:Entry[], key:Stage) {
  const sorted = entries.flatMap(e => e.timing?.[key] ?? []).sort((a,b) => a-b);
  const rank = (p:number) => sorted[Math.ceil(sorted.length*p)-1];
  return {key, count:sorted.length, median:rank(.5), tail:rank(.95)};
}

function Summary({sessions}:{sessions:Session[]}) {
  const ended = sessions.filter(s => terminal(s.status));
  const events = sessions.flatMap(s => s.timeline);
  const rows = keys.map(k => percentiles(events,k));
  const max = Math.max(1,...rows.map(r => r.tail ?? 0));
  const reviewed = ended.filter(s => s.reviewed);
  const cards = [
    {label:"Completion", n:ended.filter(s => s.status === "completed").length, total:ended.length, unit:"ended"},
    {label:"With errors", n:sessions.filter(failed).length, total:sessions.length, unit:"sessions"},
    {label:"Reconnected", n:sessions.filter(s => s.reconnects > 0).length, total:sessions.length, unit:"sessions"},
    {label:"Over budget", n:ended.filter(over).length, total:ended.filter(s => s.budget !== null).length, unit:"timed sessions"},
  ];
  return <>
    <div className="ops-stats">{cards.map(({label,n,total,unit}) =>
      <div key={label}><span>{label}</span><strong>{rate(n,total)}</strong><small>{n} of {total} {unit}</small></div>
    )}</div>
    <div className="ops-summary">
      <section className="paper">
        <h2>Response timing</h2>
        <p className="subtle">Median and 95th percentile of measured turns. Stages can overlap.</p>
        <div className="ops-stage mono"><span>Stage</span><span>p50</span><span>p95</span></div>
        {rows.map(({key,count,median,tail}) => <div key={key} className="ops-stage">
          <div>{stages[key]} <small>({count})</small>
            <div className="ops-track" aria-hidden="true">
              <i style={{width:100*(tail ?? 0)/max+"%"}}/><i style={{width:100*(median ?? 0)/max+"%"}}/>
            </div>
          </div>
          <span>{ms(median)}</span><span>{ms(tail)}</span>
        </div>)}
      </section>
      <section className="paper ops-checks">
        <h2>Interviewer quality</h2>
        <p>{reviewed.length} of {ended.length} ended sessions have a model review.</p>
        {Object.entries({leading:"Leading questions",repetition:"Unnecessary repeats",missed_followup:"Missed follow-ups"}).map(([key,label]) =>
          <div key={key}>{label}<strong>{reviewed.length ? events.filter(e=>e.flags?.includes(key)).length : "—"}</strong></div>)}
        <small>Flags refer to interviewer turns. They do not change candidate scores.</small>
      </section>
    </div>
  </>;
}

function Timeline({session:s}:{session:Session}) {
  const [issues,setIssues] = useState(false);
  const rows = s.timeline.filter(e => !issues || e.interrupted || e.flags?.length || e.model_errors ||
    (!e.seq && !["connected","consent","completed","evaluation_ready"].includes(e.kind)));
  return <section className="paper ops-detail" id="timeline">
    <div className="section-head"><h2>{s.title} · {s.id.slice(0,8)}</h2>
      {terminal(s.status) && <Link className="text-link" href={"/sessions/"+s.id}>Open report →</Link>}
    </div>
    <dl>{Object.entries({
      "Active / budget":clock(s.elapsed)+" / "+(s.budget ? clock(s.budget) : "—"),
      "Candidate talk":s.talk === null ? "—" : s.talk+"%", "Topics answered":s.coverage+" / "+s.topics,
      "Probes":s.probes,"Reconnects":s.reconnects,"Agent restarts":s.restarts,
      "STT reconnects":s.stt_reconnects ?? "—", "Voice & model errors":s.errors,
    }).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <p className="subtle">{s.reviewed ? "Interviewer flags: "+s.flags : "Interviewer review unavailable"}
      {" · Evaluation "+(s.evaluation ?? "not requested")}{over(s) && " · Over budget by "+Math.ceil((s.elapsed-s.budget!)/1000)+" s"}</p>
    <div className="section-head"><h3>Session timeline</h3>
      <label className="check"><input type="checkbox" checked={issues} onChange={e=>setIssues(e.target.checked)}/>Issues &amp; recovery only</label>
    </div>
    {!rows.length ? <p className="subtle">No matching events.</p> :
      <div className="table-scroll"><table><thead><tr>{["Local time","Turn or event","Transcript","Model","Audio","Response"].map(label=><th key={label}>{label}</th>)}</tr></thead>
        <tbody>{rows.map((e,i)=><tr key={i} className={e.seq ? "" : "ops-event"}>
          <td className="mono">{e.at ? time(e.at) : "—"}</td>
          <td>{e.seq && "#"+e.seq+" · "+e.speaker+" · "}{statusLabel(e.kind)}
            {e.reason && " · "+e.reason}{e.interrupted && " · interrupted"}
            {!!e.model_errors && <small>Model failures · {e.model_errors}</small>}
            {e.flags?.map(f=><small key={f}>{statusLabel(f)}</small>)}</td>
          {e.seq ? (["stt","llm","tts","response"] as Stage[]).map(k=><td key={k} data-label={stages[k]}>{ms(e.timing?.[k])}</td>) : <td colSpan={4}/>}
        </tr>)}</tbody></table></div>}
  </section>;
}

function Monitor({token}:{token:string}) {
  const [data,setData] = useState<Snapshot>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [filter,setFilter] = useState("all");
  const [selected,setSelected] = useState("");
  const pending = useRef(false);
  const refresh = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      setData(await api<Snapshot>("ops",{token}));
      setError("");
    } catch (err) {
      if (err instanceof ApiError && [401,403].includes(err.status)) {
        setData(undefined);
        window.location.replace("/login?next=ops");
      } else setError(errorText(err));
    }
    finally {pending.current=false; setBusy(false);}
  },[token]);
  useEffect(()=>{
    void refresh();
    const timer = setInterval(()=>{if (!document.hidden) void refresh();},30000);
    return ()=>clearInterval(timer);
  },[refresh]);
  const sessions = data?.sessions ?? [];
  const visible = sessions.filter(s => filter === "all" || (filter === "issues" ?
    failed(s) || over(s) || s.flags || s.reconnects || s.restarts || s.status === "interrupted" || s.status === "abandoned"
    : s.status === filter));
  const current = visible.find(s=>s.id===selected);
  return <div className="ops">
    <div className="page-heading"><div><p className="eyebrow kicker">RECRUITER WORKSPACE</p><h1>Interview operations</h1></div>
      <div className="actions"><small role="status">{data && "Updated "+time(data.at)}</small>
        <button className="button outline" disabled={busy} onClick={refresh}>{busy?"Refreshing…":"Refresh ↻"}</button></div>
    </div>
    <Notice>{error && (data ? "Showing the previous snapshot. " : "")+error}</Notice>
    {data && (!sessions.length ? <div className="empty stack"><h2>No interviews have started yet.</h2>
      <p>Once a candidate starts, their session will appear here. This page refreshes every 30 seconds.</p>
      <Link className="button primary" href="/dashboard">View interviews →</Link></div> : <>
      <p className="subtle">Latest {sessions.length} started sessions (up to {data.limit}) · Refreshes every 30 seconds · Dashes mean no measurement</p>
      <Summary sessions={sessions}/>
      <div className="section-head"><h2>Recent sessions</h2>
        <select aria-label="Filter sessions" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="all">All sessions</option><option value="issues">Needs attention</option>
          {["in_progress","interrupted","completed","abandoned"].map(k=><option key={k} value={k}>{statusLabel(k)}</option>)}
        </select>
      </div>
      {!visible.length ? <p className="empty">No sessions match this filter.</p> :
        <div className="table-scroll ops-list"><table><thead><tr>{["Role / session","Last activity","Status","Active time","p50 reply","Alerts",""].map(k=><th key={k}>{k}</th>)}</tr></thead>
          <tbody>{visible.map(s=><tr key={s.id} className={s.id === selected ? "ops-chosen":""}>
            <td>{s.title}<small className="mono">{s.id.slice(0,8)}</small></td>
            <td>{new Date(s.updated).toLocaleString([], {month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})}</td>
            <td><Status value={s.status}/></td><td data-label="Active time">{clock(s.elapsed)}</td><td data-label="p50 reply">{ms(percentiles(s.timeline,"response").median)}</td>
            <td data-label="Alerts">{[failed(s)&&"Error",over(s)&&"Over time",s.flags>0&&s.flags+" QA",s.reconnects>0&&"Reconnect",s.restarts>0&&"Restart"].filter(Boolean).join(" · ")||"—"}</td>
            <td><button className="text-link" aria-expanded={selected===s.id} onClick={()=>{
              if(selected===s.id) return setSelected("");
              setSelected(s.id);
              requestAnimationFrame(()=>document.getElementById("timeline")?.scrollIntoView({block:"start"}));
            }}>{selected===s.id?"Close":"Timeline ↓"}</button></td>
          </tr>)}</tbody></table></div>}
      {current && <Timeline key={current.id} session={current}/>}
    </>)}
  </div>;
}

export default function Operations() {
  return <Workspace>{token=><Monitor token={token}/>}</Workspace>;
}
