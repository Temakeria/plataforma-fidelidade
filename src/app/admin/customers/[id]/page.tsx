"use client";
import { useEffect, useState } from "react";
import Pass from "@/components/Pass";
import { useData, PageHead, Field, Tabs, Notice, useNotice } from "@/components/ui";
import { api, brl, toCents, fmtDateTime, TX_LABELS } from "@/lib/client";

export default function CustomerPage({ params }: { params: { id: string } }) {
  const { data, reload, error } = useData<any>(`/api/admin/customers/${params.id}`);
  const [tab, setTab] = useState("history");
  const [form, setForm] = useState<any>(null);
  const [bonus, setBonus] = useState({ amount: "", note: "" });
  const n = useNotice();

  useEffect(() => { if (data) setForm({ ...data.customer, birth_date: data.customer.birth_date ?? "" }); }, [data]);
  if (error) return <div className="alert error">{error}</div>;
  if (!data || !form) return <p className="mute">Carregando…</p>;

  const type = data.template.type;
  const money = type === "cashback" || type === "gift";
  const put = async (body: any, okMsg: string) => { try { const r = await api<any>(`/api/admin/customers/${params.id}`, body, "PUT"); n.ok(r.message ?? okMsg); reload(); } catch (e) { n.err(e); } };

  return (
    <>
      <PageHead title={data.customer.full_name} sub={`${data.template.name} · cliente desde ${new Date(data.customer.created_at).toLocaleDateString("pt-BR")}`}>
        <button className="btn" onClick={() => navigator.clipboard.writeText(data.url).then(() => n.ok("Link do cartão copiado."))}>Copiar link do cartão</button>
        <button className="btn" onClick={() => put({ action: "card_status", status: data.card.status === "blocked" ? "active" : "blocked" }, "Situação alterada.")}>
          {data.card.status === "blocked" ? "Desbloquear cartão" : "Bloquear cartão"}
        </button>
      </PageHead>
      <Notice msg={n.msg} />
      <div className="builder">
        <div>
          <Tabs value={tab} onChange={setTab} tabs={[["history", "Histórico"], ["items", "O que pede"], ["data", "Dados"], ["bonus", "Ajuste de saldo"], ["msgs", "Mensagens e avaliações"]]} />
          {tab === "history" && (
            <div className="panel table-wrap">
              <table className="table">
                <thead><tr><th>Quando</th><th>O quê</th><th>Valor</th><th>Saldo</th><th>Loja</th><th>Por</th></tr></thead>
                <tbody>{data.transactions.map((t: any) => (
                  <tr key={t.id}>
                    <td className="small">{fmtDateTime(t.created_at)}</td>
                    <td>{TX_LABELS[t.kind] ?? t.kind}{t.meta?.note && <div className="small mute">{t.meta.note}</div>}{t.meta?.item && <div className="small mute">{t.meta.item}</div>}</td>
                    <td className="num">{t.purchase_amount ? brl(t.purchase_amount) : ""}</td>
                    <td className="num">{t.stamps_delta ? `${t.stamps_delta > 0 ? "+" : ""}${t.stamps_delta} selo` : t.visits_delta ? `${t.visits_delta > 0 ? "+" : ""}${t.visits_delta}` : t.balance_delta ? (money ? brl(t.balance_delta) : t.balance_delta) : ""}</td>
                    <td className="small">{t.store?.name ?? ""}</td>
                    <td className="small">{t.source === "saipos" ? "Saipos" : t.manager?.full_name ?? (t.source === "system" ? "Automático" : t.source === "api" ? "API" : t.source === "admin" ? "Painel" : t.source)}</td>
                  </tr>
                ))}
                {!data.transactions.length && <tr><td colSpan={6} className="empty">Sem lançamentos ainda.</td></tr>}</tbody>
              </table>
            </div>
          )}
          {tab === "data" && (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); put({ action: "update", full_name: form.full_name, email: form.email ?? "", phone: form.phone ?? "", cpf: form.cpf ?? "", birth_date: form.birth_date }, "Dados salvos."); }}>
              <div className="grid2">
                <Field label="Nome"><input className="input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></Field>
                <Field label="Celular"><input className="input" value={form.phone ?? ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
                <Field label="CPF"><input className="input" value={form.cpf ?? ""} onChange={(e) => setForm({ ...form, cpf: e.target.value })} /></Field>
                <Field label="E-mail"><input className="input" value={form.email ?? ""} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
                <Field label="Nascimento"><input className="input" type="date" value={form.birth_date} onChange={(e) => setForm({ ...form, birth_date: e.target.value })} /></Field>
              </div>
              {Object.keys(data.customer.extra ?? {}).length > 0 && <div className="small mute">{Object.entries(data.customer.extra).map(([k, v]) => `${k}: ${v}`).join(" · ")}</div>}
              <p className="small mute">Aceita ofertas: {data.customer.consent_marketing ? "sim" : "não"} · Indicado por: {data.referrer?.customer?.full_name ?? "—"} · Indicou {data.referrals} pessoa(s)</p>
              <div className="row">
                <button className="btn primary">Salvar dados</button>
                <button type="button" className="btn" onClick={() => put({ action: "update", blocked: !data.customer.blocked }, "Situação alterada.")}>{data.customer.blocked ? "Desbloquear cliente" : "Bloquear cliente"}</button>
                <span className="spacer" />
                <button type="button" className="btn danger" onClick={async () => {
                  if (!confirm("Apagar os dados pessoais deste cliente (LGPD)? O histórico fica anônimo e não dá para desfazer.")) return;
                  try { await api(`/api/admin/customers/${params.id}`, undefined, "DELETE"); location.href = "/admin/customers"; } catch (e) { n.err(e); }
                }}>Apagar dados (LGPD)</button>
              </div>
            </form>
          )}
          {tab === "bonus" && (
            <form className="panel stack" onSubmit={(e) => { e.preventDefault(); const v = money ? toCents(bonus.amount) : parseInt(bonus.amount); if (v > 0) put({ action: "bonus", amount: v, note: bonus.note }, "Bônus lançado."); }}>
              <p className="mute small">Adiciona {money ? "saldo" : type === "stamps" ? "selos" : type === "multipass" ? "visitas" : "pontos"} com motivo registrado. Para retirar saldo, use o scanner.</p>
              <div className="grid2">
                <Field label={money ? "Valor (R$)" : "Quantidade"}><input className="input" inputMode="decimal" value={bonus.amount} onChange={(e) => setBonus({ ...bonus, amount: e.target.value })} required /></Field>
                <Field label="Motivo"><input className="input" value={bonus.note} onChange={(e) => setBonus({ ...bonus, note: e.target.value })} required /></Field>
              </div>
              <div><button className="btn primary">Lançar bônus</button></div>
            </form>
          )}
          {tab === "items" && <Consumption items={data.items} />}
          {tab === "msgs" && (
            <div className="stack">
              <div className="panel"><h3 style={{ marginBottom: 8 }}>Avaliações</h3>
                {data.feedback.length ? <ul className="hist">{data.feedback.map((f: any, i: number) => <li key={i}><span>{"★".repeat(f.rating)}<span className="mute">{"★".repeat(5 - f.rating)}</span> {f.comment}</span><span className="small mute">{fmtDateTime(f.created_at)}</span></li>)}</ul> : <p className="mute">Nenhuma.</p>}
              </div>
              <div className="panel"><h3 style={{ marginBottom: 8 }}>Mensagens enviadas</h3>
                {data.messages.length ? <ul className="hist">{data.messages.map((m: any, i: number) => <li key={i}><span>{m.channel} · {m.origin}</span><span className={`tag ${m.status === "sent" ? "ok" : "warn"}`}>{m.status === "sent" ? "entregue" : m.status === "no_subscription" ? "sem avisos ativos" : "falhou"}</span></li>)}</ul> : <p className="mute">Nenhuma.</p>}
              </div>
            </div>
          )}
        </div>
        <aside className="preview"><Pass view={data.card.view} /></aside>
      </div>
    </>
  );
}

/** Itens consumidos (Saipos): favoritos e últimos pedidos. */
function Consumption({ items }: { items?: { top: any[]; recent: any[] } }) {
  const top = items?.top ?? [], recent = items?.recent ?? [];
  if (!top.length) return (
    <div className="panel stack">
      <p>Ainda não há produtos para este cliente.</p>
      <p className="mute small">Os itens chegam pela integração com a Saipos quando a venda é ligada ao cliente (CPF na nota ou cupom escaneado). O histórico dos últimos 60 dias é buscado aos poucos depois que a integração é ligada.</p>
    </div>
  );
  const orders: { ref: string; at: string; store?: string; lines: any[] }[] = [];
  for (const r of recent) {
    let o = orders.find((x) => x.ref === r.external_ref);
    if (!o) { o = { ref: r.external_ref, at: r.sold_at, store: r.store?.name, lines: [] }; orders.push(o); }
    o.lines.push(r);
  }
  const qty = (q: number) => Number(q).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  return (
    <div className="stack">
      <div className="panel table-wrap">
        <h3 style={{ margin: "4px 4px 10px" }}>Favoritos</h3>
        <table className="table">
          <thead><tr><th>Produto</th><th className="num">Quantidade</th><th className="num">Em quantas visitas</th><th>Última vez</th></tr></thead>
          <tbody>{top.slice(0, 15).map((t) => (
            <tr key={t.item_key}><td>{t.name}</td><td className="num">{qty(t.quantity)}</td><td className="num">{t.orders}</td><td className="small">{fmtDateTime(t.last_at)}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="panel">
        <h3 style={{ marginBottom: 8 }}>Últimos pedidos</h3>
        <ul className="hist">{orders.slice(0, 10).map((o) => (
          <li key={o.ref} style={{ display: "block" }}>
            <div className="small mute">{fmtDateTime(o.at)}{o.store ? ` · ${o.store}` : ""}</div>
            <div>{o.lines.map((l, i) => <span key={i}>{i ? ", " : ""}{qty(l.quantity)}× {l.name}{l.choices ? <span className="mute"> ({l.choices})</span> : null}</span>)}</div>
          </li>
        ))}</ul>
      </div>
    </div>
  );
}
