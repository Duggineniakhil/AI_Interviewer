import Link from "next/link";
import { Wordmark } from "@/components/chrome";
import Player from "./player";
import "../landing.css";
import "./demo.css";

export const metadata = {title:"Product walkthrough"};

export default function Demo() {
  return <div className="landing demo-film">
    <header className="wrap landing-nav"><Wordmark/><Link href="/">Back to home</Link></header>
    <main className="wrap">
      <p className="eyebrow">ILLUSTRATED WALKTHROUGH · 3:35</p>
      <h1>From question to evidence</h1>
      <p>Follow a sample engineering interview with synthetic answers and narrated examples.</p>
      <Player/>
    </main>
    <footer className="site-footer wrap"><Wordmark/><Link href="/architecture">Architecture</Link><Link href="/dashboard">Recruiter workspace →</Link></footer>
  </div>;
}
