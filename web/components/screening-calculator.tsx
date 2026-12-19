"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import "./screening-calculator.css";

const defaults = { candidates: 60, call: 20, review: 5 };
const fields = [
  { key: "candidates", label: "Candidates per month", max: 500 },
  { key: "call", label: "Screening call", max: 60 },
  { key: "review", label: "Report review", max: 60 },
] as const;

function duration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return remainder + " min";
  return hours + "h" + (remainder ? " " + remainder + "m" : "");
}

export default function ScreeningCalculator() {
  const [values, setValues] = useState(defaults);
  const [annual, setAnnual] = useState(false);
  const [draft, setDraft] = useState<{key: keyof typeof defaults; text: string} | null>(null);
  const reduced = useReducedMotion();
  const volume = values.candidates * (annual ? 12 : 1);
  const calls = volume * values.call;
  const reviews = volume * values.review;
  const difference = calls - reviews;
  const longest = Math.max(calls, reviews);
  const period = annual ? "year" : "month";
  const direction = difference > 0 ? "less" : "more";
  const description = difference ? direction + " per " + period : "Same time either way";
  const result = duration(Math.abs(difference));
  const days = Math.abs(difference) / 480;

  return (
    <section id="calculator" className="screening wrap" aria-labelledby="calculator-heading">
      <div className="screening-inputs">
        <p className="eyebrow">TIME CALCULATOR</p>
        <h2 id="calculator-heading">What could your team save?</h2>
        <p>Compare a screening call with the time it takes to review a Samvad report for each candidate.</p>
        {fields.map(({ key, label, max }) => {
          const value = values[key];
          const text = key === "candidates" ? String(value) : value + " min";
          const fill = ((value - 1) / (max - 1)) * 100;
          return (
            <div key={key} className="screening-field">
              <label htmlFor={"estimate-" + key}>{label}</label>
              <div className="estimate-number">
                <input type="number" inputMode="numeric" min={1} max={max}
                  aria-label={label + (key === "candidates" ? " (exact count)" : " in minutes")}
                  value={draft?.key === key ? draft.text : value}
                  onChange={event => {
                    const {value: text, valueAsNumber: number, validity} = event.currentTarget;
                    setDraft({key, text});
                    if (validity.valid && text) setValues({...values, [key]: number});
                  }}
                  onBlur={event => {
                    const number = event.currentTarget.valueAsNumber;
                    if (Number.isFinite(number)) {
                      setValues({...values, [key]: Math.min(max, Math.max(1, Math.round(number)))});
                    }
                    setDraft(null);
                  }}
                  onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
                />
                {key !== "candidates" && <span>min</span>}
              </div>
              <input
                id={"estimate-" + key}
                type="range"
                min={1}
                max={max}
                value={value}
                aria-valuetext={text}
                aria-label={key === "candidates" ? label : label + " per candidate"}
                style={{backgroundImage: "linear-gradient(to right, var(--blue) " + fill + "%, #dee6f7 " + fill + "%)"}}
                onChange={event => setValues({...values, [key]: event.currentTarget.valueAsNumber})}
              />
              {key === "candidates" && (
                <div className="estimate-presets" role="group" aria-label="Quick candidate counts">
                  {[25, 60, 150, 300, 500].map(count => (
                    <button type="button" key={count} aria-pressed={count === value}
                      onClick={() => setValues({...values, candidates: count})}>{count}</button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <div className="estimate-actions">
          <button type="button" className="text-link" onClick={() => {setValues(defaults); setAnnual(false);}}>Reset estimates</button>
          <span aria-hidden="true">{difference ? result + " " + description : description}</span>
        </div>
      </div>
      <div className="screening-results" data-extra={difference < 0}>
        <div className="estimate-period" role="group" aria-label="Show estimates by period">
          {["Monthly", "Yearly"].map((label, index) => (
            <button key={label} type="button" aria-pressed={annual === Boolean(index)}
              onClick={() => setAnnual(Boolean(index))}>{label}</button>
          ))}
        </div>
        <div className="estimate-clock">
          <div className="estimate-ticks" aria-hidden="true">
            {Array.from({length: 61}, (_, i) => (
              <span key={i} style={{transform: "rotate(" + (i * 3 - 90) + "deg)"}}>
                <motion.i
                  initial={reduced ? false : {scaleY: .2}}
                  whileInView={{scaleY: 1}}
                  viewport={{once: true}}
                  transition={{duration: reduced ? 0 : .28, delay: reduced ? 0 : i * .009}}
                  data-lit={i < Math.round(Math.abs(difference) / longest * 61)}
                />
              </span>
            ))}
          </div>
          <output aria-live="polite" aria-atomic="true">
            <strong>{result}</strong>
            {description}
          </output>
        </div>
        <div className="estimate-summary">
          {days >= 1
            ? `≈ ${Number(days.toFixed(1))} workday${days.toFixed(1) === "1.0" ? "" : "s"} at 8 hours a day`
            : duration(Math.abs(values.call - values.review)) + " difference per candidate"}
        </div>
        {[
          { label: "Screening calls", minutes: calls },
          { label: "Reviewing reports", minutes: reviews },
        ].map(({label, minutes}) => (
          <div className="estimate-row" key={label}>
            <div>{label}<span>{duration(minutes)}</span></div>
            <div className="estimate-track" aria-hidden="true">
              <motion.div
                initial={reduced ? false : {scaleX: 0}}
                whileInView={{scaleX: minutes / longest}}
                viewport={{once: true}}
                transition={{duration: reduced ? 0 : .45, ease: "easeOut"}}
              />
            </div>
          </div>
        ))}
        <details>
          <summary>How we calculate this</summary>
          <p>{values.candidates} candidates × {annual && "12 months × "}({values.call} min per call − {values.review} min per review)
            {" = "}{difference < 0 && "−"}{result}. A negative result means reviews take longer.
            {" "}Excludes setup, scheduling and follow-up interviews.</p>
        </details>
      </div>
    </section>
  );
}
