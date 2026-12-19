"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { useReducedMotion } from "motion/react";

const interviews = [
  {
    role: "Backend Engineer",
    lines: [
      "Tell me about a time you had to fix a problem in a payment system.",
      "A customer got charged twice when their request timed out. I changed how our API handled retries.",
      "You mentioned retries. How did you make sure a second request couldn’t create another charge?",
      "I added an idempotency key and tested simultaneous requests against the same payment.",
    ],
  },
  {
    role: "Product Designer",
    lines: [
      "Walk me through a design decision that changed after you spoke with a user.",
      "People thought saving a draft would publish it. I rewrote the button labels and added a preview.",
      "How did you check whether the new labels made the difference?",
      "I tested both versions with first-time users and compared how often they hesitated before saving.",
    ],
  },
  {
    role: "Customer Support",
    lines: [
      "Tell me about a customer issue you couldn’t solve on the first call.",
      "A delivery went missing, so I called the warehouse and agreed on a time to check back with the customer.",
      "What did you tell the customer when the warehouse still hadn’t replied?",
      "I called at the promised time, explained the delay and arranged a replacement.",
    ],
  },
];

const bars = Array.from({length: 78}, (_, i) => {
  const envelope = .12 + .88 * Math.pow(Math.sin(i * .147 + .56), 2);
  const level = .23 + .77 * Math.abs(Math.sin(i * 4.2 + 2) * Math.cos(i * .31));
  return {
    height: Math.round(9 + 89 * envelope * level) + "%",
    animationDelay: -(i * 37 % 970) + "ms",
    animationDuration: (480 + i * 137 % 570) + "ms",
  } as CSSProperties;
});

export default function InterviewPreview() {
  const [role, setRole] = useState(0);
  const [turn, setTurn] = useState(0);
  const [length, setLength] = useState(25);
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const [playRequested, setPlayRequested] = useState(false);
  const playing = !paused && (!reduced || playRequested);
  const lines = interviews[role].lines;
  const line = lines[turn];
  const interviewer = turn % 2 === 0;
  const typed = reduced && !playRequested ? line : line.slice(0, length);

  function jump(index: number) {
    setTurn(index);
    setLength(playing ? 1 : lines[index].length);
  }

  useEffect(() => {
    if (!playing) return;
    const complete = length >= line.length;
    const timer = window.setTimeout(() => {
      if (complete) {
        setTurn((turn + 1) % lines.length);
        setLength(1);
      } else {
        setLength(length + 1);
      }
    }, complete ? 2600 : 43);
    return () => window.clearTimeout(timer);
  }, [playing, line, lines, turn, length]);

  return <div className="preview" aria-label="Sample interview">
    <div className="preview-top">
      <div className="role-pick">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="7" width="18" height="14" rx="3"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12q9 4 18 0M12 12v4"/></svg>
        <select aria-label="Choose a sample interview role" value={role} onChange={e=>{
          setRole(Number(e.target.value));
          setTurn(0);
          setLength(playing ? 1 : interviews[Number(e.target.value)].lines[0].length);
        }}>
          {interviews.map((item,i)=><option key={item.role} value={i}>{item.role}</option>)}
        </select>
        <span aria-hidden="true">⌄</span>
      </div>
      <span className="demo-label">Interview preview</span>
    </div>
    <div className="preview-body">
      <div className="candidate-photo">
        <Image src="/candidate.jpg" alt="Candidate in glasses and headphones looking at her laptop" fill sizes="(max-width: 650px) 90vw, 400px" priority/>
        <span className="portrait-label">Candidate</span>
      </div>
      <div className="conversation">
        <div className="caption-label"><span className="speaker-mark" aria-hidden="true"><i/><i/><i/><i/><i/></span>{interviewer ? "Samvad AI" : "Candidate"}</div>
        <div className="spoken">
          <span className="sr-only">{line}</span>
          <span aria-hidden="true">{typed}<span className="caret" data-playing={playing}/></span>
        </div>
        <div className="voice-track" data-playing={playing && length < line.length} aria-hidden="true">
          {bars.map((style,i)=><i style={style} key={i}/>)}
        </div>
      </div>
    </div>
    <div className="preview-bottom">
      <div className="transport">
        <button aria-label={playing ? "Pause preview" : "Play preview"} onClick={()=>{
          setPlayRequested(true);
          setPaused(playing);
        }} className="play-control">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">{playing ? <path d="M6 4h4v16H6zm8 0h4v16h-4z"/> : <path d="M6 3v18l15-9z"/>}</svg>
        </button>
        <button aria-label="Replay preview" onClick={()=>{
          setPlayRequested(true); setPaused(false); setLength(1); setTurn(0);
        }}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" aria-hidden="true"><path d="M3 4v6h6M3 10a9 9 0 1 1 2 8"/></svg></button>
        <div className="turns">{lines.map((_,i)=><button aria-label={"Show line "+(i+1)} aria-current={turn===i?"step":undefined} onClick={()=>jump(i)} key={i}/>)}</div>
      </div>
      <Link href="/interviews/new" className="blue-cta">Create interview <span aria-hidden="true">→</span></Link>
    </div>
  </div>;
}
