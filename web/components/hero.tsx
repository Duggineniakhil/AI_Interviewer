"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";

const interviews = [
  {
    role: "Backend engineer", skill: "API reliability",
    lines: [
      "Tell me about a time you had to fix a problem in a payment system.",
      "A customer got charged twice when their request timed out. I changed how our API handled retries.",
      "You mentioned retries. How did you make sure a second request couldn’t create another charge?",
      "I added an idempotency key and tested simultaneous requests against the same payment.",
    ],
  },
  {
    role: "Product designer", skill: "User research",
    lines: [
      "Walk me through a design decision that changed after you spoke with a user.",
      "People thought saving a draft would publish it. I rewrote the button labels and added a preview.",
      "How did you check whether the new labels made the difference?",
      "I tested both versions with first-time users and compared how often they hesitated before saving.",
    ],
  },
  {
    role: "Customer support", skill: "Ownership",
    lines: [
      "Tell me about a customer issue you couldn’t solve on the first call.",
      "A delivery went missing, so I called the warehouse and agreed on a time to check back with the customer.",
      "What did you tell the customer when the warehouse still hadn’t replied?",
      "I called at the promised time, explained the delay and arranged a replacement.",
    ],
  },
];

export default function Hero() {
  const video = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotion();
  const [role, setRole] = useState(0);
  const [turn, setTurn] = useState(0);
  const [length, setLength] = useState(1);
  const [paused, setPaused] = useState<boolean | null>(null);
  const playing = paused === null ? !reduced : !paused;
  const { lines, skill } = interviews[role];
  const line = lines[turn];
  const done = !playing || length >= line.length;
  const shown = lines.slice(Math.max(0, turn - 1), turn + 1);

  useEffect(() => {
    if (playing) void video.current?.play().catch(() => {});
    else video.current?.pause();
  }, [playing]);

  useEffect(() => {
    if (!playing) return;
    const complete = length >= line.length;
    const last = turn === lines.length - 1;
    const timer = window.setTimeout(() => {
      if (!complete) return setLength(length + 2);
      if (last) setRole((role + 1) % interviews.length);
      setTurn(last ? 0 : turn + 1);
      setLength(1);
    }, complete ? (last ? 4200 : 1500) : 46);
    return () => window.clearTimeout(timer);
  }, [playing, line, lines, role, turn, length]);

  return <section className="hero-film">
    <video ref={video} src="/hero.mp4" poster="/hero-poster.jpg" muted loop playsInline preload="metadata" aria-hidden="true"/>
    <div className="hero-grid">
      <div className="hero-copy">
        <h1>Every candidate gets heard.</h1>
        <p>Viva runs the first-round voice interview, follows up on what each person says, and shows you the quote behind every score.</p>
        <div className="actions">
          <Link className="button primary" href="/interviews/new">Create an interview</Link>
          <Link className="button ghost" href="/demo">Watch the walkthrough</Link>
        </div>
      </div>
      <div className="hero-live" aria-label="Sample interview">
        <div className="live-roles" role="group" aria-label="Sample role">
          {interviews.map((item, i) => <button key={item.role} type="button" aria-pressed={role === i}
            onClick={() => { setRole(i); setTurn(0); setLength(1); }}>{item.role}</button>)}
        </div>
        <div className="live-turns">
          {shown.map((text, i) => {
            const index = turn - (shown.length - 1 - i);
            const current = index === turn;
            const viva = index % 2 === 0;
            return <p key={role + "-" + index} className="bubble" data-speaker={viva ? "viva" : "candidate"} data-current={current}>
              <span className="bubble-who">{viva ? "Viva" : "Candidate"}</span>
              <span className="sr-only">{text}</span>
              <span aria-hidden="true">{current && !done ? text.slice(0, length) : text}</span>
            </p>;
          })}
          {turn === lines.length - 1 && done && <p className="evidence-chip"><span className="mark">Quote verified</span> Saved as evidence for {skill}</p>}
        </div>
        <button type="button" className="live-pause" onClick={() => setPaused(playing)}>
          <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">{playing ? <path d="M6 4h4v16H6zm8 0h4v16h-4z"/> : <path d="M6 3v18l15-9z"/>}</svg>
          {playing ? "Pause" : "Play"}
        </button>
      </div>
    </div>
  </section>;
}
