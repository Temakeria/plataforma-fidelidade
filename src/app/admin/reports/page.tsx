"use client";
import { useState } from "react";
import { PageHead, Field, useData } from "@/components/ui";
import { brl } from "@/lib/client";

export default function Reports() {
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  return (
    <>
      <PageHead title="Relatórios" sub="Arquivos CSV que abrem no Excel (separador ponto e vírgula)." />
      <TopItems />
      <div className="grid2" style={{ marginTop: 18 }}>
        <section className="panel stack">
          <h2>Lançamentos</h2>
          <p className="mute small">Cada compra, resgate, bônus e prêmio, com loja, operador e origem (scanner, Saipos, API).</p>
          <div className="row">
            <Field label="De"><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="Até"><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          </div>
          <div><a className="btn primary" href={`/api/admin/export?type=transactions&from=${from}&to=${to}`}>Baixar lançamentos</a></div>
        </section>
        <section className="panel stack">
          <h2>Clientes e cartões</h2>
          <p className="mute small">Base completa com saldo, gasto total, origem do cadastro e consentimento de ofertas.</p>
          <div><a className="btn primary" href="/api/admin/export?type=customers">Baixar clientes</a></div>
        </section>
        <section className="panel stack">
          <h2>Avaliações</h2>
          <p className="mute small">Notas e comentários por loja.</p>
          <div><a className="btn primary" href="/api/admin/export?type=feedback">Baixar avaliações</a></div>
        </section>
      </div>
    </>
  );
}

/** Produtos mais pedidos pelos clientes do programa (itens da Saipos). */
function TopItems() {
  const iso = (d: Date) => new Date(d.getTime() - 3 * 3600000).toISOString().slice(0, 10);
  const [from, setFrom] = useState(iso(new Date(Date.now() - 30 * 86400000)));
  const [to, setTo] = useState(iso(new Date()));
  const [store, setStore] = useState("");
  const { data: stores } = useData<{ rows: any[] }>("/api/admin/crud/stores");
  const qs = `from=${from}&to=${to}${store ? `&store=${store}` : ""}`;
  const { data, error } = useData<{ rows: any[]; sync: { started: boolean; history?: string | null } }>(`/api/admin/items?${qs}&limit=50`);
  const qty = (q: number) => Number(q).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  return (
    <section className="panel stack">
      <h2>Produtos mais pedidos</h2>
      <p className="mute small">O que os clientes do programa mais consomem, pelos itens das vendas da Saipos ligadas ao cartão (CPF na nota ou cupom escaneado).</p>
      <div className="row">
        <Field label="De"><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Até"><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Loja"><select className="input" value={store} onChange={(e) => setStore(e.target.value)}><option value="">Todas</option>{stores?.rows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      </div>
      {error && <div className="alert error">{error}</div>}
      {data && !data.rows.length && (
        <p className="mute">{data.sync.started
          ? `Nenhum produto neste período.${data.sync.history && data.sync.history !== "done" ? ` O histórico ainda está sendo buscado (já chegou até ${new Date(`${data.sync.history}T12:00:00`).toLocaleDateString("pt-BR")}).` : ""}`
          : "Os produtos aparecem aqui quando a integração com a Saipos está ligada. Depois de ligar, o sistema busca sozinho os últimos 60 dias."}</p>
      )}
      {!!data?.rows.length && (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th className="num">#</th><th>Produto</th><th className="num">Quantidade</th><th className="num">Clientes</th><th className="num">Vendas</th><th className="num">Valor</th></tr></thead>
            <tbody>{data.rows.map((r, i) => (
              <tr key={r.item_key}><td className="num mute">{i + 1}</td><td>{r.name}</td><td className="num">{qty(r.quantity)}</td><td className="num">{r.customers}</td><td className="num">{r.orders}</td><td className="num">{brl(Number(r.revenue))}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <div><a className="btn" href={`/api/admin/items?${qs}&limit=500&format=csv`}>Baixar lista completa</a></div>
    </section>
  );
}
