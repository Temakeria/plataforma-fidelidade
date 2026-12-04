"use client";
import { useState } from "react";
import { useData, PageHead, Field, Notice, useNotice } from "@/components/ui";
import { api, fmtDate } from "@/lib/client";
import { browserClient } from "@/lib/supabase-browser";
import { PLATFORM } from "@/lib/brand";

interface Row {
  id: string; name: string; slug: string; status: "active" | "blocked"; plan: string | null; notes: string | null;
  blocked_reason: string | null; created_at: string;
  stats: { cards: number; customers: number; managers: number; last_activity: string | null } | null;
}
const blank = () => ({ name: "", slug: "", owner_name: "", owner_email: "", owner_password: "", plan: "", accent: "", dark: "", light: "" });

export default function Platform() {
  const { data, error, reload } = useData<{ rows: Row[] }>("/api/platform/companies");
  const [f, setF] = useState<ReturnType<typeof blank> | null>(null);
  const [busy, setBusy] = useState(false);
  const n = useNotice();

  if (error) return (
    <main className="main"><div className="alert error">{error}</div><p style={{ marginTop: 12 }}><a href="/login?next=/plataforma">Entrar com outra conta</a></p></main>
  );

  async function create() {
    if (!f) return;
    setBusy(true);
    try {
      await api("/api/platform/companies", { ...f, brand: { accent: f.accent, dark: f.dark, light: f.light } });
      n.ok(`Empresa criada. ${f.owner_password ? "O responsável já pode entrar com o e-mail e a senha." : "Enviamos um convite por e-mail ao responsável."}`);
      setF(null); reload();
    } catch (e) { n.err(e); }
    setBusy(false);
  }
  async function setStatus(r: Row, status: "active" | "blocked") {
    let reason = "";
    if (status === "blocked") {
      const v = prompt(`Bloquear ${r.name}? A equipe perde o acesso e os cartões dos clientes param de funcionar até reativar.\n\nMotivo (opcional):`);
      if (v === null) return;
      reason = v;
    }
    try { await api(`/api/platform/companies/${r.id}`, { status, reason }, "PUT"); n.ok(status === "blocked" ? "Empresa bloqueada." : "Empresa reativada."); reload(); }
    catch (e) { n.err(e); }
  }

  const rows = data?.rows ?? [];
  const active = rows.filter((r) => r.status === "active").length;

  return (
    <div className="admin">
      <aside className="side">
        <div className="brand"><b>{PLATFORM.name}</b></div>
        <nav>
          <a href="/plataforma" aria-current="page">Empresas</a>
          <a href="/admin">Meu painel de empresa</a>
        </nav>
        <div className="who">
          <div>Administração da plataforma</div>
          <button className="btn ghost small" style={{ padding: "6px 0", color: "var(--on-dark-mute)" }} onClick={async () => { await browserClient().auth.signOut(); location.href = "/login"; }}>Sair</button>
        </div>
      </aside>
      <main className="main">
        <PageHead title="Empresas" sub={data ? `${rows.length} empresas · ${active} ativas` : undefined}>
          <button className="btn primary" onClick={() => setF(blank())}>Nova empresa</button>
        </PageHead>
        <Notice msg={n.msg} />
        {f && (
          <section className="panel stack" style={{ marginBottom: 18 }}>
            <h2>Nova empresa</h2>
            <div className="grid2">
              <Field label="Nome do restaurante"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="Endereço nos links" hint={`/c/${f.slug || "nome-da-empresa"}/…  (vazio = gerado pelo nome)`}><input className="input" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /></Field>
              <Field label="Plano"><input className="input" placeholder="ex.: Fidelidade mensal" value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })} /></Field>
            </div>
            <h3>Responsável (vira dono da empresa)</h3>
            <div className="grid2">
              <Field label="Nome"><input className="input" value={f.owner_name} onChange={(e) => setF({ ...f, owner_name: e.target.value })} /></Field>
              <Field label="E-mail"><input className="input" type="email" value={f.owner_email} onChange={(e) => setF({ ...f, owner_email: e.target.value })} /></Field>
              <Field label="Senha inicial" hint="Vazio = envia convite por e-mail. Se o e-mail já tem login e não é de outra empresa, ele é aproveitado."><input className="input" type="password" autoComplete="new-password" value={f.owner_password} onChange={(e) => setF({ ...f, owner_password: e.target.value })} /></Field>
            </div>
            <details><summary>Cores da marca (opcional — o próprio restaurante pode ajustar depois)</summary>
              <div className="grid2" style={{ marginTop: 10 }}>
                {([["accent", "Destaque"], ["dark", "Escuro"], ["light", "Claro"]] as const).map(([k, l]) => (
                  <Field key={k} label={l}><input className="input" placeholder="#RRGGBB" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
                ))}
              </div>
            </details>
            <div className="row">
              <button className="btn primary" disabled={busy || !f.name || !f.owner_name || !f.owner_email} onClick={create}>{busy ? "Criando…" : "Criar empresa"}</button>
              <button className="btn" onClick={() => setF(null)}>Cancelar</button>
            </div>
          </section>
        )}
        <div className="panel table-wrap">
          <table className="table">
            <thead><tr><th>Empresa</th><th>Plano</th><th>Cartões</th><th>Clientes</th><th>Equipe</th><th>Último lançamento</th><th>Situação</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><b>{r.name}</b><div className="small mute">/c/{r.slug} · desde {fmtDate(r.created_at)}</div></td>
                  <td className="small">{r.plan ?? "—"}</td>
                  <td className="num">{r.stats?.cards ?? 0}</td>
                  <td className="num">{r.stats?.customers ?? 0}</td>
                  <td className="num">{r.stats?.managers ?? 0}</td>
                  <td className="small">{fmtDate(r.stats?.last_activity ?? null)}</td>
                  <td>
                    <span className={`tag ${r.status === "active" ? "ok" : "red"}`}>{r.status === "active" ? "Ativa" : "Bloqueada"}</span>
                    {r.blocked_reason && <div className="small mute">{r.blocked_reason}</div>}
                  </td>
                  <td>{r.status === "active"
                    ? <button className="btn ghost" onClick={() => setStatus(r, "blocked")}>Bloquear</button>
                    : <button className="btn ghost" onClick={() => setStatus(r, "active")}>Reativar</button>}</td>
                </tr>
              ))}
              {data && !rows.length && <tr><td colSpan={8} className="empty">Nenhuma empresa ainda. Crie a primeira para liberar o painel do restaurante.</td></tr>}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}
