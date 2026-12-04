"use client";
import { useState } from "react";
import Link from "next/link";
import { useData, PageHead, Notice, useNotice } from "@/components/ui";
import { api } from "@/lib/client";
import { CARD_TYPE_LABELS, CARD_TYPE_DESCRIPTIONS, type CardType } from "@/lib/engine/types";

const STATUS: Record<string, [string, string]> = { active: ["Ativo", "ok"], draft: ["Rascunho", "warn"], archived: ["Arquivado", ""] };

export default function CardsPage() {
  const { data } = useData<{ rows: any[] }>("/api/admin/crud/card_templates");
  const { data: co } = useData<{ company: { slug: string } }>("/api/admin/company");
  const [creating, setCreating] = useState(false);
  const [type, setType] = useState<CardType | null>(null);
  const [name, setName] = useState("");
  const n = useNotice();

  async function create() {
    try {
      const r = await api<{ row: { id: string } }>("/api/admin/crud/card_templates", { type, name: name || CARD_TYPE_LABELS[type!] });
      location.href = `/admin/cards/${r.row.id}`;
    } catch (e) { n.err(e); }
  }

  return (
    <>
      <PageHead title="Cartões" sub="Cada cartão é um programa: regras, visual e link de cadastro próprios.">
        <button className="btn primary" onClick={() => setCreating(!creating)}>Novo cartão</button>
      </PageHead>
      <Notice msg={n.msg} />
      {creating && (
        <section className="panel stack" style={{ marginBottom: 18 }}>
          <h2>Que tipo de cartão?</h2>
          <div className="typegrid">
            {(Object.keys(CARD_TYPE_LABELS) as CardType[]).map((t) => (
              <button key={t} type="button" className="typecard" aria-pressed={type === t} onClick={() => setType(t)}>
                <b>{CARD_TYPE_LABELS[t]}</b><span className="small mute">{CARD_TYPE_DESCRIPTIONS[t]}</span>
              </button>
            ))}
          </div>
          {type && (
            <div className="row">
              <input className="input" style={{ maxWidth: 320 }} placeholder={`Nome (ex.: Clube ${CARD_TYPE_LABELS[type]})`} value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn primary" onClick={create}>Criar e configurar</button>
            </div>
          )}
        </section>
      )}
      <div className="panel table-wrap">
        <table className="table">
          <thead><tr><th>Nome</th><th>Tipo</th><th>Link</th><th>Emitidos</th><th>Situação</th></tr></thead>
          <tbody>
            {data?.rows.map((t) => (
              <tr key={t.id} className="click" onClick={() => (location.href = `/admin/cards/${t.id}`)}>
                <td><Link href={`/admin/cards/${t.id}`}>{t.name}</Link></td>
                <td>{CARD_TYPE_LABELS[t.type as CardType]}</td>
                <td className="small mute">/c/{co?.company.slug}/{t.slug}</td>
                <td className="num">{t.issued_count}{t.issue_limit ? ` / ${t.issue_limit}` : ""}</td>
                <td><span className={`tag ${STATUS[t.status]?.[1]}`}>{STATUS[t.status]?.[0]}</span></td>
              </tr>
            ))}
            {data && !data.rows.length && <tr><td colSpan={5} className="empty">Nenhum cartão ainda. Crie o primeiro para gerar o link de cadastro.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
