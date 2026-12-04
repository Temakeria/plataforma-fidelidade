"use client";
import { useState } from "react";
import { useData, PageHead, Field, Notice, useNotice } from "@/components/ui";
import { api } from "@/lib/client";

const TRIGGERS: Record<string, string> = {
  card_issued: "Cartão emitido", purchase: "Compra registrada", points_reached: "Saldo atingiu um valor",
  reward_ready: "Completou a cartela de selos", reward_used: "Retirou um prêmio", tier_up: "Subiu de nível",
  referral_completed: "Um amigo indicado entrou", birthday: "Dia do aniversário", inactivity: "Ficou X dias sem visitar",
};
const FILTERS: Record<string, string> = { template: "Cartão é", tier_index: "Nível é (0 = primeiro)", balance_gte: "Saldo maior ou igual a", balance_lte: "Saldo menor ou igual a", stamps_gte: "Selos maior ou igual a", utm: "Origem do cadastro é" };
const STEP_LABEL: Record<string, string> = { wait: "Esperar", message: "Enviar mensagem", add_bonus: "Dar bônus", condition: "Continuar só se" };

const blank = () => ({ name: "", status: "draft", trigger: { type: "card_issued" }, filters: [] as any[], steps: [{ type: "message", channel: "push", text: "" }] as any[] });

export default function Automations() {
  const { data, reload } = useData<{ rows: any[] }>("/api/admin/crud/automations");
  const { data: tpls } = useData<{ rows: any[] }>("/api/admin/crud/card_templates");
  const [a, setA] = useState<any>(null);
  const n = useNotice();

  async function save() {
    const { id, run_count, created_at, ...body } = a;
    try { await api(id ? `/api/admin/crud/automations/${id}` : "/api/admin/crud/automations", body, id ? "PUT" : "POST"); setA(null); reload(); n.ok("Automação salva."); }
    catch (e) { n.err(e); }
  }
  const setStep = (i: number, p: any) => { const s = [...a.steps]; s[i] = { ...s[i], ...p }; setA({ ...a, steps: s }); };
  const filterValue = (f: any, onChange: (v: string) => void) => f.field === "template"
    ? <select className="input" value={f.value} onChange={(e) => onChange(e.target.value)}><option value="">—</option>{tpls?.rows.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
    : <input className="input" value={f.value} onChange={(e) => onChange(e.target.value)} />;

  return (
    <>
      <PageHead title="Automações" sub="Gatilho → condições → passos. Saldos em R$ são em centavos nas condições (ex.: 5000 = R$ 50).">
        <button className="btn primary" onClick={() => setA(blank())}>Nova automação</button>
      </PageHead>
      <Notice msg={n.msg} />
      {a && (
        <section className="panel stack" style={{ marginBottom: 18 }}>
          <Field label="Nome"><input className="input" value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} placeholder="Reativar quem sumiu" /></Field>
          <h3>Quando</h3>
          <div className="grid2">
            <Field label="Gatilho"><select className="input" value={a.trigger.type} onChange={(e) => setA({ ...a, trigger: { type: e.target.value } })}>{Object.entries(TRIGGERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            {a.trigger.type === "points_reached" && <Field label="Saldo mínimo"><input className="input" type="number" value={a.trigger.threshold ?? ""} onChange={(e) => setA({ ...a, trigger: { ...a.trigger, threshold: Number(e.target.value) } })} /></Field>}
            {a.trigger.type === "inactivity" && <Field label="Dias sem visita"><input className="input" type="number" value={a.trigger.days ?? 30} onChange={(e) => setA({ ...a, trigger: { ...a.trigger, days: Number(e.target.value) } })} /></Field>}
          </div>
          <label className="check"><input type="checkbox" checked={!!a.trigger.oncePerCard || a.trigger.type === "points_reached"} disabled={a.trigger.type === "points_reached"} onChange={(e) => setA({ ...a, trigger: { ...a.trigger, oncePerCard: e.target.checked } })} />Rodar no máximo uma vez por cliente</label>
          <h3>Só se</h3>
          {a.filters.map((f: any, i: number) => (
            <div key={i} className="listedit"><div className="item">
              <Field label="Condição"><select className="input" value={f.field} onChange={(e) => { const fs = [...a.filters]; fs[i] = { field: e.target.value, value: "" }; setA({ ...a, filters: fs }); }}>{Object.entries(FILTERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
              <Field label="Valor">{filterValue(f, (v) => { const fs = [...a.filters]; fs[i] = { ...f, value: v }; setA({ ...a, filters: fs }); })}</Field>
              <button className="btn ghost" onClick={() => setA({ ...a, filters: a.filters.filter((_: any, j: number) => j !== i) })}>Remover</button>
            </div></div>
          ))}
          <div><button className="btn" onClick={() => setA({ ...a, filters: [...a.filters, { field: "template", value: "" }] })}>Adicionar condição</button></div>
          <h3>Fazer, em ordem</h3>
          <ol className="stack" style={{ paddingLeft: 20, margin: 0 }}>
            {a.steps.map((s: any, i: number) => (
              <li key={i}><div className="listedit"><div className="item">
                <Field label="Passo"><select className="input" value={s.type} onChange={(e) => { const t = e.target.value; const st = [...a.steps]; st[i] = t === "wait" ? { type: t, minutes: 60 } : t === "message" ? { type: t, channel: "push", text: "" } : t === "add_bonus" ? { type: t, amount: 1 } : { type: t, filter: { field: "balance_gte", value: "" } }; setA({ ...a, steps: st }); }}>{Object.entries(STEP_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
                {s.type === "wait" && <Field label="Minutos" hint="1440 = 1 dia"><input className="input" type="number" min={1} value={s.minutes} onChange={(e) => setStep(i, { minutes: Number(e.target.value) })} /></Field>}
                {s.type === "message" && <>
                  <Field label="Canal"><select className="input" value={s.channel} onChange={(e) => setStep(i, { channel: e.target.value })}><option value="push">Push</option><option value="whatsapp">WhatsApp</option><option value="sms">SMS</option><option value="email">E-mail</option></select></Field>
                  <Field label="Título"><input className="input" value={s.title ?? ""} onChange={(e) => setStep(i, { title: e.target.value })} /></Field>
                  <Field label="Texto"><input className="input" value={s.text} onChange={(e) => setStep(i, { text: e.target.value })} placeholder="Oi {nome}…" /></Field>
                </>}
                {s.type === "add_bonus" && <Field label="Quantidade" hint="Selos, pontos ou centavos"><input className="input" type="number" min={1} value={s.amount} onChange={(e) => setStep(i, { amount: Number(e.target.value) })} /></Field>}
                {s.type === "condition" && <>
                  <Field label="Condição"><select className="input" value={s.filter.field} onChange={(e) => setStep(i, { filter: { field: e.target.value, value: "" } })}>{Object.entries(FILTERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
                  <Field label="Valor">{filterValue(s.filter, (v) => setStep(i, { filter: { ...s.filter, value: v } }))}</Field>
                </>}
                <button className="btn ghost" disabled={a.steps.length <= 1} onClick={() => setA({ ...a, steps: a.steps.filter((_: any, j: number) => j !== i) })}>Remover</button>
              </div></div></li>
            ))}
          </ol>
          <div><button className="btn" onClick={() => setA({ ...a, steps: [...a.steps, { type: "message", channel: "push", text: "" }] })}>Adicionar passo</button></div>
          <p className="small mute">WhatsApp, SMS e e-mail só chegam para quem aceitou ofertas no cadastro.</p>
          <div className="row">
            <button className="btn primary" disabled={!a.name} onClick={save}>Salvar</button>
            <label className="check"><input type="checkbox" checked={a.status === "active"} onChange={(e) => setA({ ...a, status: e.target.checked ? "active" : "draft" })} />Ativa</label>
            <button className="btn" onClick={() => setA(null)}>Cancelar</button>
          </div>
        </section>
      )}
      <div className="panel table-wrap">
        <table className="table"><thead><tr><th>Automação</th><th>Gatilho</th><th>Passos</th><th>Disparos</th><th>Situação</th><th /></tr></thead>
          <tbody>{data?.rows.map((r) => (
            <tr key={r.id}><td><b>{r.name}</b></td><td>{TRIGGERS[r.trigger?.type] ?? r.trigger?.type}</td>
              <td className="small">{r.steps.map((s: any) => STEP_LABEL[s.type]).join(" → ")}</td><td className="num">{r.run_count}</td>
              <td><span className={`tag ${r.status === "active" ? "ok" : ""}`}>{r.status === "active" ? "Ativa" : "Rascunho"}</span></td>
              <td className="row"><button className="btn ghost" onClick={() => setA({ ...r })}>Editar</button>
                <button className="btn ghost" onClick={async () => { if (confirm("Remover automação?")) { await api(`/api/admin/crud/automations/${r.id}`, undefined, "DELETE"); reload(); } }}>Remover</button></td></tr>
          ))}{data && !data.rows.length && <tr><td colSpan={6} className="empty">Nenhuma automação. Ex.: quem ficar 45 dias sem vir recebe um push com bônus.</td></tr>}</tbody></table>
      </div>
    </>
  );
}
