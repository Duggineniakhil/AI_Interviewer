import Image from "next/image";
import Link from "next/link";
import { Wordmark } from "@/components/chrome";
import Hero from "@/components/hero";
import DashboardTour from "@/components/dashboard-tour";
import ScreeningCalculator from "@/components/screening-calculator";
import "./landing.css";

const facts = [
  ["12 min", "A default interview. Set anything from 2 to 30 minutes per role."],
  ["4 levels", "Every competency is scored against anchors you write or draft with AI."],
  ["Scored twice", "Each answer gets two independent passes. Disagreements are flagged for you."],
  ["3 min", "The window to resume after a dropped call, a refresh or a closed tab."],
];
const rubric = [["API reliability", 40, true], ["Debugging under pressure", 35, false], ["Communication", 25, false]] as const;
const flow = [["Next.js", "Invite"], ["FastAPI", "Authorize"], ["LiveKit", "Connect"], ["Agent", "Interview"], ["Database", "Save"], ["Evaluation", "Review"]];
const promises = [
  ["Told up front", "Candidates see that the interviewer is an AI and give consent before anything is recorded."],
  ["Voice only", "No camera. Names and contact details are removed before scoring, so the score comes from the answer."],
  ["Their pace", "They can interrupt, ask Viva to repeat a question, or skip one and move on."],
  ["Bad Wi-Fi is forgiven", "A dropped connection picks up at the same question, with the clock paused."],
];

export default function Home() {
  return <div className="landing">
    <header className="landing-nav over wrap">
      <Wordmark/>
      <nav aria-label="Main navigation"><a href="#dashboards">Product</a><a href="#workflow">How it works</a><a href="#candidates">For candidates</a><a href="#calculator">Time calculator</a><Link className="nav-flag" href="/architecture">Architecture</Link></nav>
      <div><Link href="/login">Sign in</Link><Link className="button light" href="/dashboard">Get started</Link></div>
    </header>
    <main>
      <Hero/>
      <section className="facts wrap" aria-label="How Viva works, in numbers">
        {facts.map(([figure, text]) => <div key={figure}><strong>{figure}</strong><p>{text}</p></div>)}
      </section>
      <DashboardTour/>
      <section className="workflow wrap" id="workflow">
        <header><h2>From the brief to the decision in three steps.</h2><p className="lead">You decide what a good answer sounds like. Viva holds the conversation and brings back the proof.</p></header>
        <ol>
          <li>
            <div className="step-media step-rubric" aria-hidden="true">
              <div className="mock">
                <p className="mock-title">Backend engineer <span>12 min</span></p>
                {rubric.map(([name, weight, required]) => <div className="mock-row" key={name}>
                  <p>{name}{required && <em>Required</em>}<span>{weight}%</span></p><i style={{width: weight * 2.2 + "%"}}/>
                </div>)}
                <p className="mock-anchor"><b>4</b>Explains trade-offs and measured outcomes</p>
              </div>
            </div>
            <h3>Set the rubric</h3><p>Choose competencies, questions and what each score from 1 to 4 should reflect. Paste a job description to get a first draft.</p>
          </li>
          <li>
            <div className="step-media">
              <video src="/candidate-talking.mp4" poster="/candidate-talking-poster.jpg" muted loop playsInline autoPlay preload="metadata" aria-label="A candidate wearing a headset talks through an answer"/>
              <p className="bubble" data-speaker="viva"><span className="bubble-who">Viva</span>You mentioned retries. How did you make sure a second request couldn’t create another charge?</p>
            </div>
            <h3>Share one link</h3><p>Candidates join from a browser, give consent and talk. Viva probes thin answers and moves on when it has enough.</p>
          </li>
          <li id="report">
            <div className="step-media step-evidence">
              <div className="mock">
                <p className="mock-title">API reliability <span>3 / 4</span></p>
                <div className="score-segments" role="img" aria-label="3 of 4">{[1, 2, 3, 4].map(s => <i key={s} data-filled={s <= 3}/>)}</div>
                <p className="mock-anchor">Describes a concrete personal example</p>
                <blockquote>“I added an <span className="mark">idempotency key</span> and tested <span className="mark">simultaneous requests</span> against the same payment.”</blockquote>
                <p className="mock-foot">02:18 · Quote checked against the transcript</p>
              </div>
            </div>
            <h3>Review the evidence</h3><p>Every score cites the candidate’s own words. Quotes that are not in the transcript are thrown out before you see them.</p>
          </li>
        </ol>
      </section>
      <section className="candidates" id="candidates">
        <div className="wrap">
          <div className="candidates-copy">
            <h2>Fair to the person on the other side of the call.</h2>
            <dl>{promises.map(([title, text]) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>
          </div>
          <div className="candidates-photos">
            <figure><Image src="/call.jpg" alt="A woman in a blazer talks through an answer on a laptop call" fill sizes="(max-width: 900px) 60vw, 340px"/></figure>
            <figure><Image src="/hello.jpg" alt="A woman in headphones waves at her laptop screen" fill sizes="(max-width: 900px) 40vw, 260px"/></figure>
            <figure><Image src="/wave.jpg" alt="A man smiles and waves at his computer" fill sizes="(max-width: 900px) 40vw, 260px"/></figure>
            <p className="consent-note"><span aria-hidden="true">✓</span> Consent recorded before the first question</p>
          </div>
        </div>
      </section>
      <ScreeningCalculator/>
      <section className="built wrap" aria-labelledby="built-title">
        <div>
          <h2 id="built-title">See how it is built.</h2>
          <p>The architecture page follows one answer from the microphone to the recruiter’s report, and covers recovery after a dropped call, evidence checking and the plan for 10,000 interviews at once.</p>
          <Link className="button sun" href="/architecture">Open the architecture page</Link>
        </div>
        <Link className="built-flow" href="/architecture" aria-label="Open the architecture page">
          {flow.map(([name, job], i) => <span key={name}><small>{String(i + 1).padStart(2, "0")}</small><b>{name}</b>{job}</span>)}
        </Link>
      </section>
      <section className="closing wrap">
        <Image src="/interview-hero.jpg" alt="" fill sizes="(max-width: 900px) 100vw, 700px"/>
        <div><h2>Set up your first interview.</h2><p>Write the rubric or draft it from the job description, then share one link.</p>
          <div className="actions"><Link className="button primary" href="/interviews/new">Create an interview</Link><Link className="button outline" href="/login">Sign in</Link></div></div>
      </section>
    </main>
    <footer className="site-footer wrap"><Wordmark/><Link href="/architecture">Architecture</Link><Link href="/login">Recruiter sign in</Link></footer>
  </div>;
}
