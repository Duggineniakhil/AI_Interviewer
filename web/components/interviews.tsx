"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, errorText, terminal, type Role, type RoleDetail, type Topic } from "@/lib/api";
import { Notice, Status } from "@/components/chrome";
import { Workspace } from "@/components/workspace";

function useResource<T>(path: string | undefined, token: string, monitor=false) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!path) return;
    let current = true;
    let pending=false;
    const load=async()=>{
      if (pending) return;
      pending=true;
      try {
        const data=await api<T>(path,{token});
        if (current) { setValue(data); setError(""); }
      } catch(err) { if (current) setError(errorText(err)); }
      finally { pending=false; }
    };
    void load();
    if (!monitor) return ()=>{current=false;};
    const refresh=()=>{if (!document.hidden) void load();};
    const timer=setInterval(refresh,15000);
    document.addEventListener("visibilitychange",refresh);
    return () => { current=false; clearInterval(timer); document.removeEventListener("visibilitychange",refresh); };
  }, [path, token, monitor]);
  return {value, error};
}

export function Dashboard() {
  return <Workspace>{token => <DashboardContent token={token}/>}</Workspace>;
}

function DashboardContent({token}: {token: string}) {
  const {value, error} = useResource<Role[]>("interviews", token, true);
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState("all");
  const roles=value?.filter(item=>(filter==="all" || item.status===filter) &&
    item.title.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  return <>
    <section className="role-banner">
      <Image src="/team.jpg" alt="" fill sizes="(max-width:720px) 100vw, 600px" loading="eager"/>
      <div><h1>Your interviews</h1>
        <p>Each role has its own rubric and candidate link. Open one to review transcripts and evidence.</p>
        <Link href="/interviews/new" className="button light"><span aria-hidden="true">+</span> New interview</Link>
      </div>
    </section>
    <Notice>{error}</Notice>
    {!value && !error && <p role="status">Loading interviews…</p>}
    {value?.length === 0 && <div className="empty"><h2>Set up your first role</h2><p>Choose the skills to assess, add questions and share the interview link.</p><Link className="button primary" href="/interviews/new">New interview</Link></div>}
    {!!value?.length && <>
      <div className="role-tools">
        <div role="group" aria-label="Interview status">{["all","open","closed"].map(key=>
          <button key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{key} <span>{key==="all"?value.length:value.filter(r=>r.status===key).length}</span></button>)}</div>
        <input type="search" aria-label="Search interviews" placeholder="Search interviews" value={query} onChange={e=>setQuery(e.target.value)}/>
      </div>
      {!roles.length && <div className="empty">No matching interviews. <button className="text-link" onClick={()=>{setFilter("all");setQuery("");}}>Clear filters</button></div>}
      <div className="role-list">
        {roles.map((item,index) => <Link href={"/interviews/" + item.id} className="role-row" key={item.id} style={{animationDelay:Math.min(index,6)*45+"ms"}}>
          <span className="role-icon" aria-hidden="true"><i/><i/><i/><i/><i/></span>
          <div><h2>{item.title}</h2><p>{item.duration_min} min · Voice interview</p>
            {!!item.flagged && <span className="integrity-tag">Suspicion detected · {item.flagged} for review</span>}
          </div><Status value={item.status}/><span className="role-arrow" aria-hidden="true">→</span></Link>)}
      </div>
    </>}
  </>;
}

export function InterviewDetails({id}: {id: string}) {
  return <Workspace>{token => <Details id={id} token={token}/>}</Workspace>;
}

function Details({id, token}: {id: string; token: string}) {
  const {value: role, error} = useResource<RoleDetail>("interviews/" + id, token, true);
  const [copied, setCopied] = useState("");
  const [search, setSearch] = useState("");
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [failed, setFailed] = useState("");
  async function remove() {
    setRemoving(true); setFailed("");
    try { await api("interviews/" + id, {token, method: "DELETE"}); router.push("/dashboard"); }
    catch (err) { setFailed(errorText(err)); setRemoving(false); }
  }
  if (!role) return <Notice>{error || "Loading interview…"}</Notice>;
  const candidates = role.candidates.filter(c => (c.name + " " + c.email).toLowerCase().includes(search.toLowerCase()));
  async function copy(path: string) {
    try { await navigator.clipboard.writeText(location.origin + path); setCopied("Link copied."); }
    catch { setCopied("Copy the URL from the opened candidate page."); }
  }
  return <>
    <Link className="back" href="/dashboard">← All interviews</Link>
    <Notice>{error}</Notice>
    <div className="page-heading"><div><p className="eyebrow kicker">{role.duration_min}-minute voice interview</p><h1>{role.title}</h1></div><div className="actions"><Link className="button outline" href={"/interviews/" + id + "/edit"}>Edit interview</Link><button className="button outline danger" onClick={()=>{setConfirm(true);setFailed("");}}>Delete interview</button></div></div>
    {confirm && <section className="confirm-delete" role="alertdialog" aria-labelledby="delete-title">
      <div><h2 id="delete-title">Delete “{role.title}”?</h2>
        <p>{role.candidates.length ? `This also deletes ${role.candidates.length} candidate ${role.candidates.length===1?"record":"records"}, with transcripts, recordings and reports.` : "The candidate link stops working."} This cannot be undone.</p>
        <Notice>{failed}</Notice></div>
      <div className="actions"><button className="button outline" disabled={removing} onClick={()=>setConfirm(false)}>Keep interview</button><button className="button danger" disabled={removing} onClick={remove}>{removing?"Deleting…":"Delete interview"}</button></div>
    </section>}
    {role.status === "open" && <section className="share"><div><h2>Candidate link</h2><p>Share this link to invite a candidate.</p></div><div className="actions"><Link className="button outline" href={role.share_path} target="_blank">Open link</Link><button className="button primary" onClick={() => copy(role.share_path)}>Copy link</button></div><Notice>{copied}</Notice></section>}
    <div className="section-head"><h2>Candidates <small>{role.candidates.length}</small></h2>{role.candidates.length > 0 && <input aria-label="Search candidates" placeholder="Search candidates" value={search} onChange={e => setSearch(e.target.value)}/>}</div>
    {!candidates.length ? <p className="empty">{search ? "No candidates match your search." : "Candidates appear here after registering."}</p> :
      <div className="table-scroll people"><table><thead><tr><th>Candidate</th><th>Status</th><th>Review</th></tr></thead><tbody>{candidates.map(c => <tr key={c.id}><td><strong>{c.name}</strong><br/><span className="subtle">{c.email}</span>
        {c.suspicion ? <div><span className="integrity-tag">Suspicion detected · Review required</span></div> : c.departures>0 && <div className="subtle">Tab warnings · {c.departures}/3</div>}
      </td><td><Status value={c.status}/></td><td><Link className="text-link" href={"/sessions/" + c.id}>{terminal(c.status) ? "Evaluation report" : "Transcript"}</Link></td></tr>)}</tbody></table></div>}
  </>;
}

const anchors = ["Names a relevant concept", "Explains how the concept works", "Describes a concrete personal example", "Explains trade-offs and measured outcomes"];
const blankTopic = (): Topic => ({id: crypto.randomUUID(), name: "", weight: 1, must_have: false, anchors: [...anchors], questions: [""]});
const questions = (value: string) => value.split("\n");
const trimLines = (values: string[]) => values.map(v => v.trim()).filter(Boolean);

export function InterviewEditor({id}: {id?: string}) {
  return <Workspace>{token => <EditorLoader id={id} token={token}/>}</Workspace>;
}

function EditorLoader({id, token}: {id?: string; token: string}) {
  const {value, error} = useResource<RoleDetail>(id ? "interviews/" + id : undefined, token);
  return id && !value ? <Notice>{error || "Loading interview…"}</Notice> : <Editor data={value} token={token}/>;
}

function Editor({data, token}: {data?: RoleDetail; token: string}) {
  const router = useRouter();
  const [topics, setTopics] = useState<Topic[]>(() => data?.rubric || [blankTopic()]);
  const totalWeight = Math.max(1,topics.reduce((sum,item)=>sum+item.weight,0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [suggested, setSuggested] = useState<Topic[]>([]);
  const [draftNote, setDraftNote] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const update = (id: string, patch: Partial<Topic>) => setTopics(current => current.map(topic => topic.id === id ? {...topic,...patch} : topic));
  async function draft() {
    if (!form.current) return;
    const fields = new FormData(form.current);
    const title = String(fields.get("title") || "").trim();
    const job_description = String(fields.get("job_description") || "").trim();
    const duration_min = Number(fields.get("duration_min"));
    if (!title || !job_description || job_description.length > 6000 || duration_min < 2 || duration_min > 30) {
      return setDraftNote("Enter a role title, a job description under 6,000 characters, and a valid duration.");
    }
    setDrafting(true);setDraftNote("");
    try {
      setSuggested((await api<{rubric:Topic[]}>("interviews/draft",{token,body:{title,job_description,duration_min}})).rubric);
    } catch(err) {setDraftNote(errorText(err));}
    finally {setDrafting(false);}
  }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const rubric = topics.map(t => ({...t, anchors: trimLines(t.anchors), questions: trimLines(t.questions)}));
    if (rubric.some(t => t.anchors.length !== 4 || !t.questions.length)) return setError("Each competency needs four anchors and at least one question.");
    setBusy(true);setError("");
    try {
      const saved = await api<Role>("interviews" + (data ? "/" + data.id : ""), {
        token, method: data ? "PUT" : "POST", body: {...Object.fromEntries(form), duration_min: Number(form.get("duration_min")), rubric},
      });
      router.push("/interviews/" + saved.id);
    } catch (err) {setError(errorText(err));} finally {setBusy(false);}
  }
  return <>
    <Link className="back" href={data ? "/interviews/" + data.id : "/dashboard"}>← Back</Link>
    <div className="page-heading"><h1>{data ? "Edit interview" : "New interview"}</h1></div>
    <form ref={form} onSubmit={save} className="form-layout">
      <section className="paper stack"><h2>Role details</h2>
        <label>Role title<input name="title" required maxLength={500} defaultValue={data?.title} placeholder="Backend engineer"/></label>
        <label>Job description<textarea name="job_description" required maxLength={20000} rows={6} defaultValue={data?.job_description}/></label>
        <div className="field-pair"><label>Duration in minutes<input name="duration_min" type="number" min={2} max={30} defaultValue={data?.duration_min || 12} required/></label><label>Accept new candidates<select name="status" defaultValue={data?.status || "open"}><option value="open">Yes</option><option value="closed">No</option></select></label></div>
        <button type="button" className="button outline" disabled={drafting || busy} onClick={draft}>{drafting ? "Drafting…" : "Draft rubric with AI"}</button>
        <p className="subtle">Sends the role title and job description to the drafting model and uses API credits.</p>
        <Notice>{draftNote}</Notice>
        {!!suggested.length && <div className="stack"><p>Draft competencies · {suggested.map(t=>t.name).join(", ")}</p><button type="button" className="button outline" onClick={()=>{setTopics(suggested);setSuggested([]);}}>Replace with draft</button></div>}
      </section>
      <section className="stack"><div className="section-head"><h2>Competencies</h2><button type="button" className="button outline" disabled={topics.length >= 12} onClick={() => setTopics([...topics,blankTopic()])}>Add competency</button></div>
        <p className="subtle">Weights divide interview time. The interviewer selects one question from each pool.</p>
        <div className="topic-mix" aria-hidden="true">{topics.map((t,i)=>
          <span key={t.id} title={(t.name||"Competency "+(i+1))+" · weight "+t.weight} style={{flexGrow:t.weight}}/>)}</div>
        {topics.map((t,i) => <fieldset key={t.id} className="paper stack"><legend>Competency {i+1} · {Math.round(100*t.weight/totalWeight)}% of topic time</legend>
          <div className="field-pair"><label>Name<input required value={t.name} onChange={e => update(t.id,{name:e.target.value})}/></label><label>Weight<input type="number" required min={1} max={100} value={t.weight || ""} onChange={e => update(t.id,{weight:+e.target.value})}/></label></div>
          <label className="check"><input type="checkbox" checked={t.must_have} onChange={e => update(t.id,{must_have:e.target.checked})}/>Required competency</label>
          <label>Questions, one per line<textarea required rows={3} value={t.questions.join("\n")} onChange={e => update(t.id,{questions:questions(e.target.value)})}/></label>
          <label>Scoring anchors, one per line from 1 to 4<textarea required rows={4} value={t.anchors.join("\n")} onChange={e => update(t.id,{anchors:questions(e.target.value)})}/></label>
          {topics.length > 1 && <button type="button" className="text-link" onClick={() => setTopics(topics.filter(x => x.id !== t.id))}>Remove competency</button>}
        </fieldset>)}
        <Notice>{error}</Notice><button className="button primary" disabled={busy}>{busy ? "Saving…" : "Save interview"}</button>
      </section>
    </form>
  </>;
}
