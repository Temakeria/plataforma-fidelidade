"use client";
import { useEffect, useMemo, useState } from "react";
import Pass from "@/components/Pass";
import { useData, PageHead, Field, Notice, useNotice } from "@/components/ui";
import { api } from "@/lib/client";
import { buildPassView } from "@/lib/view";
import { defaultSettings } from "@/lib/engine/defaults";
import { PLATFORM, resolveBrand, brandVars } from "@/lib/brand";

interface Company { id: string; name: string; slug: string; brand: Record<string, string> }

const COLORS: [string, string, string][] = [
  ["accent", "Destaque", "Botões, selos e detalhes"],
  ["dark", "Escuro", "Fundo do cartão e menu do painel"],
  ["light", "Claro", "Fundo das páginas e texto sobre o escuro"],
];
const LOGOS: [string, string, string][] = [
  ["logoUrl", "Logo para fundo escuro", "Versão clara do logo. Aparece no cartão, menu e scanner. PNG transparente."],
  ["logoDarkUrl", "Logo para fundo claro", "Versão escura do logo, para quando o fundo do cartão for claro."],
  ["iconUrl", "Ícone do app", "Quadrado 512×512. É o ícone quando o cliente salva o cartão no celular."],
];

export default function CompanyPage() {
  const { data, reload } = useData<{ company: Company }>("/api/admin/company");
  const [c, setC] = useState<Company | null>(null);
  const n = useNotice();
  useEffect(() => { if (data) setC(data.company); }, [data]);

  const preview = useMemo(() => c && buildPassView({
    company: { name: c.name, brand: c.brand }, type: "stamps", name: "Cartão fidelidade", settings: { ...defaultSettings("stamps"), stampsRequired: 8 },
    design: {}, info: {}, holder: "Maria Silva", code: "AB12CD34", status: "active", balance: 0, stamps: 3, rewards_available: 0,
    visits_left: 0, total_spent: 0, tier_index: 0, membership_plan: null, membership_until: null, expires_at: null,
  }), [c]);

  if (!c) return <p className="mute">Carregando…</p>;
  const setBrand = (k: string, v: string) => setC({ ...c, brand: { ...c.brand, [k]: v } });
  const resolved = resolveBrand(c.brand) as Record<string, string>;

  async function upload(file: File, key: string) {
    const fd = new FormData(); fd.append("file", file);
    const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
    const j = await res.json();
    if (!res.ok) return n.err(j.error);
    setBrand(key, j.url);
  }
  async function save() {
    try { await api("/api/admin/company", { name: c!.name, brand: c!.brand }, "PUT"); n.ok("Marca salva. Recarregue a página para ver o painel com as novas cores."); reload(); }
    catch (e) { n.err(e); }
  }

  return (
    <>
      <PageHead title="Minha empresa" sub="Nome, logo e cores que aparecem nos cartões, no scanner e neste painel.">
        <button className="btn primary" onClick={save}>Salvar</button>
      </PageHead>
      <Notice msg={n.msg} />
      <div className="builder">
        <div className="stack">
          <section className="panel stack">
            <Field label="Nome da empresa"><input className="input" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
            <p className="small mute">Endereço dos seus cartões: <code>/c/{c.slug}/…</code> — para mudar, fale com o suporte.</p>
          </section>
          <section className="panel stack">
            <h2>Cores</h2>
            <div className="grid2">
              {COLORS.map(([k, label, hint]) => (
                <Field key={k} label={label} hint={hint}>
                  <div className="row">
                    <input type="color" value={resolved[k]} onChange={(e) => setBrand(k, e.target.value)} aria-label={label} />
                    <input className="input" style={{ flex: 1 }} value={c.brand[k] ?? ""} placeholder={(PLATFORM as Record<string, string>)[k]} onChange={(e) => setBrand(k, e.target.value)} />
                  </div>
                </Field>
              ))}
            </div>
            <div className="row branded" style={{ ...brandVars(c.brand), background: resolved.light, padding: 12, borderRadius: 8 } as React.CSSProperties}>
              <button type="button" className="btn primary">Botão de exemplo</button>
              <span style={{ color: resolved.dark }}>Texto sobre o fundo claro</span>
            </div>
          </section>
          <section className="panel stack">
            <h2>Logo e ícone</h2>
            {LOGOS.map(([k, label, hint]) => (
              <Field key={k} label={label} hint={hint}>
                <div className="row">
                  {c.brand[k] && <img src={c.brand[k]} alt="" style={{ height: 40, maxWidth: 160, objectFit: "contain", background: k === "logoDarkUrl" ? resolved.light : resolved.dark, padding: 6, borderRadius: 6 }} />}
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], k)} />
                  {c.brand[k] && <button type="button" className="btn ghost" onClick={() => setBrand(k, "")}>Remover</button>}
                </div>
              </Field>
            ))}
            <p className="small mute">Sem logo, o nome da empresa aparece em texto.</p>
          </section>
        </div>
        <aside className="preview">
          <p className="small mute" style={{ marginBottom: 8, textAlign: "center" }}>Como fica um cartão</p>
          {preview && <Pass view={preview} />}
        </aside>
      </div>
    </>
  );
}
