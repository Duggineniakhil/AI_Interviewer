"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, ApiError, errorText } from "@/lib/api";
import { Notice, VoicePhoto, Wordmark } from "@/components/chrome";

const storage = "recruiter";

function loginPath() {
  return window.location.pathname === "/ops" ? "/login?next=ops" : "/login";
}

export function Workspace({ children }: { children: (token: string) => React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [token, setToken] = useState("");
  useEffect(() => {
    const current = sessionStorage.getItem(storage);
    if (current) setToken(current);
    else router.replace(loginPath());
  }, [router]);

  useEffect(() => {
    if (!token) return;
    const abort = new AbortController();
    void fetch("/api/interviews", {headers: {Authorization: "Bearer " + token}, signal: abort.signal})
      .then(response => {
        if (response.status === 401 || response.status === 403) {
          sessionStorage.removeItem(storage);
          router.replace(loginPath());
        }
      }).catch(() => {});
    return () => abort.abort();
  }, [router, token]);

  async function signOut() {
    try { await api("logout", {token, body: {}}); }
    finally { sessionStorage.removeItem(storage); router.replace("/login"); }
  }

  return <div className="product">
    <header className="site-header wrap workspace-header"><Wordmark/><nav aria-label="Workspace navigation"><Link href="/dashboard" aria-current={pathname!=="/ops"?"page":undefined}>Interviews</Link><Link href="/ops" aria-current={pathname==="/ops"?"page":undefined}>Ops</Link><button className="button outline" onClick={signOut}>Sign out</button></nav></header>
    <main className="workspace wrap">{token ? children(token) : <p role="status">Opening workspace…</p>}</main>
  </div>;
}

export function Login() {
  const router = useRouter();
  const [create, setCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      if (create) await api("register", {body});
      const login = await api<{token: string}>("login", {body: {email: body.email, password: body.password}});
      sessionStorage.setItem(storage, login.token);
      router.push(new URLSearchParams(window.location.search).get("next") === "ops" ? "/ops" : "/dashboard");
    } catch (err) {
      setError(err instanceof ApiError && err.status === 422 ? "Check your email and use at least 10 characters for your password." : errorText(err));
    } finally { setBusy(false); }
  }

  return <div className="product"><header className="site-header wrap"><Wordmark/><Link className="button outline" href="/demo">Watch demo ↗</Link></header>
    <main className="entry-wrap wrap">
    <VoicePhoto photo="recruiter" label="Samvad for recruiters"/>
    <div className="entry-copy">
    <p className="eyebrow kicker">RECRUITER WORKSPACE</p>
    <h1 key={String(create)}>{create ? <>Create your <em>account.</em></> : <>Welcome <em>back.</em></>}</h1>
    <p className="lead">{create?"Set up your first voice interview.":"Sign in to manage interviews and review candidates."}</p>
    <form className="stack" onSubmit={submit}>
      <label>Email<input type="email" name="email" autoComplete="email" required/></label>
      <label>Password<input type="password" name="password" autoComplete={create ? "new-password" : "current-password"} minLength={10} required/></label>
      {create && <label>Recruiter invite code (if required)<input type="password" name="invite_code" autoComplete="off" maxLength={256}/></label>}
      <Notice>{error}</Notice>
      <button className="button primary" disabled={busy}>{busy ? "Please wait…" : create ? "Create account" : "Sign in"}<span aria-hidden="true">→</span></button>
      <button type="button" className="text-link" disabled={busy} onClick={() => {setCreate(!create);setError("");}}>{create ? "Already registered? Sign in" : "Create an account"}</button>
    </form></div></main></div>;
}
