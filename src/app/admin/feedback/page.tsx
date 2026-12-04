"use client";
import { useState } from "react";
import { useData, PageHead } from "@/components/ui";
import { fmtDateTime } from "@/lib/client";

export default function Feedback() {
  const [store, setStore] = useState("");
  const [only, setOnly] = useState(false);
  const { data: stores } = useData<{ rows: any[] }>("/api/admin/crud/stores");
  const { data } = useData<{ rows: any[] }>(`/api/admin/feedback${store ? `?store=${store}` : ""}`);
  const rows = (data?.rows ?? []).filter((r) => !only || r.rating <= 3);
  const avg = rows.length ? rows.reduce((a, r) => a + r.rating, 0) / rows.length : 0;
  return (
    <>
      <PageHead title="Avaliações" sub={rows.length ? `${rows.length} avaliações · média ${avg.toFixed(1)}★` : "Notas que os clientes deixam pelo cartão."}>
        <select className="input" style={{ width: "auto" }} value={store} onChange={(e) => setStore(e.target.value)} aria-label="Loja"><option value="">Todas as lojas</option>{stores?.rows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />Só notas até 3</label>
        <a className="btn" href="/api/admin/export?type=feedback">Exportar CSV</a>
      </PageHead>
      <div className="panel table-wrap">
        <table className="table"><thead><tr><th>Nota</th><th>Comentário</th><th>Cliente</th><th>Loja</th><th>Quando</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td style={{ color: r.rating <= 3 ? "var(--accent-ink)" : undefined, whiteSpace: "nowrap" }} aria-label={`${r.rating} estrelas`}>{"★".repeat(r.rating)}<span className="mute">{"★".repeat(5 - r.rating)}</span></td>
              <td>{r.comment || <span className="mute">—</span>}</td>
              <td>{r.card ? <a href={`/admin/customers/${r.card.id}`}>{r.card.customer?.full_name}</a> : "—"}<div className="small mute">{r.card?.customer?.phone}</div></td>
              <td>{r.store?.name ?? "—"}</td><td className="small">{fmtDateTime(r.created_at)}</td>
            </tr>
          ))}{!rows.length && <tr><td colSpan={5} className="empty">Nenhuma avaliação.</td></tr>}</tbody></table>
      </div>
    </>
  );
}
