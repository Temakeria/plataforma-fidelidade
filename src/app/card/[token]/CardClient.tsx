"use client";
import { useEffect, useRef, useState } from "react";
import Pass from "@/components/Pass";
import type { PassView } from "@/lib/view";
import { api, brl, fmtDate, TX_LABELS } from "@/lib/client";

interface Tx { kind: string; balance_delta: number; stamps_delta: number; visits_delta: number; purchase_amount: number | null; created_at: string; meta: any }

function txValue(t: Tx, type: string) {
  if (t.stamps_delta) return `${t.stamps_delta > 0 ? "+" : ""}${t.stamps_delta} selo${Math.abs(t.stamps_delta) > 1 ? "s" : ""}`;
  if (t.visits_delta) return `${t.visits_delta > 0 ? "+" : ""}${t.visits_delta}`;
  if (t.balance_delta) {
    const v = type === "rewards" ? `${Math.abs(t.balance_delta)} pts` : brl(Math.abs(t.balance_delta));
    return `${t.balance_delta > 0 ? "+" : "−"}${v}`;
  }
  if (t.kind === "reward_redeem") return t.meta?.reward || t.meta?.item || "";
  if (t.purchase_amount) return brl(t.purchase_amount);
  return "";
}

function urlB64ToUint8(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export default function CardClient(p: {
  token: string; companyName: string; view: PassView; type: string; isNew: boolean; history: Tx[];
  links: { type: string; value: string; text: string }[]; feedbackLinks: { platform: string; url: string }[];
  terms: string; issuer: { name: string; email: string; phone: string } | null;
  referral: { url: string; referrerBonus: number; refereeBonus: number } | null;
  stores: { id: string; name: string }[]; vapidKey: string;
}) {
  const [view, setView] = useState(p.view);
  const [history, setHistory] = useState(p.history);
  const [newStamps, setNewStamps] = useState(0);
  const [pushState, setPushState] = useState<"unknown" | "on" | "off" | "unsupported" | "denied">("unknown");
  const [installEvt, setInstallEvt] = useState<any>(null);
  const [isIos, setIsIos] = useState(false);
  const [standalone, setStandalone] = useState(true);
  const lastStamps = useRef(p.view.stamps?.filled ?? 0);

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    setIsIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    setStandalone(window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true);
    const h = (e: Event) => { e.preventDefault(); setInstallEvt(e); };
    window.addEventListener("beforeinstallprompt", h);
    if (!("PushManager" in window) || !("Notification" in window)) setPushState("unsupported");
    else if (Notification.permission === "denied") setPushState("denied");
    else navigator.serviceWorker?.ready.then((r) => r.pushManager.getSubscription()).then((s) => setPushState(s ? "on" : "off")).catch(() => setPushState("off"));
    return () => window.removeEventListener("beforeinstallprompt", h);
  }, []);

  // atualiza enquanto o cliente está no caixa
  useEffect(() => {
    const tick = async () => {
      if (document.hidden) return;
      try {
        const r = await api<{ view: PassView; history: Tx[] }>(`/api/card/${p.token}`);
        const filled = r.view.stamps?.filled ?? 0;
        if (filled > lastStamps.current) setNewStamps(filled - lastStamps.current);
        lastStamps.current = filled;
        setView(r.view); setHistory(r.history);
      } catch { /* offline */ }
    };
    const id = setInterval(tick, 12000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [p.token]);

  async function enablePush() {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setPushState("denied"); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(p.vapidKey) });
      await api(`/api/card/${p.token}/push`, sub.toJSON());
      setPushState("on");
    } catch { setPushState("off"); }
  }

  return (
    <>
      {p.isNew && <div className="alert success">Pronto! Seu cartão foi criado. Salve na tela inicial para ter sempre à mão.</div>}
      <Pass view={view} newStamps={newStamps} />

      {!standalone && (
        <div className="sheet stack">
          <h2>Salve o cartão no celular</h2>
          {installEvt ? (
            <button className="btn primary" onClick={async () => { installEvt.prompt(); setInstallEvt(null); }}>Adicionar à tela inicial</button>
          ) : isIos ? (
            <p className="mute">No Safari, toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.</p>
          ) : (
            <p className="mute">No menu do navegador, toque em <b>Adicionar à tela inicial</b>.</p>
          )}
        </div>
      )}

      {pushState === "off" && p.vapidKey && (
        <div className="sheet row">
          <div style={{ flex: 1, minWidth: 180 }}><h3>Avisos do cartão</h3><p className="small mute">Saiba quando ganhar pontos, prêmios e ofertas.</p></div>
          <button className="btn primary" onClick={enablePush}>Ativar avisos</button>
        </div>
      )}
      {pushState === "unsupported" && isIos && !standalone && (
        <p className="small mute" style={{ textAlign: "center" }}>No iPhone, os avisos funcionam depois de adicionar o cartão à tela de início.</p>
      )}

      {view.catalog && (
        <div className="sheet stack">
          <h2>Prêmios</h2>
          <ul className="hist">
            {view.catalog.map((c) => (
              <li key={c.name}><span>{c.name}</span><span className={c.can ? "tag ok" : "mute"}>{c.cost} pts</span></li>
            ))}
          </ul>
        </div>
      )}

      {p.referral && (
        <div className="sheet stack">
          <h2>Indique um amigo</h2>
          <p className="mute small">Quando seu amigo entrar{p.referral.refereeBonus ? " (e ele também ganha)" : ""}, você recebe bônus no cartão.</p>
          <div className="row">
            <input className="input" readOnly value={p.referral.url} onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 160 }} />
            <button className="btn" onClick={() => navigator.share ? navigator.share({ title: p.companyName, text: `Entra no programa de fidelidade da ${p.companyName}:`, url: p.referral!.url }).catch(() => {}) : navigator.clipboard.writeText(p.referral!.url)}>Compartilhar</button>
          </div>
        </div>
      )}

      <Feedback token={p.token} stores={p.stores} links={p.feedbackLinks} />

      <div className="sheet stack">
        <h2>Histórico</h2>
        {history.length === 0 ? <p className="mute">Suas visitas aparecem aqui.</p> : (
          <ul className="hist">
            {history.map((t, i) => (
              <li key={i}>
                <span>{TX_LABELS[t.kind] ?? t.kind}<br /><span className="small mute">{fmtDate(t.created_at)}</span></span>
                <b className="num">{txValue(t, p.type)}</b>
              </li>
            ))}
          </ul>
        )}
      </div>

      {(p.links.length > 0 || p.terms || p.issuer) && (
        <div className="sheet stack small">
          {p.links.map((l, i) => (
            <a key={i} href={l.type === "phone" ? `tel:${l.value}` : l.type === "email" ? `mailto:${l.value}` : l.type === "address" ? `https://maps.google.com/?q=${encodeURIComponent(l.value)}` : l.value} target="_blank" rel="noreferrer">{l.text || l.value}</a>
          ))}
          {p.terms && <details><summary>Regras do programa</summary><p style={{ whiteSpace: "pre-wrap", marginTop: 8 }}>{p.terms}</p></details>}
          {p.issuer && <p className="mute">{p.issuer.name}{p.issuer.email ? ` · ${p.issuer.email}` : ""}{p.issuer.phone ? ` · ${p.issuer.phone}` : ""}</p>}
        </div>
      )}
    </>
  );
}

function Feedback({ token, stores, links }: { token: string; stores: { id: string; name: string }[]; links: { platform: string; url: string }[] }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [store, setStore] = useState("");
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");

  async function send() {
    setErr("");
    try { await api(`/api/card/${token}/feedback`, { rating, comment, storeId: store || null }); setDone(true); }
    catch (e) { setErr((e as Error).message); }
  }

  if (done) return (
    <div className="sheet stack">
      <h2>Obrigado pela avaliação</h2>
      {rating >= 4 && links.length > 0 ? (
        <>
          <p className="mute">Que bom que gostou! Pode contar isso para mais gente?</p>
          <div className="row">{links.map((l) => <a key={l.url} className="btn" href={l.url} target="_blank" rel="noreferrer">Avaliar no {l.platform}</a>)}</div>
        </>
      ) : <p className="mute">Sua opinião foi enviada para a gerência.</p>}
    </div>
  );

  return (
    <div className="sheet stack">
      <h2>Como foi sua última visita?</h2>
      <div className="stars" role="radiogroup" aria-label="Nota">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} estrela${n > 1 ? "s" : ""}`} className={n <= rating ? "on" : ""} onClick={() => setRating(n)}>★</button>
        ))}
      </div>
      {rating > 0 && (
        <>
          {stores.length > 1 && (
            <select className="input" value={store} onChange={(e) => setStore(e.target.value)} aria-label="Loja">
              <option value="">Qual loja?</option>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          <textarea className="input" placeholder={rating <= 3 ? "O que podemos melhorar?" : "Quer deixar um comentário? (opcional)"} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} />
          {err && <div className="alert error">{err}</div>}
          <button className="btn primary" onClick={send}>Enviar avaliação</button>
        </>
      )}
    </div>
  );
}
