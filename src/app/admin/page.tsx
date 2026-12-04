"use client";
import { useState } from "react";
import { useData, PageHead, Bars } from "@/components/ui";
import { brl } from "@/lib/client";

interface Stats {
  customers_total: number; cards_active: number; new_cards: number; purchases: number; revenue: number;
  earned: number; redeemed: number; rewards_redeemed: number; returning: number; by_source: Record<string, number>;
  by_store: { store: string; revenue: number; purchases: number }[]; daily: { day: string; revenue: number; new_cards: number }[];
  messages_sent: number; feedback_count: number; feedback_avg: number | null;
}

export default function Dashboard() {
  const [days, setDays] = useState(30);
  const [store, setStore] = useState("");
  const { data: stores } = useData<{ rows: { id: string; name: string }[] }>("/api/admin/crud/stores");
  const { data: s, error } = useData<Stats>(`/api/admin/stats?days=${days}${store ? `&store=${store}` : ""}`);

  const ticket = s && s.purchases ? s.revenue / s.purchases : 0;
  const returnRate = s && s.purchases ? Math.round((s.returning / Math.max(s.purchases, 1)) * 100) : 0;
  const sources = s ? Object.entries(s.by_source).sort((a, b) => b[1] - a[1]) : [];
  const day = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

  return (
    <>
      <PageHead title="Visão geral" sub="Compras registradas no programa, pelo scanner, Saipos ou API.">
        <select className="input" style={{ width: "auto" }} value={store} onChange={(e) => setStore(e.target.value)} aria-label="Loja">
          <option value="">Todas as lojas</option>
          {stores?.rows.filter((x: any) => x.active !== false).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <select className="input" style={{ width: "auto" }} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Período">
          <option value={7}>7 dias</option><option value={30}>30 dias</option><option value={90}>90 dias</option><option value={365}>12 meses</option>
        </select>
      </PageHead>
      {error && <div className="alert error">{error}</div>}
      {s && (
        <>
          <div className="kpis">
            <div className="kpi"><div className="v">{brl(s.revenue)}</div><div className="l">Vendas com fidelidade</div></div>
            <div className="kpi"><div className="v">{s.purchases.toLocaleString("pt-BR")}</div><div className="l">Compras · ticket {brl(ticket)}</div></div>
            <div className="kpi"><div className="v">{s.new_cards.toLocaleString("pt-BR")}</div><div className="l">Cartões novos</div></div>
            <div className="kpi"><div className="v">{returnRate}%</div><div className="l">Compras de quem já voltou</div></div>
            <div className="kpi"><div className="v">{s.cards_active.toLocaleString("pt-BR")}</div><div className="l">Cartões ativos no total</div></div>
          </div>
          <div className="kpis">
            <div className="kpi"><div className="v">{brl(s.earned)}</div><div className="l">Saldo concedido</div></div>
            <div className="kpi"><div className="v">{brl(s.redeemed)}</div><div className="l">Saldo resgatado</div></div>
            <div className="kpi"><div className="v">{s.rewards_redeemed}</div><div className="l">Prêmios entregues</div></div>
            <div className="kpi"><div className="v">{s.messages_sent.toLocaleString("pt-BR")}</div><div className="l">Mensagens entregues</div></div>
            <div className="kpi"><div className="v">{s.feedback_avg ? s.feedback_avg.toFixed(1) + "★" : "—"}</div><div className="l">{s.feedback_count} avaliações</div></div>
          </div>
          <div className="grid2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
            <section className="panel">
              <h2 style={{ marginBottom: 12 }}>Vendas por dia</h2>
              <Bars data={s.daily.map((d) => ({ x: day(d.day), y: d.revenue }))} format={brl} label="Vendas por dia" />
            </section>
            <section className="panel">
              <h2 style={{ marginBottom: 12 }}>Cadastros por dia</h2>
              <Bars data={s.daily.map((d) => ({ x: day(d.day), y: d.new_cards }))} format={(n) => String(n)} label="Cadastros por dia" />
            </section>
            <section className="panel">
              <h2 style={{ marginBottom: 8 }}>Por loja</h2>
              <table className="table"><thead><tr><th>Loja</th><th>Compras</th><th>Vendas</th></tr></thead>
                <tbody>{s.by_store.sort((a, b) => b.revenue - a.revenue).map((r) => <tr key={r.store}><td>{r.store}</td><td className="num">{r.purchases}</td><td className="num">{brl(r.revenue)}</td></tr>)}
                  {!s.by_store.length && <tr><td colSpan={3} className="mute">Sem compras no período.</td></tr>}</tbody></table>
            </section>
            <section className="panel">
              <h2 style={{ marginBottom: 8 }}>De onde vêm os clientes</h2>
              <table className="table"><thead><tr><th>Origem</th><th>Cartões</th></tr></thead>
                <tbody>{sources.map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{v}</td></tr>)}</tbody></table>
            </section>
          </div>
        </>
      )}
    </>
  );
}
