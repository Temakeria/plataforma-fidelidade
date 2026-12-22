"use client";
import { useState } from "react";
import { useData, PageHead, Field, Tabs, Notice, useNotice } from "@/components/ui";
import { api, fmtDateTime, toCents } from "@/lib/client";

const KINDS: Record<string, [string, string]> = {
  welcome: ["Boas-vindas", "Enviado quando o cliente cria o cartão."],
  after_visit: ["Depois da visita", "Agradecimento ou pedido de avaliação após cada compra (use atraso)."],
  reward_ready: ["Prêmio disponível", "Quando completa a cartela de selos."],
  tier_up: ["Subiu de nível", "Quando muda de Bronze para Prata, por exemplo."],
  birthday: ["Aniversário", "Enviado X dias antes do aniversário (0 = no dia)."],
  inactivity: ["Saudade", "Quando o cliente fica X dias sem visitar."],
  expiring: ["Pontos vencendo", "7 dias antes de o saldo vencer."],
};
const CHANNELS: Record<string, string> = { push: "Push (grátis)", whatsapp: "WhatsApp", sms: "SMS", email: "E-mail" };

export default function Messages() {
  const [tab, setTab] = useState("new");
  return (
    <>
      <PageHead title="Mensagens" sub="Use {nome}, {saldo}, {selos}, {nivel}, {link} e {indicacao} para personalizar." />
      <Tabs value={tab} onChange={setTab} tabs={[["new", "Nova campanha"], ["auto", "Automáticas"], ["history", "Histórico"]]} />
      {tab === "new" && <NewCampaign onSent={() => setTab("history")} />}
      {tab === "auto" && <AutoPushes />}
      {tab === "history" && <History />}
    </>
  );
}

function NewCampaign({ onSent }: { onSent: () => void }) {
  const { data: tpls } = useData<{ rows: any[] }>("/api/admin/crud/card_templates");
  const { data: stores } = useData<{ rows: any[] }>("/api/admin/crud/stores");
  const { data: products } = useData<{ rows: any[] }>(`/api/admin/items?from=${new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10)}&limit=500`);
  const [c, setC] = useState({ channel: "push", title: "", body: "", url: "", when: "now", scheduled_at: "" });
  const [seg, setSeg] = useState<any>({});
  const [aud, setAud] = useState<{ audience: number; withConsent: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const n = useNotice();
  const upSeg = (p: any) => { setSeg({ ...seg, ...p }); setAud(null); };

  async function preview() { try { setAud(await api("/api/admin/campaigns", { action: "preview", segment: seg })); } catch (e) { n.err(e); } }
  async function send() {
    if (c.when === "now" && !confirm("Enviar agora para todo o público selecionado?")) return;
    setBusy(true);
    try {
      const r = await api<any>("/api/admin/campaigns", { action: c.when === "now" ? "send" : "schedule", ...c, scheduled_at: c.scheduled_at ? new Date(c.scheduled_at).toISOString() : null, segment: seg });
      n.ok(r.scheduled ? "Campanha agendada." : `Enviada: ${r.stats.sent} entregues de ${r.stats.audience}.`);
      setTimeout(onSent, 1200);
    } catch (e) { n.err(e); }
    setBusy(false);
  }

  return (
    <div className="builder">
      <div className="stack">
        <Notice msg={n.msg} />
        <section className="panel stack">
          <h2>Mensagem</h2>
          <Field label="Canal" hint={c.channel !== "push" ? "Só vai para quem aceitou receber ofertas. Configure o canal em Integrações." : "Chega para quem ativou os avisos no cartão."}>
            <select className="input" value={c.channel} onChange={(e) => setC({ ...c, channel: e.target.value })}>{Object.entries(CHANNELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </Field>
          <Field label={c.channel === "email" ? "Assunto" : "Título"}><input className="input" maxLength={80} value={c.title} onChange={(e) => setC({ ...c, title: e.target.value })} /></Field>
          <Field label="Texto"><textarea className="input" maxLength={1000} value={c.body} onChange={(e) => setC({ ...c, body: e.target.value })} placeholder="Oi {nome}, hoje o temaki sai com selo em dobro!" /></Field>
          {c.channel === "push" && <Field label="Abrir ao tocar (opcional)" hint="Vazio = abre o cartão"><input className="input" value={c.url} onChange={(e) => setC({ ...c, url: e.target.value })} /></Field>}
        </section>
        <section className="panel stack">
          <h2>Para quem</h2>
          <div className="grid2">
            <Field label="Cartão"><select className="input" value={seg.templateIds?.[0] ?? ""} onChange={(e) => upSeg({ templateIds: e.target.value ? [e.target.value] : undefined })}><option value="">Todos</option>{tpls?.rows.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
            <Field label="Última loja visitada"><select className="input" value={seg.storeId ?? ""} onChange={(e) => upSeg({ storeId: e.target.value || undefined })}><option value="">Qualquer</option>{stores?.rows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="Nível (0 = primeiro)"><input className="input" placeholder="ex.: 1,2" value={seg.tiers?.join(",") ?? ""} onChange={(e) => upSeg({ tiers: e.target.value ? e.target.value.split(",").map(Number).filter((x) => !isNaN(x)) : undefined })} /></Field>
            <Field label="Sem visita há (dias)"><input className="input" type="number" value={seg.inactiveDays ?? ""} onChange={(e) => upSeg({ inactiveDays: e.target.value ? Number(e.target.value) : undefined })} /></Field>
            <Field label="Visitou nos últimos (dias)"><input className="input" type="number" value={seg.activeDays ?? ""} onChange={(e) => upSeg({ activeDays: e.target.value ? Number(e.target.value) : undefined })} /></Field>
            <Field label="Aniversariantes do mês"><select className="input" value={seg.birthdayMonth ?? ""} onChange={(e) => upSeg({ birthdayMonth: e.target.value ? Number(e.target.value) : undefined })}><option value="">—</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{new Date(2026, i, 1).toLocaleDateString("pt-BR", { month: "long" })}</option>)}</select></Field>
            <Field label="Origem do cadastro"><input className="input" placeholder="ex.: instagram" value={seg.utm ?? ""} onChange={(e) => upSeg({ utm: e.target.value || undefined })} /></Field>
            <Field label="Saldo mínimo (R$ ou pontos)"><input className="input" value={seg.minBalanceText ?? ""} onChange={(e) => upSeg({ minBalanceText: e.target.value, minBalance: e.target.value ? (e.target.value.includes(",") ? toCents(e.target.value) : Number(e.target.value)) : undefined })} /></Field>
          </div>
          <div className="grid2">
            <Field label="Comprou o produto" hint="Parte do nome. Ex.: temaki salmão"><input className="input" list="product-names" value={seg.boughtItem ?? ""} onChange={(e) => upSeg({ boughtItem: e.target.value || undefined })} /></Field>
            <Field label="...nos últimos (dias)" hint="Vazio = em qualquer época"><input className="input" type="number" value={seg.boughtDays ?? ""} onChange={(e) => upSeg({ boughtDays: e.target.value ? Number(e.target.value) : undefined })} /></Field>
            <Field label="Nunca comprou o produto"><input className="input" list="product-names" value={seg.notBoughtItem ?? ""} onChange={(e) => upSeg({ notBoughtItem: e.target.value || undefined })} /></Field>
          </div>
          <datalist id="product-names">{products?.rows.map((p) => <option key={p.item_key} value={p.name} />)}</datalist>
          <label className="check"><input type="checkbox" checked={!!seg.hasReward} onChange={(e) => upSeg({ hasReward: e.target.checked || undefined })} />Só quem tem prêmio para retirar</label>
          <div className="row"><button className="btn" onClick={preview}>Calcular público</button>
            {aud && <span>{aud.audience.toLocaleString("pt-BR")} cartões{c.channel !== "push" && ` · ${aud.withConsent.toLocaleString("pt-BR")} aceitam ofertas`}</span>}</div>
        </section>
        <section className="panel stack">
          <h2>Quando</h2>
          <label className="check"><input type="radio" checked={c.when === "now"} onChange={() => setC({ ...c, when: "now" })} />Enviar agora</label>
          <label className="check"><input type="radio" checked={c.when === "later"} onChange={() => setC({ ...c, when: "later" })} />Agendar</label>
          {c.when === "later" && <input className="input" type="datetime-local" style={{ maxWidth: 260 }} value={c.scheduled_at} onChange={(e) => setC({ ...c, scheduled_at: e.target.value })} />}
          <div><button className="btn primary" disabled={busy || !c.title || !c.body} onClick={send}>{busy ? "Enviando…" : c.when === "now" ? "Enviar campanha" : "Agendar campanha"}</button></div>
        </section>
      </div>
      <aside className="preview">
        <div className="panel" style={{ background: "#1f1f1f", color: "#fff", borderColor: "#333" }}>
          <div className="small" style={{ opacity: 0.6 }}>Prévia da notificação</div>
          <b>{c.title || "Título"}</b>
          <p className="small" style={{ opacity: 0.9 }}>{(c.body || "Texto da mensagem").replace(/\{nome\}/g, "Maria").replace(/\{saldo\}/g, "R$ 42,50").replace(/\{selos\}/g, "7").replace(/\{nivel\}/g, "Prata")}</p>
        </div>
      </aside>
    </div>
  );
}

function AutoPushes() {
  const { data, reload } = useData<{ rows: any[] }>("/api/admin/crud/auto_pushes");
  const { data: tpls } = useData<{ rows: any[] }>("/api/admin/crud/card_templates");
  const n = useNotice();
  const [form, setForm] = useState<any>({ kind: "welcome", message: "", delay_minutes: 0, days_param: "", template_ids: [], active: true });

  async function save() {
    try {
      await api("/api/admin/crud/auto_pushes", { ...form, days_param: form.days_param === "" ? null : Number(form.days_param), delay_minutes: Number(form.delay_minutes) || 0 });
      setForm({ ...form, message: "" }); reload(); n.ok("Mensagem automática criada.");
    } catch (e) { n.err(e); }
  }
  return (
    <div className="stack">
      <Notice msg={n.msg} />
      <section className="panel stack">
        <h2>Nova mensagem automática (push)</h2>
        <div className="grid2">
          <Field label="Quando" hint={KINDS[form.kind][1]}><select className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>{Object.entries(KINDS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          {["welcome", "after_visit", "reward_ready", "tier_up"].includes(form.kind) && <Field label="Atraso (minutos)" hint="Ex.: 90 após a visita"><input className="input" type="number" min={0} value={form.delay_minutes} onChange={(e) => setForm({ ...form, delay_minutes: e.target.value })} /></Field>}
          {["birthday", "inactivity"].includes(form.kind) && <Field label={form.kind === "birthday" ? "Dias antes" : "Dias sem visita"}><input className="input" type="number" min={0} value={form.days_param} onChange={(e) => setForm({ ...form, days_param: e.target.value })} /></Field>}
          <Field label="Cartão"><select className="input" value={form.template_ids[0] ?? ""} onChange={(e) => setForm({ ...form, template_ids: e.target.value ? [e.target.value] : [] })}><option value="">Todos</option>{tpls?.rows.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
        </div>
        <Field label="Texto"><textarea className="input" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></Field>
        <div><button className="btn primary" disabled={!form.message} onClick={save}>Criar</button></div>
      </section>
      <div className="panel table-wrap">
        <table className="table"><thead><tr><th>Quando</th><th>Texto</th><th>Ativa</th><th /></tr></thead>
          <tbody>{data?.rows.map((r) => (
            <tr key={r.id}>
              <td>{KINDS[r.kind]?.[0] ?? r.kind}{r.delay_minutes ? <div className="small mute">+{r.delay_minutes} min</div> : null}{r.days_param != null ? <div className="small mute">{r.days_param} dias</div> : null}</td>
              <td className="small">{r.message}</td>
              <td><input type="checkbox" checked={r.active} aria-label="Ativa" onChange={async (e) => { await api(`/api/admin/crud/auto_pushes/${r.id}`, { active: e.target.checked }, "PUT"); reload(); }} /></td>
              <td><button className="btn ghost" onClick={async () => { await api(`/api/admin/crud/auto_pushes/${r.id}`, undefined, "DELETE"); reload(); }}>Remover</button></td>
            </tr>
          ))}{data && !data.rows.length && <tr><td colSpan={4} className="empty">Nenhuma mensagem automática.</td></tr>}</tbody></table>
      </div>
    </div>
  );
}

function History() {
  const { data } = useData<{ rows: any[] }>("/api/admin/crud/push_campaigns");
  const ST: Record<string, string> = { sent: "Enviada", scheduled: "Agendada", sending: "Enviando", draft: "Rascunho", failed: "Falhou" };
  return (
    <div className="panel table-wrap">
      <table className="table"><thead><tr><th>Campanha</th><th>Canal</th><th>Situação</th><th>Quando</th><th>Público</th><th>Entregues</th></tr></thead>
        <tbody>{data?.rows.map((c) => (
          <tr key={c.id}><td><b>{c.title}</b><div className="small mute">{c.body.slice(0, 80)}</div></td><td>{CHANNELS[c.channel]}</td>
            <td><span className={`tag ${c.status === "sent" ? "ok" : "warn"}`}>{ST[c.status] ?? c.status}</span></td>
            <td className="small">{fmtDateTime(c.sent_at ?? c.scheduled_at ?? c.created_at)}</td>
            <td className="num">{c.stats?.audience ?? "—"}</td><td className="num">{c.stats?.sent ?? "—"}</td></tr>
        ))}{data && !data.rows.length && <tr><td colSpan={6} className="empty">Nenhuma campanha enviada.</td></tr>}</tbody></table>
    </div>
  );
}
