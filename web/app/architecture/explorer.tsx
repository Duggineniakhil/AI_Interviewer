"use client";

import { useState } from "react";

type Flow = {
  name: string;
  status: string;
  title: string;
  summary: string;
  steps: [string, string, string][];
};

const flows: Flow[] = [
  {
    name: "Overview", status: "Local build", title: "From invitation to review",
    summary: "The live conversation and the evaluation run in separate workers. The candidate can leave before scoring begins.",
    steps: [
      ["Next.js", "Invite", "The recruiter defines questions, scoring anchors and time limits. The candidate opens a link, gives consent and checks their microphone locally."],
      ["FastAPI", "Authorize", "The API checks consent before issuing room access. Recording requires separate permission and configured storage."],
      ["LiveKit", "Connect", "The browser joins an audio room with an interview agent. Live audio travels through LiveKit, separate from the web API."],
      ["Agent", "Interview", "A Python worker runs the interview director. It follows the selected questions and saves each final answer before choosing a follow-up."],
      ["Database", "Save", "PostgreSQL stores turns, checkpoints and evaluation jobs. SQLite is available for local development."],
      ["Evaluation", "Review", "A separate worker checks evidence and produces a report. The recruiter inspects the quotes and records the decision."],
    ],
  },
  {
    name: "Voice turn", status: "Design target", title: "When does the next question start?",
    summary: "The goal is a median delay under 1.5 seconds from the end of speech to the first reply audio. The timings below are planning estimates. Stages can overlap.",
    steps: [
      ["Silero", "Speech", "Local voice activity detection tracks when the candidate speaks. The worker waits for a complete turn before choosing a response."],
      ["Turn end", "0.5–0.8 s", "The pause helps distinguish the end of an answer from a breath. The configured minimum delay is 0.6 seconds and the wait can extend to 3 seconds."],
      ["Gnani STT", "≈350 ms", "Speech recognition produces the final transcript. The worker checkpoints the candidate’s answer."],
      ["Director", "Rules", "The director handles requests to repeat or skip locally. It checks the remaining time before requesting a model decision."],
      ["Groq", "≈400 ms", "This estimate covers the first token only. The worker waits for a complete structured action. Gemini can take over on failure, followed by local rules."],
      ["Gnani TTS", "Audio", "Gnani synthesizes the reply. The first playable audio ends the latency measurement. No production timing is claimed here."],
    ],
  },
  {
    name: "Recovery", status: "Local build", title: "A connection drops mid-answer",
    summary: "Recovery starts from the last saved turn. Speech interrupted before transcription can be lost, so the interviewer may repeat the question.",
    steps: [
      ["Heartbeat", "Every 5 s", "The agent writes a keep-alive only when no turn has been saved for five seconds. Section deadlines are tracked in memory."],
      ["Disconnect", "15 s gap", "A missed heartbeat window makes the running session stale. Recovery uses the last checkpoint to avoid charging the outage against interview time."],
      ["Browser", "Retry", "The browser can try one automatic replacement per connection. The candidate can also resume manually."],
      ["API", "3 min limit", "The server checks the browser’s resume token against its stored hash and the time since the checkpoint. Expired attempts are marked abandoned."],
      ["New worker", "Restore", "A generation counter prevents the previous worker from writing over the resumed interview. The replacement receives the saved rubric and questions."],
      ["LiveKit", "Rejoin", "The candidate reconnects and continues with the remaining time. Keeping the same browser matters because it holds the resume token."],
    ],
  },
  {
    name: "Evaluation", status: "Local build", title: "What earns a score?",
    summary: "The evaluator checks the candidate’s words against the saved rubric. Missing evidence and disagreements stay visible for human review.",
    steps: [
      ["Consent", "Eligibility", "Completed interviews and abandoned sessions with turns can enter the job queue. Earlier consent wording routes the report to manual review."],
      ["Redaction", "Prepare", "Pattern matching removes recognized personal details before extraction. It can miss information a candidate volunteered."],
      ["Extraction", "Quotes", "A model proposes job-related quotes and identifies the candidate turn each quote came from."],
      ["Verification", "Match", "The verifier checks the quote against the source turn and competency. Without verified evidence the worker skips scoring requests."],
      ["Scoring", "Two runs", "Two scoring passes use the same verified evidence and four anchors. A gap above one point or a score in only one pass triggers review."],
      ["Recruiter", "Decision", "The report shows supporting quotes and flags. The recruiter can check the transcript and, when available, play consented audio before deciding."],
    ],
  },
  {
    name: "Scaling", status: "Proposal only", title: "Planning for 10,000 concurrent rooms",
    summary: "This is a capacity plan. The local build has no load test demonstrating this volume. Provider limits must be verified before opening more rooms.",
    steps: [
      ["Admission", "Quotas", "Reserve speech connections and model capacity first. Queue new arrivals when a provider reaches its limit."],
      ["API pool", "Balance", "A load balancer could distribute requests across stateless API instances sharing session storage."],
      ["Media", "Regions", "Place LiveKit audio rooms near candidates to reduce network delay. Keep one room per interview."],
      ["Agents", "Autoscale", "Scale the worker pool with active jobs and drain workers during deployments. Test replacements under sustained load."],
      ["Postgres", "Partition", "Each live interview writes at most one keep-alive row every five seconds, about 2,000 small writes a second at 10,000 rooms. Pool connections, partition turn history by time and route reporting queries to a replica."],
      ["Job queue", "Buffer", "Replace database polling with a dedicated queue between completed interviews and evaluation workers. Scale scoring independently of voice calls."],
    ],
  },
];

export default function Explorer() {
  const [view, setView] = useState(0);
  const [step, setStep] = useState(0);
  const flow = flows[view];
  const [title, , explanation] = flow.steps[step];
  return <>
    <div className="flow-menu" role="group" aria-label="Architecture views">
      {flows.map(({name}, i) => <button type="button" key={name} aria-pressed={i === view}
        onClick={() => {setView(i); setStep(0);}}>{name}</button>)}
    </div>
    <section className="flow-layout" aria-label={flow.name}>
      <div className="flow-map" key={view}>
        <div className="flow-caption mono">{flow.name} <span>{flow.status}</span></div>
        <div className="flow-grid">
          <svg viewBox="0 0 600 320" preserveAspectRatio="none" aria-hidden="true">
            <path d="M100 80 H500 V240 H100" fill="none" stroke="#7997cd" strokeWidth="2"/>
            {[200,400].map(x => <g key={x} fill="#b2edda">
              <path d={`M${x-6} 72 l12 8 -12 8z`}/>
              <path d={`M${x+6} 232 l-12 8 12 8z`}/>
            </g>)}
            <path d="M492 154 h16 l-8 12z" fill="#b2edda"/>
          </svg>
          {flow.steps.map(([name, tag], i) =>
            <button type="button" key={name} aria-pressed={step === i} onClick={() => setStep(i)}>
              <span className="mono">0{i+1}</span>{name}<small>{tag}</small>
            </button>)}
        </div>
      </div>
      <div className="flow-copy" aria-live="polite">
        <h2>{flow.title}</h2>
        <p>{flow.summary}</p>
        <article>
          <p className="eyebrow">STEP 0{step+1} / 06</p>
          <h3>{title}</h3>
          <p>{explanation}</p>
        </article>
        <div className="flow-controls">
          <button type="button" disabled={!step} onClick={() => setStep(step-1)}>← Previous</button>
          <button type="button" onClick={() => setStep((step+1)%flow.steps.length)}>{step === flow.steps.length-1 ? "Restart ↻" : "Next step →"}</button>
        </div>
      </div>
    </section>
  </>;
}
