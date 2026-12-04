"use client";
import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import Pass from "@/components/Pass";
import { useData, PageHead, Field, Tabs, Notice, useNotice } from "@/components/ui";
import { api, brl, toCents, centsToInput } from "@/lib/client";
import { buildPassView } from "@/lib/view";
import { CARD_TYPE_LABELS, type CardType } from "@/lib/engine/types";
import SettingsEditor from "./SettingsEditor";

const DAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export default function Builder({ params }: { params: { id: string } }) {
  const { data } = useData<{ rows: any[] }>(`/api/admin/crud/card_templates?id=${params.id}`);
  const { data: co } = useData<{ company: { name: string; slug: string; brand: any } }>("/api/admin/company");
  const company = co?.company;
  const [t, setT] = useState<any>(null);
  const [tab, setTab] = useState("rules");
  const [dirty, setDirty] = useState(false);
  const n = useNotice();
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  useEffect(() => { if (data?.rows[0]) setT(data.rows[0]); }, [data]);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const preview = useMemo(() => t && company && buildPassView({
    company,
    type: t.type, name: t.name, settings: t.settings, design: t.design, info: t.info, holder: "Maria Silva",
    code: "AB12CD34", status: "active", balance: t.type === "rewards" ? 7 : t.type === "cashback" || t.type === "gift" ? 4250 : 0,
    stamps: Math.min(3, t.settings.stampsRequired ?? 0), rewards_available: 0, visits_left: 7, total_spent: 52000, tier_index: 0,
    membership_plan: t.settings.plans?.[0]?.id ?? null, membership_until: new Date(Date.now() + 20 * 86400000).toISOString(), expires_at: null,
  }), [t, company]);

  if (!t || !company) return <p className="mute">Carregando…</p>;
  const publicLink = `${origin}/c/${company.slug}/${t.slug}`;
  const up = (patch: Record<string, unknown>) => { setT({ ...t, ...patch }); setDirty(true); };
  const upS = (patch: Record<string, unknown>) => up({ settings: { ...t.settings, ...patch } });
  const upD = (patch: Record<string, unknown>) => up({ design: { ...t.design, ...patch } });
  const upI = (patch: Record<string, unknown>) => up({ info: { ...t.info, ...patch } });

  async function save(status?: string) {
    try {
      const r = await api<{ row: any }>(`/api/admin/crud/card_templates/${t.id}`, {
        name: t.name, slug: t.slug, status: status ?? t.status, settings: t.settings, design: t.design, info: t.info,
        form_fields: t.form_fields, issue_limit: Number(t.issue_limit) || 0,
      }, "PUT");
      setT(r.row); setDirty(false);
      n.ok(status === "active" ? "Cartão ativado. O link de cadastro já funciona." : "Alterações salvas.");
    } catch (e) { n.err(e); }
  }

  async function upload(file: File, key: string) {
    const fd = new FormData(); fd.append("file", file);
    const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
    const j = await res.json();
    if (!res.ok) return n.err(j.error);
    upD({ [key]: j.url });
  }

  const s = t.settings;
  const money = t.type === "cashback" || t.type === "gift";
  const unit = t.type === "stamps" ? "selos" : t.type === "multipass" ? "visitas" : money ? "R$" : "pontos";
  const bonusIn = (v: number) => (money ? centsToInput(v) : String(v));
  const bonusOut = (v: string) => (money ? toCents(v) || 0 : parseInt(v) || 0);

  return (
    <>
      <PageHead title={t.name} sub={`${CARD_TYPE_LABELS[t.type as CardType]} · ${t.status === "active" ? "ativo" : t.status === "draft" ? "rascunho" : "arquivado"}`}>
        {t.status === "active" && <a className="btn" href={`/c/${company.slug}/${t.slug}`} target="_blank" rel="noreferrer">Ver página de cadastro</a>}
        <button className="btn" disabled={!dirty} onClick={() => save()}>Salvar</button>
        {t.status !== "active" && <button className="btn primary" onClick={() => save("active")}>Salvar e ativar</button>}
      </PageHead>
      <Notice msg={n.msg} />
      <div className="builder">
        <div>
          <Tabs value={tab} onChange={setTab} tabs={[["rules", "Regras"], ["bonus", "Bônus e validade"], ["design", "Visual"], ["info", "Informações"], ["form", "Cadastro"], ["share", "Divulgação"]]} />

          {tab === "rules" && (
            <div className="stack">
              <div className="grid2">
                <Field label="Nome do cartão"><input className="input" value={t.name} onChange={(e) => up({ name: e.target.value })} /></Field>
                <Field label="Endereço do link" hint={publicLink}><input className="input" value={t.slug} onChange={(e) => up({ slug: e.target.value })} /></Field>
              </div>
              <SettingsEditor type={t.type} s={s} onChange={upS} />
              <section className="panel stack">
                <h3>Horários com bônus (happy hour)</h3>
                <p className="small mute">Multiplica selos, cashback ou pontos em horários de menor movimento.</p>
                {(s.happyHours ?? []).map((h: any, i: number) => (
                  <div key={i} className="listedit"><div className="item">
                    <div className="row" style={{ gap: 4 }}>{DAYS.map((d, di) => (
                      <label key={d} className="check" style={{ fontSize: 12 }}><input type="checkbox" checked={h.days.includes(di)} onChange={(e) => {
                        const hh = [...s.happyHours]; hh[i] = { ...h, days: e.target.checked ? [...h.days, di] : h.days.filter((x: number) => x !== di) }; upS({ happyHours: hh });
                      }} />{d}</label>))}</div>
                    <Field label="De"><input className="input" type="time" value={h.start} onChange={(e) => { const hh = [...s.happyHours]; hh[i] = { ...h, start: e.target.value }; upS({ happyHours: hh }); }} /></Field>
                    <Field label="Até"><input className="input" type="time" value={h.end} onChange={(e) => { const hh = [...s.happyHours]; hh[i] = { ...h, end: e.target.value }; upS({ happyHours: hh }); }} /></Field>
                    <Field label="Multiplicador"><input className="input" type="number" min={1} max={5} value={h.multiplier} onChange={(e) => { const hh = [...s.happyHours]; hh[i] = { ...h, multiplier: Number(e.target.value) }; upS({ happyHours: hh }); }} /></Field>
                    <button className="btn ghost" onClick={() => upS({ happyHours: s.happyHours.filter((_: any, j: number) => j !== i) })}>Remover</button>
                  </div></div>
                ))}
                <div><button className="btn" onClick={() => upS({ happyHours: [...(s.happyHours ?? []), { days: [1, 2, 3], start: "15:00", end: "18:00", multiplier: 2 }] })}>Adicionar horário</button></div>
              </section>
              <label className="check"><input type="checkbox" checked={!!s.requirePurchaseAmount} onChange={(e) => upS({ requirePurchaseAmount: e.target.checked })} />
                <span>Exigir o valor da compra no scanner (entra nos relatórios de vendas)</span></label>
            </div>
          )}

          {tab === "bonus" && (
            <div className="stack">
              {["stamps", "cashback", "rewards", "gift", "multipass"].includes(t.type) && (
                <div className="grid2">
                  <Field label={`Bônus de boas-vindas (${unit})`}><input className="input" inputMode="decimal" value={bonusIn(s.welcomeBonus)} onChange={(e) => upS({ welcomeBonus: bonusOut(e.target.value) })} /></Field>
                  <Field label={`Bônus de aniversário (${unit})`}><input className="input" inputMode="decimal" value={bonusIn(s.birthdayBonus)} onChange={(e) => upS({ birthdayBonus: bonusOut(e.target.value) })} /></Field>
                </div>
              )}
              {["cashback", "rewards"].includes(t.type) && (
                <Field label="Validade de cada ganho (dias)" hint="Cada crédito vence sozinho, contado do dia em que foi ganho. Vazio = não vence.">
                  <input className="input" type="number" min={1} value={s.pointsLifetimeDays ?? ""} onChange={(e) => upS({ pointsLifetimeDays: e.target.value ? Number(e.target.value) : null })} />
                </Field>
              )}
              <section className="panel stack">
                <h3>Validade do cartão</h3>
                {[["unlimited", "Sem validade"], ["fixed", "Até uma data"], ["after_issue", "Dias depois da emissão"]].map(([k, l]) => (
                  <label key={k} className="check"><input type="radio" name="exp" checked={s.expiration.mode === k} onChange={() => upS({ expiration: { ...s.expiration, mode: k } })} />{l}</label>
                ))}
                {s.expiration.mode === "fixed" && <Field label="Data"><input className="input" type="date" value={s.expiration.date?.slice(0, 10) ?? ""} onChange={(e) => upS({ expiration: { ...s.expiration, date: e.target.value } })} /></Field>}
                {s.expiration.mode === "after_issue" && <Field label="Dias"><input className="input" type="number" min={1} value={s.expiration.days ?? ""} onChange={(e) => upS({ expiration: { ...s.expiration, days: Number(e.target.value) } })} /></Field>}
              </section>
              {["stamps", "cashback", "rewards", "gift", "multipass"].includes(t.type) && (
                <section className="panel stack">
                  <h3>Indicação de amigos</h3>
                  <label className="check"><input type="checkbox" checked={s.referral.active} onChange={(e) => upS({ referral: { ...s.referral, active: e.target.checked } })} />Ativar link pessoal de indicação</label>
                  {s.referral.active && (
                    <div className="grid2">
                      <Field label="Bônus vale quando o amigo">
                        <select className="input" value={s.referral.trigger} onChange={(e) => upS({ referral: { ...s.referral, trigger: e.target.value } })}>
                          <option value="first_purchase">Faz a primeira compra</option><option value="install">Cria o cartão</option>
                        </select>
                      </Field>
                      <Field label={`Quem indicou ganha (${unit})`}><input className="input" inputMode="decimal" value={bonusIn(s.referral.referrerBonus)} onChange={(e) => upS({ referral: { ...s.referral, referrerBonus: bonusOut(e.target.value) } })} /></Field>
                      <Field label={`Amigo ganha (${unit})`}><input className="input" inputMode="decimal" value={bonusIn(s.referral.refereeBonus)} onChange={(e) => upS({ referral: { ...s.referral, refereeBonus: bonusOut(e.target.value) } })} /></Field>
                    </div>
                  )}
                </section>
              )}
              <Field label="Limite de cartões emitidos" hint="0 = sem limite"><input className="input" type="number" min={0} value={t.issue_limit} onChange={(e) => up({ issue_limit: e.target.value })} /></Field>
            </div>
          )}

          {tab === "design" && (
            <div className="stack">
              <div className="grid2">
                {[["background", "Fundo"], ["text", "Texto"], ["accent", "Destaque"]].map(([k, l]) => (
                  <Field key={k} label={l} hint={t.design[k] ? undefined : "Usando a cor da empresa"}><div className="row">
                    <input type="color" value={t.design[k] || (preview?.design as any)?.[k] || "#000000"} onChange={(e) => upD({ [k]: e.target.value })} aria-label={l} />
                    <input className="input" style={{ flex: 1 }} placeholder="cor da empresa" value={t.design[k] ?? ""} onChange={(e) => upD({ [k]: e.target.value })} />
                    {t.design[k] && <button type="button" className="btn ghost" onClick={() => upD({ [k]: "" })}>Usar da empresa</button>}
                  </div></Field>
                ))}
              </div>
              {[["logoUrl", "Logo", "PNG com fundo transparente, ~480×150"], ["iconUrl", "Ícone", "Quadrado, 512×512 — aparece nas notificações e na tela inicial"], ["bannerUrl", "Imagem central", "960×252"]].map(([k, l, h]) => (
                <Field key={k} label={l} hint={h}>
                  <div className="row">
                    {t.design[k] && <img src={t.design[k]} alt="" style={{ height: 40, background: "#eee", borderRadius: 4 }} />}
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], k)} />
                    {t.design[k] && <button className="btn ghost" onClick={() => upD({ [k]: "" })}>Remover</button>}
                  </div>
                </Field>
              ))}
              <h3>Nomes dos campos no cartão</h3>
              <div className="grid2">
                {[["primary", "Campo principal"], ["holder", "Cliente"], ["expires", "Validade"], ["reward", "Prêmio"], ["percent", "Porcentagem"]].map(([k, l]) => (
                  <Field key={k} label={l}><input className="input" placeholder="padrão" value={t.design.fieldLabels?.[k] ?? ""} onChange={(e) => upD({ fieldLabels: { ...(t.design.fieldLabels ?? {}), [k]: e.target.value } })} /></Field>
                ))}
              </div>
              <label className="check"><input type="checkbox" checked={t.design.showLogoOnForm !== false} onChange={(e) => upD({ showLogoOnForm: e.target.checked })} />Mostrar o cartão na página de cadastro</label>
              <label className="check"><input type="checkbox" checked={!!t.design.showBgOnForm} onChange={(e) => upD({ showBgOnForm: e.target.checked })} />Usar a cor de fundo na página de cadastro</label>
            </div>
          )}

          {tab === "info" && (
            <div className="stack">
              <Field label="Descrição (aparece no cadastro)"><textarea className="input" value={t.info.description} onChange={(e) => upI({ description: e.target.value })} /></Field>
              <Field label="Nome da empresa no cartão"><input className="input" value={t.info.companyName} onChange={(e) => upI({ companyName: e.target.value })} /></Field>
              <ListEditor title="Links no cartão" items={t.info.links ?? []} empty={{ type: "url", value: "", text: "" }} onChange={(links) => upI({ links })}
                render={(l, set) => (<>
                  <Field label="Tipo"><select className="input" value={l.type} onChange={(e) => set({ type: e.target.value })}><option value="url">Site</option><option value="phone">Telefone</option><option value="email">E-mail</option><option value="address">Endereço</option></select></Field>
                  <Field label="Endereço"><input className="input" value={l.value} onChange={(e) => set({ value: e.target.value })} /></Field>
                  <Field label="Texto"><input className="input" value={l.text} onChange={(e) => set({ text: e.target.value })} /></Field>
                </>)} />
              <ListEditor title="Onde pedir avaliação (notas 4 e 5)" items={t.info.feedbackLinks ?? []} empty={{ platform: "Google", url: "" }} onChange={(feedbackLinks) => upI({ feedbackLinks })}
                render={(l, set) => (<>
                  <Field label="Plataforma"><select className="input" value={l.platform} onChange={(e) => set({ platform: e.target.value })}><option>Google</option><option>TripAdvisor</option><option>iFood</option><option>Instagram</option></select></Field>
                  <Field label="Link"><input className="input" value={l.url} onChange={(e) => set({ url: e.target.value })} /></Field>
                </>)} />
              <Field label="Regras do programa"><textarea className="input" style={{ minHeight: 120 }} value={t.info.terms} onChange={(e) => upI({ terms: e.target.value })} /></Field>
              <Field label="Link dos termos completos"><input className="input" value={t.info.termsUrl} onChange={(e) => upI({ termsUrl: e.target.value })} /></Field>
              <div className="grid2">
                <Field label="Emissor"><input className="input" value={t.info.issuer?.name ?? ""} onChange={(e) => upI({ issuer: { ...t.info.issuer, name: e.target.value } })} /></Field>
                <Field label="E-mail de contato"><input className="input" value={t.info.issuer?.email ?? ""} onChange={(e) => upI({ issuer: { ...t.info.issuer, email: e.target.value } })} /></Field>
                <Field label="Telefone de contato"><input className="input" value={t.info.issuer?.phone ?? ""} onChange={(e) => upI({ issuer: { ...t.info.issuer, phone: e.target.value } })} /></Field>
              </div>
            </div>
          )}

          {tab === "form" && (
            <div className="stack">
              <p className="mute small">Celular, CPF ou e-mail precisa existir. Marque “único” só para CPF e celular.</p>
              {t.form_fields.map((f: any, i: number) => (
                <div key={f.key} className="listedit"><div className="item">
                  <Field label="Rótulo"><input className="input" value={f.label} onChange={(e) => { const ff = [...t.form_fields]; ff[i] = { ...f, label: e.target.value }; up({ form_fields: ff }); }} /></Field>
                  <label className="check"><input type="checkbox" checked={f.required} onChange={(e) => { const ff = [...t.form_fields]; ff[i] = { ...f, required: e.target.checked }; up({ form_fields: ff }); }} />Obrigatório</label>
                  {f.builtin ? <span className="small mute">{f.unique ? "Único" : "Padrão"}</span> : <span />}
                  <button className="btn ghost" disabled={f.key === "full_name"} onClick={() => up({ form_fields: t.form_fields.filter((_: any, j: number) => j !== i) })}>Remover</button>
                </div></div>
              ))}
              <div className="row">
                {["full_name", "phone", "cpf", "email", "birth_date"].filter((k) => !t.form_fields.some((f: any) => f.key === k)).map((k) => (
                  <button key={k} className="btn" onClick={() => up({ form_fields: [...t.form_fields, { key: k, label: { full_name: "Nome completo", phone: "Celular", cpf: "CPF", email: "E-mail", birth_date: "Data de nascimento" }[k], type: k === "full_name" ? "text" : k === "birth_date" ? "date" : k, required: false, unique: k === "cpf" || k === "phone", builtin: true }] })}>
                    Voltar campo: {k}
                  </button>
                ))}
                <button className="btn" onClick={() => up({ form_fields: [...t.form_fields, { key: `campo_${Date.now().toString(36)}`, label: "Novo campo", type: "text", required: false, unique: false, builtin: false }] })}>Campo personalizado</button>
              </div>
              <Field label="Texto de aceite da política (LGPD)"><textarea className="input" value={t.info.privacyText} onChange={(e) => upI({ privacyText: e.target.value })} /></Field>
              <Field label="Texto de aceite de ofertas"><input className="input" value={t.info.marketingConsentText} onChange={(e) => upI({ marketingConsentText: e.target.value })} /></Field>
            </div>
          )}

          {tab === "share" && <Share template={t} origin={origin} companySlug={company.slug} />}
        </div>

        <aside className="preview">
          <p className="small mute" style={{ marginBottom: 8, textAlign: "center" }}>Prévia com dados de exemplo</p>
          {preview && <Pass view={preview} />}
        </aside>
      </div>
    </>
  );
}

function ListEditor<T extends Record<string, any>>({ title, items, empty, onChange, render }: {
  title: string; items: T[]; empty: T; onChange: (v: T[]) => void; render: (item: T, set: (p: Partial<T>) => void) => React.ReactNode;
}) {
  return (
    <section className="stack">
      <h3>{title}</h3>
      <div className="listedit">
        {items.map((it, i) => (
          <div key={i} className="item">
            {render(it, (p) => { const c = [...items]; c[i] = { ...it, ...p }; onChange(c); })}
            <button className="btn ghost" onClick={() => onChange(items.filter((_, j) => j !== i))}>Remover</button>
          </div>
        ))}
      </div>
      <div><button className="btn" onClick={() => onChange([...items, { ...empty }])}>Adicionar</button></div>
    </section>
  );
}

function Share({ template, origin, companySlug }: { template: any; origin: string; companySlug: string }) {
  const { data, reload } = useData<{ rows: { id: string; tag: string }[] }>(`/api/admin/crud/utm_links?template_id=${template.id}`);
  const [tag, setTag] = useState("");
  const [stats, setStats] = useState<Record<string, number>>({});
  const n = useNotice();
  const link = (t?: string) => `${origin}/c/${companySlug}/${template.slug}${t ? `?utm_source=${t}` : ""}`;

  useEffect(() => { api<any>(`/api/admin/stats?days=365`).then((s) => setStats(s.by_source ?? {})).catch(() => {}); }, []);

  async function add() {
    try { await api("/api/admin/crud/utm_links", { template_id: template.id, tag }); setTag(""); reload(); } catch (e) { n.err(e); }
  }
  return (
    <div className="stack">
      <Notice msg={n.msg} />
      {template.status !== "active" && <div className="alert info">Ative o cartão para o link funcionar.</div>}
      <section className="panel stack">
        <h3>Balcão</h3>
        <p className="small mute">Imprima o cartaz com QR e deixe ao lado do caixa.</p>
        <div className="row"><QrBox url={link("balcao")} /><div className="stack"><code className="small">{link("balcao")}</code>
          <a className="btn primary" href={`/admin/cards/${template.id}/print`} target="_blank" rel="noreferrer">Abrir cartaz para imprimir (PDF)</a></div></div>
      </section>
      <section className="panel stack">
        <h3>Links por canal</h3>
        <p className="small mute">Cada canal tem link e QR próprios, e os cadastros aparecem separados na visão geral.</p>
        <table className="table"><thead><tr><th>Canal</th><th>Link</th><th>Cadastros</th><th /></tr></thead>
          <tbody>{data?.rows.map((u) => (
            <tr key={u.id}><td>{u.tag}</td><td className="small"><code>{link(u.tag)}</code></td><td className="num">{stats[u.tag] ?? 0}</td>
              <td className="row"><button className="btn ghost" onClick={() => navigator.clipboard.writeText(link(u.tag))}>Copiar</button>
                <button className="btn ghost" onClick={async () => { await api(`/api/admin/crud/utm_links/${u.id}`, undefined, "DELETE"); reload(); }}>Remover</button></td></tr>
          ))}</tbody></table>
        <div className="row"><input className="input" style={{ maxWidth: 240 }} placeholder="instagram, ifood, panfleto…" value={tag} onChange={(e) => setTag(e.target.value)} />
          <button className="btn" onClick={add} disabled={!tag}>Criar link</button></div>
      </section>
    </div>
  );
}

function QrBox({ url }: { url: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 280 }).then(setSrc); }, [url]);
  return src ? <a href={src} download="qr-cadastro.png"><img src={src} alt="QR do cadastro" width={140} height={140} /></a> : null;
}
