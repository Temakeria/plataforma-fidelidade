"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import LoginForm from "@/components/LoginForm";
import Pass from "@/components/Pass";
import { api, brl, toCents, fmtDateTime, TX_LABELS } from "@/lib/client";
import { browserClient } from "@/lib/supabase-browser";
import type { PassView } from "@/lib/view";
import { brandVars, type Brand } from "@/lib/brand";
import StatusButton, { toneOf, type Phase } from "@/components/StatusButton";

interface Me { manager: { name: string; role: string; storeId: string | null; kiosk: boolean; canAdjust: boolean }; company: { name: string; brand: Brand }; stores: { id: string; name: string }[] }
interface SCard {
  id: string; code: string; type: string; templateName: string; status: string;
  customer: { name: string; phone: string; birthday: string | null };
  view: PassView; actions: { op: string; label: string }[]; recent: any[];
  requireAmount: boolean; balance: number; maxRedeemPercent: number;
  catalog: { id: string; name: string; cost: number }[] | null;
  plans: { id: string; name: string; price: number }[] | null;
  packages: { id: string; name: string; visits: number; price: number }[] | null;
  presetValues: number[] | null;
  promotion: { id: string; name: string; description: string | null } | null;
}
type Screen = { s: "home" } | { s: "camera" } | { s: "list"; cards: SCard[] } | { s: "card"; card: SCard }
  | { s: "amount"; card: SCard; op: string } | { s: "pick"; card: SCard; op: string }
  | { s: "done"; card: SCard; message: string; discount: number };

const STORE_KEY = "scanner-store";
const SUCCESS_MS = 900; // tempo do ✓ antes de mostrar o resultado
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function beep() {
  try {
    const ctx = new AudioContext(); const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = 1200; g.gain.value = 0.08; o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.09);
  } catch { /* sem áudio */ }
  navigator.vibrate?.(60);
}

export default function Scanner() {
  const [me, setMe] = useState<Me | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [store, setStore] = useState("");
  const [screen, setScreen] = useState<Screen>({ s: "home" });
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ key: string; phase: Phase } | null>(null);
  const phaseOf = (key: string): Phase => (pending?.key === key ? pending.phase : "idle");

  useEffect(() => {
    api<Me>("/api/scanner/me").then((m) => {
      setMe(m);
      const saved = localStorage.getItem(STORE_KEY);
      setStore(m.manager.storeId ?? (m.stores.some((s) => s.id === saved) ? saved! : m.stores.length === 1 ? m.stores[0].id : ""));
    }).catch(() => setNeedLogin(true));
  }, []);

  const lookup = useCallback(async (value: string) => {
    setErr(""); setBusy(true);
    try {
      const r = await api<{ cards: SCard[] }>("/api/scanner/lookup", { q: value });
      if (!r.cards.length) setErr("Nenhum cartão encontrado.");
      else if (r.cards.length === 1) setScreen({ s: "card", card: r.cards[0] });
      else setScreen({ s: "list", cards: r.cards });
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }, []);

  async function run(card: SCard, body: Record<string, unknown>, key = "") {
    setErr(""); setBusy(true);
    if (key) setPending({ key, phase: "loading" });
    try {
      const r = await api<{ message: string; discountToApply: number; card: SCard }>("/api/scanner/op", { cardId: card.id, storeId: store, ...body });
      if (key) { setPending({ key, phase: "success" }); beep(); await sleep(SUCCESS_MS); }
      setScreen({ s: "done", card: r.card ?? card, message: r.message, discount: r.discountToApply ?? 0 });
    } catch (e) { setErr((e as Error).message); }
    setPending(null); setBusy(false);
  }

  function chooseAction(card: SCard, op: string) {
    setErr("");
    if (["purchase", "redeem", "gift_spend", "gift_load"].includes(op)) return setScreen({ s: "amount", card, op });
    if ((op === "reward_redeem" && card.catalog) || op === "membership_renew" || op === "visit_load") return setScreen({ s: "pick", card, op });
    run(card, { op: { op } }, `act:${op}`);
  }

  if (needLogin) return (
    <main className="scanner" style={{ display: "grid", placeItems: "center", padding: 20 }}>
      <div className="panel" style={{ background: "var(--light)", color: "var(--dark)", width: "100%", maxWidth: 400 }}><LoginForm next="/scanner" dark /></div>
    </main>
  );
  if (!me) return <main className="scanner" aria-busy="true" />;
  const theme = { className: "scanner branded", style: brandVars(me.company.brand) as React.CSSProperties };
  if (me.manager.kiosk) return <Kiosk theme={theme} />;

  const storeName = me.stores.find((s) => s.id === store)?.name;

  return (
    <main {...theme}>
      <header className="scanner-head">
        {me.company.brand?.logoUrl ? <img src={me.company.brand.logoUrl} alt={me.company.name} style={{ height: 26, display: "block" }} /> : <b>{me.company.name}</b>}
        {me.manager.storeId ? <span>{storeName}</span> : (
          <select className="input" style={{ width: "auto", minHeight: 34, padding: "4px 8px" }} value={store} aria-label="Loja"
            onChange={(e) => { setStore(e.target.value); localStorage.setItem(STORE_KEY, e.target.value); }}>
            <option value="">Escolha a loja</option>
            {me.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <span className="spacer" />
        <button className="btn ghost small" onClick={async () => { await browserClient().auth.signOut(); location.reload(); }}>Sair</button>
      </header>

      <div className="scanner-body">
        {err && <div className="alert error" role="alert">{err}</div>}

        {screen.s === "home" && (
          <>
            {!store && <div className="alert info" style={{ color: "var(--dark)" }}>Escolha a loja no topo antes de lançar.</div>}
            <button className="btn primary big" style={{ padding: "28px 0", fontSize: 20 }} onClick={() => setScreen({ s: "camera" })}>Escanear cartão</button>
            <form className="row" onSubmit={(e) => { e.preventDefault(); lookup(q); }}>
              <input className="input" style={{ flex: 1 }} placeholder="CPF, celular, nome ou código" value={q} onChange={(e) => setQ(e.target.value)} />
              <button className="btn" disabled={busy}>Buscar</button>
            </form>
            <p className="small mute">Olá, {me.manager.name.split(" ")[0]}. Para instalar, use “Adicionar à tela inicial” no navegador.</p>
          </>
        )}

        {screen.s === "camera" && <Camera onCode={(c) => { beep(); lookup(c); }} onCancel={() => setScreen({ s: "home" })} />}

        {screen.s === "list" && (
          <div className="stack">
            <h2>Escolha o cartão</h2>
            {screen.cards.map((c) => (
              <button key={c.id} className="panel row" style={{ textAlign: "left", cursor: "pointer", color: "inherit" }} onClick={() => setScreen({ s: "card", card: c })}>
                <div style={{ flex: 1 }}><b>{c.customer.name}</b><div className="small mute">{c.templateName} · {c.view.primary.value}</div></div>
              </button>
            ))}
            <button className="btn" onClick={() => setScreen({ s: "home" })}>Voltar</button>
          </div>
        )}

        {screen.s === "card" && (
          <CardScreen card={screen.card} busy={busy} canAdjust={me.manager.canAdjust} phaseOf={phaseOf}
            onAction={(op) => chooseAction(screen.card, op)}
            onPromo={() => run(screen.card, { action: "promotion", promotionId: screen.card.promotion!.id }, "promo")}
            onResend={() => run(screen.card, { action: "resend_link" })}
            onAdjust={(amount, note) => run(screen.card, { action: "adjust", amount, note }, "adjust")}
            onBack={() => setScreen({ s: "home" })} />
        )}

        {screen.s === "amount" && (
          <AmountScreen card={screen.card} op={screen.op} busy={busy} phase={phaseOf("amount")}
            onBack={() => setScreen({ s: "card", card: screen.card })}
            onConfirm={(amount, redeem) => {
              const op = screen.op;
              if (op === "purchase") run(screen.card, { op: { op, amount, ...(redeem ? { redeem } : {}) } }, "amount");
              else run(screen.card, { op: { op, amount } }, "amount");
            }} />
        )}

        {screen.s === "pick" && (
          <div className="stack">
            <h2>{screen.op === "reward_redeem" ? "Qual prêmio?" : screen.op === "membership_renew" ? "Qual plano?" : "Qual pacote?"}</h2>
            {(screen.op === "reward_redeem" ? screen.card.catalog ?? [] : screen.op === "membership_renew" ? screen.card.plans ?? [] : screen.card.packages ?? []).map((i: any) => {
              const disabled = screen.op === "reward_redeem" && screen.card.balance < i.cost;
              return (
                <StatusButton key={i.id} tone={toneOf(screen.op)} className="big" disabled={disabled || busy} phase={phaseOf(`pick:${i.id}`)}
                  onClick={() => run(screen.card, { op: screen.op === "reward_redeem" ? { op: "reward_redeem", itemId: i.id } : screen.op === "membership_renew" ? { op: "membership_renew", planId: i.id } : { op: "visit_load", packageId: i.id } }, `pick:${i.id}`)}>
                  <span style={{ display: "flex", justifyContent: "space-between", width: "100%" }}><span>{i.name}</span><span className="num">{screen.op === "reward_redeem" ? `${i.cost} pts` : brl(i.price)}</span></span>
                </StatusButton>
              );
            })}
            <button className="btn" onClick={() => setScreen({ s: "card", card: screen.card })}>Voltar</button>
          </div>
        )}

        {screen.s === "done" && (
          <div className="stack">
            <div className="result ok" role="status">
              <span className="big">Lançado</span>
              <span>{screen.message}</span>
            </div>
            {screen.discount > 0 && <div className="discount-callout">Abater {brl(screen.discount)} na conta</div>}
            <Pass view={screen.card.view} showQr={false} />
            <button className="btn primary big" onClick={() => setScreen({ s: "camera" })}>Próximo cliente</button>
            <button className="btn" onClick={() => setScreen({ s: "card", card: screen.card })}>Outra operação neste cartão</button>
          </div>
        )}
      </div>
    </main>
  );
}

function Camera({ onCode, onCancel }: { onCode: (c: string) => void; onCancel: () => void }) {
  const ref = useRef<any>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let stopped = false;
    import("html5-qrcode").then(({ Html5Qrcode }) => {
      if (stopped) return;
      const q = new Html5Qrcode("reader");
      ref.current = q;
      q.start({ facingMode: "environment" }, { fps: 12, qrbox: { width: 240, height: 240 } }, (text) => {
        if (stopped) return;
        stopped = true;
        q.stop().catch(() => {}).finally(() => onCode(text));
      }, () => {}).catch(() => setErr("Não consegui abrir a câmera. Libere o acesso nas configurações do navegador."));
    });
    return () => { stopped = true; if (ref.current?.isScanning) ref.current.stop().catch(() => {}); };
  }, [onCode]);
  return (
    <div className="stack">
      <div id="reader" />
      {err && <div className="alert error">{err}</div>}
      <button className="btn" onClick={onCancel}>Cancelar</button>
    </div>
  );
}

function CardScreen({ card, busy, canAdjust, phaseOf, onAction, onPromo, onResend, onAdjust, onBack }: {
  card: SCard; busy: boolean; canAdjust: boolean; phaseOf: (key: string) => Phase; onAction: (op: string) => void; onPromo: () => void; onResend: () => void;
  onAdjust: (amount: number, note: string) => void; onBack: () => void;
}) {
  const [adjust, setAdjust] = useState(false);
  const [adjVal, setAdjVal] = useState("");
  const [adjNote, setAdjNote] = useState("");
  const money = card.type === "cashback" || card.type === "gift";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", month: "2-digit", day: "2-digit" }).format(new Date());
  return (
    <div className="stack">
      <div className="row">
        <div style={{ flex: 1 }}>
          <h2>{card.customer.name}</h2>
          <p className="small mute">{card.templateName} · {card.customer.phone}</p>
        </div>
        {card.customer.birthday === today && <span className="tag red">Aniversário hoje</span>}
      </div>
      <Pass view={card.view} showQr={false} />
      {card.status === "active" ? (
        <div className="grid2">
          {card.actions.map((a) => (
            <StatusButton key={a.op} tone={toneOf(a.op)} className="big" disabled={busy} phase={phaseOf(`act:${a.op}`)} onClick={() => onAction(a.op)}>{a.label}</StatusButton>
          ))}
        </div>
      ) : <div className="alert error">Cartão {card.status === "used" ? "já utilizado" : card.status === "expired" ? "vencido" : "bloqueado"}.</div>}
      {card.promotion && card.status === "active" && (
        <div className="panel row">
          <div style={{ flex: 1 }}><b>{card.promotion.name}</b><div className="small mute">{card.promotion.description}</div></div>
          <StatusButton tone="spend" disabled={busy} phase={phaseOf("promo")} onClick={onPromo}>Usar promoção</StatusButton>
        </div>
      )}
      {card.recent.length > 0 && (
        <div className="panel">
          <h3 style={{ marginBottom: 6 }}>Últimos lançamentos</h3>
          <ul className="hist">
            {card.recent.map((t, i) => (
              <li key={i} style={{ borderColor: "#3d3d3d" }}>
                <span>{TX_LABELS[t.kind] ?? t.kind} <span className="small mute">· {t.source === "saipos" ? "Saipos" : fmtDateTime(t.created_at)}</span></span>
                <span className="num">{t.purchase_amount ? brl(t.purchase_amount) : t.stamps_delta || t.visits_delta || (t.balance_delta ? (money ? brl(t.balance_delta) : t.balance_delta) : "")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="row">
        <button className="btn" onClick={onBack}>Voltar</button>
        <button className="btn ghost" disabled={busy} onClick={onResend}>Reenviar link</button>
        {canAdjust && ["stamps", "cashback", "rewards", "gift", "multipass"].includes(card.type) && <button className="btn ghost" onClick={() => setAdjust(!adjust)}>Bônus manual</button>}
      </div>
      {adjust && (
        <form className="panel stack" onSubmit={(e) => { e.preventDefault(); const v = money ? toCents(adjVal) : parseInt(adjVal); if (v > 0) onAdjust(v, adjNote); }}>
          <label className="field"><span>{money ? "Valor (R$)" : card.type === "stamps" ? "Selos" : card.type === "multipass" ? "Visitas" : "Pontos"}</span>
            <input className="input" inputMode="decimal" value={adjVal} onChange={(e) => setAdjVal(e.target.value)} required /></label>
          <label className="field"><span>Motivo</span><input className="input" value={adjNote} onChange={(e) => setAdjNote(e.target.value)} required placeholder="Ex.: compensação por atraso" /></label>
          <StatusButton tone="earn" disabled={busy} phase={phaseOf("adjust")}>Adicionar</StatusButton>
        </form>
      )}
    </div>
  );
}

function AmountScreen({ card, op, busy, phase, onBack, onConfirm }: { card: SCard; op: string; busy: boolean; phase: Phase; onBack: () => void; onConfirm: (amount: number, redeem: number) => void }) {
  const [digits, setDigits] = useState("");
  const [redeemOn, setRedeemOn] = useState(false);
  const cents = Number(digits || "0");
  const title = op === "purchase" ? "Valor da compra" : op === "redeem" || op === "gift_spend" ? "Valor a usar" : "Valor a carregar";
  const maxRedeem = Math.min(card.balance, Math.floor((cents * card.maxRedeemPercent) / 100));
  const press = (k: string) => setDigits((d) => (k === "⌫" ? d.slice(0, -1) : (d + k).replace(/^0+/, "").slice(0, 8)));
  const optional = op === "purchase" && !card.requireAmount;
  return (
    <div className="stack">
      <h2>{title}</h2>
      {(op === "redeem" || op === "gift_spend") && <p className="mute">Saldo disponível: {brl(card.balance)}</p>}
      <div className="amount" aria-live="polite">{brl(cents)}</div>
      {op === "gift_load" && card.presetValues && (
        <div className="row">{card.presetValues.map((v) => <button key={v} className="btn" onClick={() => setDigits(String(v))}>{brl(v)}</button>)}</div>
      )}
      <div className="keypad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "⌫"].map((k) => <button key={k} type="button" onClick={() => press(k)} aria-label={k === "⌫" ? "Apagar" : k}>{k}</button>)}
      </div>
      {op === "purchase" && card.type === "cashback" && card.balance > 0 && (
        <label className="check panel"><input type="checkbox" checked={redeemOn} onChange={(e) => setRedeemOn(e.target.checked)} />
          <span>Usar cashback nesta compra ({brl(maxRedeem)} disponível para abater)</span></label>
      )}
      <StatusButton tone={toneOf(op)} className="big" phase={phase} disabled={busy || (!optional && cents <= 0)} onClick={() => onConfirm(cents, redeemOn ? maxRedeem : 0)}>
        {cents === 0 && optional ? "Lançar sem valor" : op === "purchase" ? "Confirmar compra" : op === "gift_load" ? "Confirmar carga" : "Confirmar uso do saldo"}
      </StatusButton>
      <button className="btn" onClick={onBack}>Voltar</button>
    </div>
  );
}

function Kiosk({ theme }: { theme: { className: string; style: React.CSSProperties } }) {
  const [digits, setDigits] = useState("");
  const [res, setRes] = useState<{ name: string; message: string; view?: PassView }[] | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  useEffect(() => { if (res || err) { const t = setTimeout(() => { setRes(null); setErr(""); setDigits(""); }, 8000); return () => clearTimeout(t); } }, [res, err]);
  const press = (k: string) => setDigits((d) => (k === "⌫" ? d.slice(0, -1) : (d + k).slice(0, 11)));
  const masked = digits.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{5})(\d{1,4})$/, "$1-$2");
  async function go() {
    setBusy(true); setErr(""); setPhase("loading");
    try {
      const r = await api<{ results: any[] }>("/api/scanner/kiosk", { phone: digits });
      setPhase("success"); beep(); await sleep(SUCCESS_MS);
      setRes(r.results);
    } catch (e) { setErr((e as Error).message); }
    setPhase("idle"); setBusy(false);
  }
  return (
    <main {...theme}>
      <div className="scanner-body" style={{ paddingTop: 40 }}>
        {res ? (
          <div className="stack">
            {res.map((r) => (
              <div key={r.name} className="stack">
                <div className="result ok"><span className="big">{r.message}</span></div>
                {r.view && <Pass view={r.view} newStamps={1} showQr={false} />}
              </div>
            ))}
          </div>
        ) : (
          <>
            <h1 style={{ textAlign: "center" }}>Ganhe sua visita</h1>
            <p className="mute" style={{ textAlign: "center" }}>Digite seu celular cadastrado</p>
            <div className="amount">{masked || "(  )"}</div>
            {err && <div className="alert error">{err}</div>}
            <div className="keypad">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((k, i) => k ? <button key={i} onClick={() => press(k)} aria-label={k === "⌫" ? "Apagar" : k}>{k}</button> : <span key={i} />)}
            </div>
            <StatusButton tone="earn" className="big" phase={phase} disabled={busy || digits.length < 10} onClick={go}>Confirmar</StatusButton>
          </>
        )}
      </div>
    </main>
  );
}
