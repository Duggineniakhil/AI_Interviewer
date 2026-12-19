"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useInView, useReducedMotion } from "motion/react";
import { clock } from "@/lib/api";
import "./dashboard-tour.css";

const candidates = [
  {
    name: "Maya Rao", initials: "MR", duration: "11:36", score: 3, time: "02:18",
    anchor: "Describes a concrete implementation",
    quote: "I added an idempotency key and tested simultaneous requests against the same payment.",
  },
  {
    name: "Joel Thomas", initials: "JT", duration: "10:42", score: 4, time: "04:09",
    anchor: "Explains trade-offs and measured outcomes",
    quote: "I moved retries to a queue. We accepted a short delay, and duplicate orders fell from twelve a week to zero.",
  },
  {
    name: "Nina Kapoor", initials: "NK", duration: "09:54", score: 2, time: "03:25",
    anchor: "Explains how the concept works",
    quote: "A unique request ID lets the server recognize a retry and return the previous result.",
  },
];

const turns = [
  { time: "01:41", text: "Tell me about a time you had to fix a problem in a payment system." },
  { time: "01:52", text: "A customer got charged twice when their request timed out. I changed how our API handled retries." },
  { time: "02:06", text: "You mentioned retries. How did you make sure a second request couldn’t create another charge?" },
  { time: "02:18", text: candidates[0].quote },
];

function RecruiterView({ reduced }: { reduced: boolean }) {
  const [index, setIndex] = useState(0);
  const person = candidates[index];
  return <div className="tour-recruiter">
    <div className="tour-list">
      <div className="tour-heading"><h3>Backend Engineer</h3><span>Open</span></div>
      <div className="tour-columns"><span>Candidates · 3</span><span>Duration</span></div>
      {candidates.map((candidate, i) => (
        <motion.button key={candidate.name} type="button" aria-pressed={index === i}
          initial={reduced ? false : {opacity: 0, y: 8}} whileInView={{opacity: 1, y: 0}}
          viewport={{once: true}} transition={{delay: i * .09, duration: .32}}
          onClick={() => setIndex(i)}>
          <span className="tour-avatar">{candidate.initials}</span>
          <span>{candidate.name}<small>Completed</small></span>
          <span className="mono">{candidate.duration}</span>
          <span aria-hidden="true">›</span>
        </motion.button>
      ))}
    </div>
    <div className="tour-evidence" aria-live="polite">
      <motion.div key={index} initial={reduced ? false : {opacity: 0, x: 8}}
        animate={{opacity: 1, x: 0}} transition={{duration: .28}}>
        <p className="tour-caption">{person.name} · Evaluation</p>
        <div className="tour-heading"><h3>API reliability</h3><strong>{person.score} / 4</strong></div>
        <div className="tour-score" aria-hidden="true">
          {[0,1,2,3].map(i => <span key={i}>{i < person.score &&
            <motion.i initial={reduced ? false : {scaleX: 0}} whileInView={{scaleX: 1}}
              viewport={{once:true}} transition={{delay: .1 + i * .12, duration: .32}}/>}</span>)}
        </div>
        <p>{person.anchor}</p>
        <blockquote>“{person.quote}”</blockquote>
        <p className="tour-time mono">{person.time} · Verified quote</p>
      </motion.div>
    </div>
  </div>;
}

function InterviewerView({ reduced, visible }: { reduced: boolean; visible: boolean }) {
  const [index, setIndex] = useState(0);
  const [auto, setAuto] = useState<boolean | null>(null);
  const playing = auto ?? !reduced;
  const current = turns[index];
  const [minutes, seconds] = current.time.split(":").map(Number);
  const elapsed = minutes * 60 + seconds;
  useEffect(() => {
    if (!playing || !visible) return;
    const timer = window.setTimeout(() => setIndex((index + 1) % turns.length), 5600);
    return () => window.clearTimeout(timer);
  }, [index, playing, visible]);

  return <div className="tour-interviewer">
    <div className="tour-room" data-playing={visible && playing}>
      <div className="tour-heading"><span>Backend Engineer</span><span className="mono">{clock(elapsed * 1000)} / 12:00</span></div>
      <div className="tour-progress"><i style={{width: elapsed / 720 * 100 + "%"}}/></div>
      <div className="tour-voice" aria-hidden="true">
        {[14,24,38,26,51,66,42,58,34,46,29,20,12].map((height,i) =>
          <i key={i} style={{height, animationDelay: -i * 175 + "ms"}}/>)}
      </div>
      <p className="tour-caption">{index % 2 ? "Listening to Maya" : "Interviewer speaking"}</p>
      <motion.p key={index} initial={reduced ? false : {opacity: 0, y: 6}} animate={{opacity: 1, y: 0}}
        className="tour-question">{turns[index - index % 2].text}</motion.p>
      <button type="button" onClick={() => setAuto(!playing)}>{playing ? "Pause" : "Play"} walkthrough</button>
    </div>
    <div className="tour-transcript">
      <h3>Live transcript</h3>
      {turns.map((turn,i) => <button type="button" key={turn.time} aria-current={index === i ? "step" : undefined}
        onClick={() => {setAuto(false);setIndex(i);}}>
        <span>{i % 2 ? "Maya Rao" : "Viva AI"}<time className="mono">{turn.time}</time></span>
        {turn.text}
      </button>)}
    </div>
  </div>;
}

export default function DashboardTour() {
  const [mode, setMode] = useState("Recruiter");
  const container = useRef<HTMLElement>(null);
  const visible = useInView(container, {amount: .2});
  const reduced = !!useReducedMotion();
  return <section id="dashboards" className="tour wrap" ref={container} aria-labelledby="tour-title">
    <div className="tour-intro">
      <div><h2 id="tour-title">Two sides of the same interview.</h2><p className="lead">What the recruiter reviews and what the candidate hears. Click through both.</p></div>
      <div className="tour-switch" role="group" aria-label="Preview side">
        {["Recruiter","Candidate"].map(view =>
          <button type="button" key={view} aria-pressed={mode===view} onClick={() => setMode(view)}>
            {view===mode && <motion.span className="tour-pill" layoutId="tour-pill" transition={{duration: reduced ? 0 : .25}}/>}
            <span>{view}</span>
          </button>)}
      </div>
    </div>
    <motion.div key={mode} className="tour-frame" initial={reduced ? false : {opacity: 0, y: 10}}
      whileInView={{opacity: 1, y: 0}} transition={{duration: .38}} viewport={{once:true}}>
      {mode === "Recruiter" ? <RecruiterView reduced={reduced}/> : <InterviewerView reduced={reduced} visible={visible}/>}
    </motion.div>
  </section>;
}
