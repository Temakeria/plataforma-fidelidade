"use client";
import { useState } from "react";
import { PageHead, Field } from "@/components/ui";

export default function Reports() {
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  return (
    <>
      <PageHead title="Relatórios" sub="Arquivos CSV que abrem no Excel (separador ponto e vírgula)." />
      <div className="grid2">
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
