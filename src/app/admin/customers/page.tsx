"use client";
import { useState } from "react";
import { useData, PageHead } from "@/components/ui";
import { brl, fmtDate } from "@/lib/client";

export default function Customers() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [tpl, setTpl] = useState("");
  const { data: tpls } = useData<{ rows: any[] }>("/api/admin/crud/card_templates");
  const { data, loading } = useData<{ rows: any[]; total: number; size: number }>(`/api/admin/customers?q=${encodeURIComponent(query)}&page=${page}${tpl ? `&template=${tpl}` : ""}`);

  const summary = (r: any) => {
    const t = r.template;
    if (!t) return "";
    if (t.type === "cashback" || t.type === "gift") return brl(r.balance);
    if (t.type === "stamps") return `${r.stamps}/${t.settings?.stampsRequired} selos${r.rewards_available ? ` · ${r.rewards_available} prêmio` : ""}`;
    if (t.type === "rewards") return `${r.balance} pts`;
    if (t.type === "multipass") return `${r.visits_left} visitas`;
    return r.status;
  };

  return (
    <>
      <PageHead title="Clientes" sub={data ? `${data.total.toLocaleString("pt-BR")} cartões` : undefined}>
        <a className="btn" href="/api/admin/export?type=customers">Exportar CSV</a>
      </PageHead>
      <form className="row" style={{ marginBottom: 14 }} onSubmit={(e) => { e.preventDefault(); setPage(0); setQuery(q); }}>
        <input className="input" style={{ flex: 1, minWidth: 220 }} placeholder="Nome, CPF, celular ou código do cartão" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" style={{ width: "auto" }} value={tpl} onChange={(e) => { setTpl(e.target.value); setPage(0); }} aria-label="Cartão">
          <option value="">Todos os cartões</option>
          {tpls?.rows.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <button className="btn">Buscar</button>
      </form>
      <div className="panel table-wrap">
        <table className="table">
          <thead><tr><th>Cliente</th><th>Cartão</th><th>Saldo</th><th>Gasto total</th><th>Última visita</th><th>Origem</th></tr></thead>
          <tbody>
            {data?.rows.map((r) => (
              <tr key={r.id} className="click" onClick={() => (location.href = `/admin/customers/${r.id}`)}>
                <td><a href={`/admin/customers/${r.id}`}>{r.customer.full_name}</a>{r.customer.blocked && <span className="tag red" style={{ marginLeft: 6 }}>bloqueado</span>}<div className="small mute">{r.customer.phone ?? r.customer.email}</div></td>
                <td>{r.template?.name}<div className="small mute">{r.code}</div></td>
                <td className="num">{summary(r)}</td>
                <td className="num">{brl(r.total_spent)}</td>
                <td>{fmtDate(r.last_activity_at)}</td>
                <td className="small">{r.utm_source ?? "direto"}</td>
              </tr>
            ))}
            {!loading && data && !data.rows.length && <tr><td colSpan={6} className="empty">Nenhum cliente encontrado.</td></tr>}
          </tbody>
        </table>
      </div>
      {data && data.total > data.size && (
        <div className="row" style={{ marginTop: 12, justifyContent: "flex-end" }}>
          <button className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
          <span className="small mute">Página {page + 1} de {Math.ceil(data.total / data.size)}</span>
          <button className="btn" disabled={(page + 1) * data.size >= data.total} onClick={() => setPage(page + 1)}>Próxima</button>
        </div>
      )}
    </>
  );
}
