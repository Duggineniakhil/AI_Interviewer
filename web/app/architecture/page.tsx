import Link from "next/link";
import { Wordmark } from "@/components/chrome";
import Explorer from "./explorer";
import "../landing.css";
import "./architecture.css";

export const metadata = { title: "Architecture" };

export default function Architecture() {
  return <div className="landing architecture">
    <header className="landing-nav wrap">
      <Wordmark/>
      <Link href="/" className="text-link">Back to home</Link>
    </header>
    <main className="wrap">
      <p className="eyebrow">SYSTEM ARCHITECTURE</p>
      <h1>Inside a voice interview</h1>
      <p className="intro">Follow an answer from the microphone to the recruiter’s report. Select any step to see what happens there.</p>
      <Explorer/>
      <section className="scope">
        <h2>What’s supported today</h2>
        <p>This development build runs voice interviews in Indian English (en-IN). It leaves scheduling, email, identity checks, video, coding exercises, billing, team permissions and applicant tracking integrations outside the product.</p>
      </section>
    </main>
    <footer className="site-footer wrap"><Wordmark/><Link href="/#dashboards">Dashboard preview</Link><Link href="/#calculator">Time calculator</Link></footer>
  </div>;
}
