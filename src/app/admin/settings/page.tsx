"use client";
import { useEffect, useState } from "react";
import { useData, PageHead, Field, Tabs, Notice, useNotice } from "@/components/ui";
import { api, fmtDateTime, brl } from "@/lib/client";

const EVENTS: Record<string, string> = {
  "card.issued": "Cartão emitido", "transaction.created": "Transação registrada", "reward.ready": "Prêmio disponível",
  "tier.up": "Subiu de nível", "referral.completed": "Indicação concluída", "feedback.created": "Avaliação recebida", "customer.updated": "Cliente atualizado",
};

export default function Settings() {
  const [tab, setTab] = useState("saipos");
  return (
    <>
      <PageHead title="Integrações" sub="Conexões com Saipos, WhatsApp, SMS, e-mail, Telegram e sistemas externos." />
      <Tabs value={tab} onChange={setTab} tabs={[["saipos", "Saipos"], ["channels", "Canais de mensagem"], ["alerts", "Alertas"], ["webhooks", "Webhooks"], ["api", "API"]]} />
      {tab === "saipos" && <Saipos />}
      {tab === "channels" && <Channels />}
      {tab === "alerts" && <Alerts />}
      {tab === "webhooks" && <Webhooks />}
      {tab === "api" && <ApiKeys />}
    </>
  );
}

function useSettings() {
  const { data, reload } = useData<{ settings: Record<string, any>; vapidConfigured: boolean; cronConfigured: boolean }>("/api/admin/settings");
  const n = useNotice();
  const save = async (key: string, value: any) => { try { await api("/api/admin/settings", { key, value }, "PUT"); n.ok("Salvo."); reload(); } catch (e) { n.err(e); } };
  return { data, save, n };
}

function Form({ fields, initial, onSave }: { fields: [string, string, string?][]; initial: Record<string, any>; onSave: (v: Record<string, any>) => void }) {
  const [v, setV] = useState<Record<string, any>>(initial);
  useEffect(() => setV(initial), [initial]);
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onSave(v); }}>
      <div className="grid2">
        {fields.map(([k, l, type]) => (
          <Field key={k} label={l}>
            {type === "select-wa" ? <select className="input" value={v[k] ?? "zapi"} onChange={(e) => setV({ ...v, [k]: e.target.value })}><option value="zapi">Z-API</option><option value="meta">Meta (WhatsApp Cloud API)</option></select>
              : <input className="input" type={type === "secret" ? "password" : "text"} autoComplete="off" value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}
          </Field>
        ))}
      </div>
      <div><button className="btn primary">Salvar</button></div>
    </form>
  );
}

function Saipos() {
  const { data, save, n } = useSettings();
  const { data: tpls } = useData<{ rows: any[] }>("/api/admin/crud/card_templates");
  const { data: st, reload } = useData<any>("/api/admin/saipos");
  const [date, setDate] = useState(new Date(Date.now() - 86400000).toISOString().slice(0, 10));
  const [sample, setSample] = useState("");
  const [busy, setBusy] = useState(false);
  const cfg = data?.settings.saipos ?? {};
  const [v, setV] = useState<any>(null);
  useEffect(() => { if (data) setV({ enabled: false, includeDelivery: false, templateSlug: "", token: "", receiptScan: true, receiptDays: 3, ...cfg, documentPaths: (cfg.documentPaths ?? []).join(", ") }); }, [data]);

  async function run(test: boolean) {
    setBusy(true);
    const fmt = (t: any) => `Vendas: ${t.sales} · creditadas: ${t.credited} · sem CPF: ${t.noDocument} · CPF sem cartão: ${t.noCustomer} · já lançadas: ${t.duplicate}${t.receipts != null ? ` · cupons fiscais lidos: ${t.receipts}` : ""}${t.receiptCredited ? ` · cupons creditados: ${t.receiptCredited}` : ""}`;
    const total: any = {};
    try {
      let sales;
      if (test) { const j = JSON.parse(sample); sales = Array.isArray(j) ? j : j.sales; }
      // A rede toda não cabe numa chamada: o servidor devolve onde parou e o painel continua.
      let offset: number | null = 0;
      let slowRuns = 0;
      while (offset !== null) {
        const r: any = await api<any>("/api/admin/saipos", { date, sales, offset });
        // Saipos lenta: o servidor parou sem perder nada; tenta de novo algumas vezes antes de desistir.
        if (r.slow && r.nextOffset === offset) {
          if (++slowRuns >= 4) throw new Error("A Saipos está demorando demais para responder agora. Tente de novo em alguns minutos.");
        } else slowRuns = 0;
        for (const [k, val] of Object.entries(r.result ?? {})) if (typeof val === "number") total[k] = (total[k] ?? 0) + val;
        offset = sales ? null : r.nextOffset ?? null;
        if (offset !== null) n.ok(`Lendo vendas… ${fmt(total)}`);
      }
      n.ok(fmt(total));
      reload();
    } catch (e) {
      const partial = Object.keys(total).length ? ` Até parar: ${fmt(total)}.` : "";
      n.err(new Error(`${(e as Error).message}${partial}`));
    }
    setBusy(false);
  }
  if (!v) return null;
  return (
    <div className="stack">
      <Notice msg={n.msg} />
      <section className="panel stack">
        <h2>Crédito automático pelas vendas</h2>
        <p className="mute small">A cada 30 minutos o sistema lê as vendas do Saipos da sua empresa e credita no cartão do cliente que informou o CPF na nota. Cada venda entra uma vez só. Vendas de clientes ainda sem cartão ficam guardadas 7 dias e são creditadas se ele se cadastrar.</p>
        <div className="grid2">
          <Field label="Token da API Saipos"><input className="input" type="password" autoComplete="off" value={v.token} onChange={(e) => setV({ ...v, token: e.target.value })} /></Field>
          <Field label="Cartão que recebe o crédito"><select className="input" value={v.templateSlug} onChange={(e) => setV({ ...v, templateSlug: e.target.value })}><option value="">Escolha</option>{tpls?.rows.filter((t) => ["cashback", "stamps", "rewards", "discount"].includes(t.type)).map((t) => <option key={t.id} value={t.slug}>{t.name}</option>)}</select></Field>
          <Field label="Onde está o CPF na venda (avançado)" hint="Deixe vazio para detectar automaticamente. Ex.: customer.cpf"><input className="input" value={v.documentPaths} onChange={(e) => setV({ ...v, documentPaths: e.target.value })} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={!!v.includeDelivery} onChange={(e) => setV({ ...v, includeDelivery: e.target.checked })} />Incluir vendas de delivery</label>
        <label className="check"><input type="checkbox" checked={!!v.receiptScan} onChange={(e) => setV({ ...v, receiptScan: e.target.checked })} />Cliente pode escanear o QR do cupom fiscal para ganhar o cashback</label>
        {v.receiptScan && (
          <Field label="Prazo para escanear o cupom (dias)" hint="Depois disso o cupom não vale mais. Cada cupom vale uma vez só.">
            <input className="input" type="number" min={1} max={30} style={{ width: 120 }} value={v.receiptDays ?? 3} onChange={(e) => setV({ ...v, receiptDays: Number(e.target.value) })} />
          </Field>
        )}
        <label className="check"><input type="checkbox" checked={!!v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} />Integração ligada</label>
        <div><button className="btn primary" onClick={() => save("saipos", { ...v, documentPaths: v.documentPaths ? v.documentPaths.split(",").map((s: string) => s.trim()).filter(Boolean) : [] })}>Salvar</button></div>
      </section>
      <section className="panel stack">
        <h2>Sincronizar agora</h2>
        {st?.last && <p className="small mute">Última execução: {fmtDateTime(st.last.last_run_at)} (turno {st.last.last_shift_date}) — {st.last.last_result?.credited ?? 0} creditadas.</p>}
        <div className="row"><input className="input" type="date" style={{ width: "auto" }} value={date} onChange={(e) => setDate(e.target.value)} /><button className="btn" disabled={busy} onClick={() => run(false)}>Buscar vendas do dia</button></div>
        <details><summary>Testar com um JSON exportado do Saipos</summary>
          <div className="stack" style={{ marginTop: 10 }}>
            <textarea className="input" style={{ minHeight: 120, fontFamily: "monospace", fontSize: 12 }} placeholder='{"sales":[...]}' value={sample} onChange={(e) => setSample(e.target.value)} />
            <div><button className="btn" disabled={busy || !sample} onClick={() => run(true)}>Processar JSON</button></div>
          </div>
        </details>
      </section>
      {st?.unmatchedCount > 0 && (
        <section className="panel">
          <h2 style={{ marginBottom: 8 }}>Vendas com CPF sem cartão ({st.unmatchedCount})</h2>
          <p className="small mute" style={{ marginBottom: 8 }}>Clientes que deram CPF na nota mas ainda não entraram no programa — bom público para convite.</p>
          <table className="table"><thead><tr><th>CPF</th><th>Loja</th><th>Valor</th><th>Quando</th></tr></thead>
            <tbody>{st.unmatched.map((u: any) => <tr key={u.external_ref}><td>{u.document?.replace(/(\d{3})\d{6}(\d{2})/, "$1.•••.•••-$2")}</td><td>{u.store?.name}</td><td className="num">{brl(u.amount)}</td><td className="small">{fmtDateTime(u.sale_at ?? u.created_at)}</td></tr>)}</tbody></table>
        </section>
      )}
    </div>
  );
}

function Channels() {
  const { data, save, n } = useSettings();
  if (!data) return null;
  return (
    <div className="stack">
      <Notice msg={n.msg} />
      <section className="panel stack">
        <h2>Push no celular</h2>
        <p className="small">{data.vapidConfigured ? <span className="tag ok">Configurado</span> : <span className="tag warn">Falta configurar as chaves VAPID no servidor (veja o README)</span>}</p>
        <p className="small mute">Gratuito e ilimitado. No iPhone funciona depois que o cliente adiciona o cartão à tela de início (iOS 16.4+).</p>
      </section>
      <section className="panel stack"><h2>WhatsApp</h2>
        <Form initial={data.settings.whatsapp ?? {}} onSave={(v) => save("whatsapp", v)} fields={[["provider", "Provedor", "select-wa"], ["instance", "Z-API: instância"], ["token", "Z-API: token", "secret"], ["clientToken", "Z-API: client token", "secret"], ["phoneNumberId", "Meta: phone number ID"], ["accessToken", "Meta: access token", "secret"]]} />
      </section>
      <section className="panel stack"><h2>SMS (Twilio)</h2>
        <Form initial={data.settings.twilio ?? {}} onSave={(v) => save("twilio", v)} fields={[["accountSid", "Account SID"], ["authToken", "Auth token", "secret"], ["from", "Número remetente (+1…)"]]} />
      </section>
      <section className="panel stack"><h2>E-mail (SMTP)</h2>
        <p className="small mute">Funciona com Mailgun, SendGrid, Amazon SES, Google Workspace ou qualquer SMTP.</p>
        <Form initial={data.settings.smtp ?? {}} onSave={(v) => save("smtp", v)} fields={[["host", "Servidor"], ["port", "Porta"], ["user", "Usuário"], ["pass", "Senha", "secret"], ["from", "Remetente (Restaurante <contato@…>)"]]} />
      </section>
    </div>
  );
}

function Alerts() {
  const { data, save, n } = useSettings();
  if (!data) return null;
  return (
    <div className="stack">
      <Notice msg={n.msg} />
      <section className="panel stack"><h2>Avaliações negativas</h2>
        <Form initial={data.settings.feedback ?? { alertBelow: "3" }} onSave={(v) => save("feedback", { ...v, alertBelow: Number(v.alertBelow) || 3 })} fields={[["alertBelow", "Avisar quando a nota for até"], ["alertEmail", "E-mail que recebe o aviso"]]} />
      </section>
      <section className="panel stack"><h2>Telegram</h2>
        <p className="small mute">Recebe os alertas de avaliação negativa num grupo. Crie um bot com o @BotFather e coloque o ID do grupo.</p>
        <Form initial={data.settings.telegram ?? {}} onSave={(v) => save("telegram", v)} fields={[["botToken", "Token do bot", "secret"], ["chatId", "ID do chat ou grupo"]]} />
      </section>
    </div>
  );
}

function Webhooks() {
  const { data, reload } = useData<{ rows: any[] }>("/api/admin/crud/webhooks");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["transaction.created"]);
  const n = useNotice();
  return (
    <div className="stack">
      <Notice msg={n.msg} />
      <section className="panel stack">
        <h2>Novo webhook</h2>
        <p className="small mute">Enviamos um POST JSON para a URL a cada evento, assinado com HMAC-SHA256 no cabeçalho X-Loyalty-Signature.</p>
        <Field label="URL"><input className="input" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
        <div className="grid2">{Object.entries(EVENTS).map(([k, l]) => (
          <label key={k} className="check"><input type="checkbox" checked={events.includes(k)} onChange={(e) => setEvents(e.target.checked ? [...events, k] : events.filter((x) => x !== k))} />{l}</label>
        ))}</div>
        <div><button className="btn primary" disabled={!url || !events.length} onClick={async () => { try { await api("/api/admin/crud/webhooks", { url, events, active: true }); setUrl(""); reload(); } catch (e) { n.err(e); } }}>Adicionar</button></div>
      </section>
      <div className="panel table-wrap">
        <table className="table"><thead><tr><th>URL</th><th>Eventos</th><th>Envios</th><th>Segredo</th><th /></tr></thead>
          <tbody>{data?.rows.map((w) => (
            <tr key={w.id}><td className="small">{w.url}</td><td className="small">{w.events.map((e: string) => EVENTS[e] ?? e).join(", ")}</td><td className="num">{w.event_count}</td>
              <td><button className="btn ghost" onClick={() => navigator.clipboard.writeText(w.secret).then(() => n.ok("Segredo copiado."))}>Copiar</button></td>
              <td className="row"><label className="check"><input type="checkbox" checked={w.active} onChange={async (e) => { await api(`/api/admin/crud/webhooks/${w.id}`, { active: e.target.checked }, "PUT"); reload(); }} />Ativo</label>
                <button className="btn ghost" onClick={async () => { await api(`/api/admin/crud/webhooks/${w.id}`, undefined, "DELETE"); reload(); }}>Remover</button></td></tr>
          ))}</tbody></table>
      </div>
    </div>
  );
}

function ApiKeys() {
  const { data, reload } = useData<{ rows: any[] }>("/api/admin/api-keys");
  const [name, setName] = useState("");
  const [created, setCreated] = useState("");
  const n = useNotice();
  return (
    <div className="stack">
      <Notice msg={n.msg} />
      <section className="panel stack">
        <h2>Chaves de API</h2>
        <p className="small mute">Para integrar PDV, site ou app. Envie <code>Authorization: Bearer &lt;chave&gt;</code>. Endpoints: <code>GET /api/v1/cards?cpf=</code>, <code>POST /api/v1/cards</code> e <code>POST /api/v1/cards/&lt;código&gt;/operations</code>.</p>
        <div className="row"><input className="input" style={{ maxWidth: 260 }} placeholder="Nome (ex.: site)" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn primary" disabled={!name} onClick={async () => { try { const r = await api<{ key: string }>("/api/admin/api-keys", { name }); setCreated(r.key); setName(""); reload(); } catch (e) { n.err(e); } }}>Gerar chave</button></div>
        {created && <div className="alert info"><b>Copie agora — ela não aparece de novo:</b><br /><code style={{ wordBreak: "break-all" }}>{created}</code></div>}
      </section>
      <div className="panel table-wrap">
        <table className="table"><thead><tr><th>Nome</th><th>Início</th><th>Último uso</th><th /></tr></thead>
          <tbody>{data?.rows.map((k) => (
            <tr key={k.id}><td>{k.name}</td><td><code>{k.prefix}…</code></td><td className="small">{fmtDateTime(k.last_used_at)}</td>
              <td>{k.revoked ? <span className="tag">Revogada</span> : <button className="btn ghost" onClick={async () => { await api(`/api/admin/api-keys?id=${k.id}`, undefined, "DELETE"); reload(); }}>Revogar</button>}</td></tr>
          ))}</tbody></table>
      </div>
    </div>
  );
}
