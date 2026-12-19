import Image from "next/image";
import Link from "next/link";
import { Wordmark } from "@/components/chrome";
import InterviewPreview from "@/components/interview-preview";
import DashboardTour from "@/components/dashboard-tour";
import ScreeningCalculator from "@/components/screening-calculator";
import "./landing.css";

export default function Home() {
  return <div className="landing">
    <header className="landing-nav wrap">
      <Wordmark/>
      <nav aria-label="Main navigation"><a href="#dashboards">Dashboards</a><a href="#workflow">How it works</a><a href="#calculator">Time calculator</a><a href="#report">Sample report</a></nav>
      <div><Link href="/login">Sign in</Link><Link className="blue-cta" href="/dashboard">Get started <span aria-hidden="true">↗</span></Link></div>
    </header>
    <main>
      <section className="demo-stage">
        <h1>AI interviews that listen<br/><em>and follow up.</em></h1>
        <p>Samvad asks about the details candidates share and shows you the evidence behind each score.</p>
        <InterviewPreview/>
        <Link className="watch-tour" href="/demo"><span aria-hidden="true">▶</span> Watch the walkthrough · 3:35</Link>
      </section>
      <DashboardTour/>
      <section className="workflow wrap" id="workflow">
        <div><p className="eyebrow">HOW IT WORKS</p><h2>From the brief to the decision.</h2>
          <Image src="/interview-hero.jpg" alt="A woman wearing headphones on a laptop call" width={1500} height={1000} sizes="(max-width: 680px) 90vw, 420px"/>
        </div>
        <ol>
          <li><h3>Set the rubric</h3><p>Choose competencies, questions, and what each score should reflect.</p></li>
          <li><h3>Share the interview</h3><p>Candidates join with a link, give consent, and speak at their own pace.</p></li>
          <li><h3>Review the evidence</h3><p>Read verified quotes and flag uncertain scores before saving your decision.</p></li>
        </ol>
      </section>
      <ScreeningCalculator/>
      <section id="report" className="sample wrap">
        <div><p className="eyebrow">SAMPLE ASSESSMENT</p><h2>See what earned the score.</h2><p className="lead">Compare the candidate’s own words with the criteria you set for the role.</p><Link className="blue-cta" href="/dashboard">Open workspace →</Link></div>
        <article className="paper"><p className="eyebrow">BACKEND ENGINEER · EXAMPLE</p><h3>API reliability</h3><p className="mono">3 / 4 · Concrete implementation</p><blockquote>“I used an idempotency key to make retries safe, then tested duplicate requests against the same payment.”</blockquote><p className="subtle">Candidate answer · 02:18</p></article>
      </section>
    </main>
    <footer className="site-footer wrap"><Wordmark/><Link href="/architecture">Architecture</Link><Link href="/credits">Photo credits</Link><Link href="/login">Recruiter workspace ↗</Link></footer>
  </div>;
}
