"use client";
import { useState } from "react";
import Pass from "@/components/Pass";
import type { PassView } from "@/lib/view";
import type { FormField } from "@/lib/engine/defaults";
import { api } from "@/lib/client";

function maskCpf(v: string) {
  return v.replace(/\D/g, "").slice(0, 11).replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}
function maskPhone(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 10) return d.replace(/(\d{2})(\d)/, "($1) $2").replace(/(\d{4})(\d)/, "$1-$2");
  return d.replace(/(\d{2})(\d)/, "($1) $2").replace(/(\d{5})(\d)/, "$1-$2");
}

export default function IssueForm(props: {
  company: string; slug: string; active: boolean; preview: PassView; fields: FormField[]; info: any; showLogo: boolean;
  utm: string | null; refCode: string | null; referralActive: boolean;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [lgpd, setLgpd] = useState(false);
  const [mkt, setMkt] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const set = (k: string, v: string) => setValues((s) => ({ ...s, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      const r = await api<{ token: string }>("/api/issue", {
        company: props.company, slug: props.slug, values, consentLgpd: lgpd, consentMarketing: mkt, utm: props.utm, ref: props.refCode,
      });
      window.location.href = `/card/${r.token}?novo=1`;
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  return (
    <>
      <Pass view={props.preview} showQr={false} />
      <form className="sheet stack" onSubmit={submit} style={{ color: "var(--dark)" }}>
        <div>
          <h1 style={{ fontSize: 22 }}>Entre para o {props.preview.name}</h1>
          {props.info?.description && <p className="mute" style={{ marginTop: 6 }}>{props.info.description}</p>}
          {props.refCode && props.referralActive && <p className="tag ok" style={{ marginTop: 8 }}>Você foi indicado por um amigo</p>}
        </div>
        {!props.active && <div className="alert info">Este programa ainda não está aberto para cadastro.</div>}
        {props.fields.map((f) => (
          <label className="field" key={f.key}>
            <span>{f.label}{f.required ? "" : " (opcional)"}</span>
            <input
              className="input"
              required={f.required}
              type={f.type === "email" ? "email" : f.type === "date" ? "date" : "text"}
              inputMode={f.type === "cpf" || f.type === "phone" ? "numeric" : undefined}
              autoComplete={f.key === "full_name" ? "name" : f.key === "email" ? "email" : f.key === "phone" ? "tel" : f.key === "birth_date" ? "bday" : "off"}
              value={values[f.key] ?? ""}
              onChange={(e) => set(f.key, f.type === "cpf" ? maskCpf(e.target.value) : f.type === "phone" ? maskPhone(e.target.value) : e.target.value)}
            />
          </label>
        ))}
        <label className="check">
          <input type="checkbox" checked={lgpd} onChange={(e) => setLgpd(e.target.checked)} required />
          <span>{props.info?.privacyText || "Aceito a política de privacidade."}{props.info?.termsUrl && <> <a href={props.info.termsUrl} target="_blank" rel="noreferrer">Ler termos</a></>}</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={mkt} onChange={(e) => setMkt(e.target.checked)} />
          <span>{props.info?.marketingConsentText || "Quero receber ofertas."}</span>
        </label>
        {err && <div className="alert error" role="alert">{err}</div>}
        <button className="btn primary big" disabled={busy || !props.active}>{busy ? "Criando seu cartão…" : "Criar meu cartão"}</button>
        <p className="small mute">Seu cartão fica salvo no celular. Mostre o QR no caixa a cada visita.</p>
      </form>
    </>
  );
}
