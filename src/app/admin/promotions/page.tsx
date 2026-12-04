"use client";
import { useState } from "react";
import { useData, PageHead, Field, Notice, useNotice } from "@/components/ui";
import { api, fmtDateTime } from "@/lib/client";

const empty = () => ({ name: "", description: "", template_ids: [] as string[], starts_at: "", ends_at: "", banner_url: "", push_on_start: "", push_on_end: "", limit_per_member: "", max_global_uses: "", active: true });
const toLocal = (iso: string) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

export default function Promotions() {
  const { data, reload } = useData<{ rows: any[] }>("/api/admin/crud/promotions");
  const { data: tpls } = useData<{ rows: any[] }>("/api/admin/crud/card_templates");
  const [f, setF] = useState<any>(null);
  const n = useNotice();

  async function upload(file: File) {
    const fd = new FormData(); fd.append("file", file);
    const r = await fetch("/api/admin/upload", { method: "POST", body: fd }); const j = await r.json();
    if (r.ok) setF({ ...f, banner_url: j.url }); else n.err(j.error);
  }
  async function save() {
    const body = { ...f, starts_at: new Date(f.starts_at).toISOString(), ends_at: new Date(f.ends_at).toISOString(),
      limit_per_member: f.limit_per_member === "" ? null : Number(f.limit_per_member), max_global_uses: f.max_global_uses === "" ? null : Number(f.max_global_uses) };
    delete body.id; delete body.uses; delete body.created_at; delete body.start_pushed; delete body.end_pushed;
    try {
      await api(f.id ? `/api/admin/crud/promotions/${f.id}` : "/api/admin/crud/promotions", body, f.id ? "PUT" : "POST");
      setF(null); reload(); n.ok("Promoção salva.");
    } catch (e) { n.err(e); }
  }
  const now = Date.now();

  return (
    <>
      <PageHead title="Promoções" sub="Mudam o visual do cartão durante o período e avisam o cliente no início e no fim. Não mudam as regras de pontos.">
        <button className="btn primary" onClick={() => setF(empty())}>Nova promoção</button>
      </PageHead>
      <Notice msg={n.msg} />
      {f && (
        <section className="panel stack" style={{ marginBottom: 18 }}>
          <div className="grid2">
            <Field label="Nome"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Semana do Temaki" /></Field>
            <Field label="Cartões"><select className="input" multiple value={f.template_ids} style={{ minHeight: 80 }} onChange={(e) => setF({ ...f, template_ids: Array.from(e.target.selectedOptions, (o) => o.value) })}>{tpls?.rows.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
            <Field label="Início"><input className="input" type="datetime-local" value={toLocal(f.starts_at) || f.starts_at} onChange={(e) => setF({ ...f, starts_at: e.target.value })} /></Field>
            <Field label="Fim"><input className="input" type="datetime-local" value={toLocal(f.ends_at) || f.ends_at} onChange={(e) => setF({ ...f, ends_at: e.target.value })} /></Field>
            <Field label="Usos por cliente" hint="Vazio = sem limite"><input className="input" type="number" min={1} value={f.limit_per_member ?? ""} onChange={(e) => setF({ ...f, limit_per_member: e.target.value })} /></Field>
            <Field label="Usos no total" hint="Vazio = sem limite"><input className="input" type="number" min={1} value={f.max_global_uses ?? ""} onChange={(e) => setF({ ...f, max_global_uses: e.target.value })} /></Field>
          </div>
          <Field label="Descrição no cartão"><input className="input" value={f.description ?? ""} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <Field label="Imagem do cartão durante a promoção" hint="960×252, até 3 MB">
            <div className="row">{f.banner_url && <img src={f.banner_url} alt="" style={{ height: 40 }} />}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></div>
          </Field>
          <div className="grid2">
            <Field label="Push no início (opcional)"><input className="input" value={f.push_on_start ?? ""} onChange={(e) => setF({ ...f, push_on_start: e.target.value })} /></Field>
            <Field label="Push no fim (opcional)"><input className="input" value={f.push_on_end ?? ""} onChange={(e) => setF({ ...f, push_on_end: e.target.value })} /></Field>
          </div>
          <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Ativa</label>
          <div className="row"><button className="btn primary" disabled={!f.name || !f.starts_at || !f.ends_at || !f.template_ids.length} onClick={save}>Salvar promoção</button><button className="btn" onClick={() => setF(null)}>Cancelar</button></div>
        </section>
      )}
      <div className="panel table-wrap">
        <table className="table"><thead><tr><th>Promoção</th><th>Período</th><th>Usos</th><th>Situação</th><th /></tr></thead>
          <tbody>{data?.rows.map((p) => {
            const live = p.active && new Date(p.starts_at).getTime() <= now && new Date(p.ends_at).getTime() >= now;
            return (
              <tr key={p.id}><td><b>{p.name}</b><div className="small mute">{p.description}</div></td>
                <td className="small">{fmtDateTime(p.starts_at)} → {fmtDateTime(p.ends_at)}</td>
                <td className="num">{p.uses}{p.max_global_uses ? ` / ${p.max_global_uses}` : ""}</td>
                <td><span className={`tag ${live ? "ok" : ""}`}>{live ? "No ar" : !p.active ? "Desligada" : new Date(p.ends_at).getTime() < now ? "Encerrada" : "Agendada"}</span></td>
                <td className="row"><button className="btn ghost" onClick={() => setF({ ...p })}>Editar</button>
                  <button className="btn ghost" onClick={async () => { if (confirm("Remover promoção?")) { await api(`/api/admin/crud/promotions/${p.id}`, undefined, "DELETE"); reload(); } }}>Remover</button></td></tr>
            );
          })}{data && !data.rows.length && <tr><td colSpan={5} className="empty">Nenhuma promoção.</td></tr>}</tbody></table>
      </div>
    </>
  );
}
