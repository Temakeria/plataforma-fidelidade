"use client";
import { useState } from "react";
import { browserClient } from "@/lib/supabase-browser";
import { PLATFORM } from "@/lib/brand";

export default function LoginForm({ next, dark = false }: { next: string; dark?: boolean }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    const { error } = await browserClient().auth.signInWithPassword({ email, password });
    if (error) { setErr("E-mail ou senha incorretos."); setBusy(false); return; }
    window.location.href = next;
  }

  return (
    <form onSubmit={submit} className="stack" style={{ width: "100%", maxWidth: 360 }}>
      <div>
        <span className="wordmark">{PLATFORM.name}</span>
        <h1 style={{ fontSize: 20, marginTop: 14 }}>{dark ? "Entrar no scanner do caixa" : "Entrar no painel"}</h1>
      </div>
      <label className="field"><span>E-mail</span><input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label className="field"><span>Senha</span><input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {err && <div className="alert error" role="alert">{err}</div>}
      <button className="btn primary big" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button>
    </form>
  );
}
