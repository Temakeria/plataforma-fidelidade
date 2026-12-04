"use client";
import { useState } from "react";
import { useData, PageHead, Field, Tabs, Notice, useNotice } from "@/components/ui";
import { api } from "@/lib/client";

const ROLES: Record<string, string> = { owner: "Dono", admin: "Administrador", manager: "Gerente", cashier: "Caixa" };

export default function Team() {
  const [tab, setTab] = useState("team");
  return (
    <>
      <PageHead title="Lojas e equipe" sub="Cada pessoa que usa o scanner precisa de um login próprio — o mesmo login em dois aparelhos desconecta o primeiro." />
      <Tabs value={tab} onChange={setTab} tabs={[["team", "Equipe"], ["stores", "Lojas"]]} />
      {tab === "team" ? <Managers /> : <Stores />}
    </>
  );
}

function Managers() {
  const { data, reload } = useData<{ rows: any[]; permissions: Record<string, string> }>("/api/admin/managers");
  const { data: stores } = useData<{ rows: any[] }>("/api/admin/crud/stores");
  const [f, setF] = useState<any>(null);
  const n = useNotice();

  async function save() {
    try {
      if (f.id) await api(`/api/admin/managers/${f.id}`, f, "PUT");
      else await api("/api/admin/managers", f);
      setF(null); reload(); n.ok(f.id ? "Alterações salvas." : f.password ? "Login criado." : "Convite enviado por e-mail.");
    } catch (e) { n.err(e); }
  }
  return (
    <div className="stack">
      <Notice msg={n.msg} />
      <div><button className="btn primary" onClick={() => setF({ full_name: "", email: "", role: "cashier", store_id: "", password: "", kiosk: false, permissions: {} })}>Adicionar pessoa</button></div>
      {f && (
        <section className="panel stack">
          <div className="grid2">
            <Field label="Nome"><input className="input" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
            <Field label="E-mail"><input className="input" type="email" disabled={!!f.id} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Papel"><select className="input" value={f.role} disabled={f.role === "owner"} onChange={(e) => setF({ ...f, role: e.target.value })}>{Object.entries(ROLES).filter(([k]) => k !== "owner" || f.role === "owner").map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Loja" hint="Vazio = todas as lojas"><select className="input" value={f.store_id ?? ""} onChange={(e) => setF({ ...f, store_id: e.target.value })}><option value="">Todas</option>{stores?.rows.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label={f.id ? "Nova senha (opcional)" : "Senha"} hint={f.id ? undefined : "Vazio = envia convite por e-mail"}><input className="input" type="password" autoComplete="new-password" value={f.password ?? ""} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          </div>
          <label className="check"><input type="checkbox" checked={!!f.kiosk} onChange={(e) => setF({ ...f, kiosk: e.target.checked })} /><span>Modo totem — tablet no balcão onde o cliente digita o celular para ganhar a visita</span></label>
          <details><summary>Permissões personalizadas</summary>
            <div className="grid2" style={{ marginTop: 10 }}>
              {Object.entries(data?.permissions ?? {}).map(([k, l]) => (
                <label key={k} className="check"><select className="input" style={{ width: 110, minHeight: 32, padding: "2px 6px" }} value={k in (f.permissions ?? {}) ? (f.permissions[k] ? "yes" : "no") : ""}
                  onChange={(e) => { const p = { ...(f.permissions ?? {}) }; if (e.target.value === "") delete p[k]; else p[k] = e.target.value === "yes"; setF({ ...f, permissions: p }); }}>
                  <option value="">padrão</option><option value="yes">permitir</option><option value="no">bloquear</option></select>{l}</label>
              ))}
            </div>
          </details>
          <div className="row"><button className="btn primary" onClick={save}>{f.id ? "Salvar" : "Criar acesso"}</button><button className="btn" onClick={() => setF(null)}>Cancelar</button></div>
        </section>
      )}
      <div className="panel table-wrap">
        <table className="table"><thead><tr><th>Nome</th><th>Papel</th><th>Loja</th><th>Situação</th><th /></tr></thead>
          <tbody>{data?.rows.map((m) => (
            <tr key={m.id}><td>{m.full_name}<div className="small mute">{m.email}</div></td><td>{ROLES[m.role]}{m.kiosk && <span className="tag" style={{ marginLeft: 6 }}>totem</span>}</td>
              <td>{m.store?.name ?? "Todas"}</td><td><span className={`tag ${m.active ? "ok" : ""}`}>{m.active ? "Ativo" : "Desativado"}</span></td>
              <td className="row">{m.role !== "owner" && <>
                <button className="btn ghost" onClick={() => setF({ ...m, store_id: m.store_id ?? "", password: "" })}>Editar</button>
                <button className="btn ghost" onClick={async () => { await api(`/api/admin/managers/${m.id}`, { active: !m.active }, "PUT"); reload(); }}>{m.active ? "Desativar" : "Reativar"}</button></>}</td></tr>
          ))}</tbody></table>
      </div>
    </div>
  );
}

function Stores() {
  const { data, reload } = useData<{ rows: any[] }>("/api/admin/crud/stores");
  const [f, setF] = useState<any>(null);
  const n = useNotice();
  async function save() {
    const { id, created_at, ...body } = f;
    body.lat = body.lat === "" || body.lat == null ? null : Number(body.lat);
    body.lng = body.lng === "" || body.lng == null ? null : Number(body.lng);
    try { await api(id ? `/api/admin/crud/stores/${id}` : "/api/admin/crud/stores", body, id ? "PUT" : "POST"); setF(null); reload(); n.ok("Loja salva."); }
    catch (e) { n.err(e); }
  }
  return (
    <div className="stack">
      <Notice msg={n.msg} />
      <div><button className="btn primary" onClick={() => setF({ name: "", code: "", saipos_store_id: "", cnpj: "", address: "", lat: "", lng: "", geo_message: "", active: true })}>Adicionar loja</button></div>
      {f && (
        <section className="panel stack">
          <div className="grid2">
            <Field label="Nome"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Código interno"><input className="input" value={f.code ?? ""} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
            <Field label="ID da loja no Saipos" hint="Necessário para o crédito automático"><input className="input" value={f.saipos_store_id ?? ""} onChange={(e) => setF({ ...f, saipos_store_id: e.target.value })} /></Field>
            <Field label="CNPJ"><input className="input" value={f.cnpj ?? ""} onChange={(e) => setF({ ...f, cnpj: e.target.value })} /></Field>
            <Field label="Endereço"><input className="input" value={f.address ?? ""} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
            <Field label="Latitude"><input className="input" value={f.lat ?? ""} onChange={(e) => setF({ ...f, lat: e.target.value })} /></Field>
            <Field label="Longitude"><input className="input" value={f.lng ?? ""} onChange={(e) => setF({ ...f, lng: e.target.value })} /></Field>
            <Field label="Mensagem ao passar perto" hint="Usada quando o cartão estiver na Apple Wallet (próxima fase)"><input className="input" value={f.geo_message ?? ""} onChange={(e) => setF({ ...f, geo_message: e.target.value })} /></Field>
          </div>
          <div className="row"><button className="btn primary" disabled={!f.name} onClick={save}>Salvar</button><button className="btn" onClick={() => setF(null)}>Cancelar</button></div>
        </section>
      )}
      <div className="panel table-wrap">
        <table className="table"><thead><tr><th>Loja</th><th>Código</th><th>Saipos</th><th>CNPJ</th><th>Situação</th><th /></tr></thead>
          <tbody>{data?.rows.map((s) => (
            <tr key={s.id}><td>{s.name}</td><td>{s.code ?? "—"}</td><td>{s.saipos_store_id ?? "—"}</td><td className="small">{s.cnpj ?? "—"}</td>
              <td><span className={`tag ${s.active ? "ok" : ""}`}>{s.active ? "Ativa" : "Inativa"}</span></td>
              <td className="row"><button className="btn ghost" onClick={() => setF({ ...s })}>Editar</button>
                {s.active ? <button className="btn ghost" onClick={async () => { await api(`/api/admin/crud/stores/${s.id}`, undefined, "DELETE"); reload(); }}>Desativar</button>
                  : <button className="btn ghost" onClick={async () => { await api(`/api/admin/crud/stores/${s.id}`, { active: true }, "PUT"); reload(); }}>Reativar</button>}</td></tr>
          ))}</tbody></table>
      </div>
    </div>
  );
}
