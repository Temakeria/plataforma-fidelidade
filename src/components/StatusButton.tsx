"use client";
// Botão com o efeito "spinner and check": carregando → ✓ → segue o fluxo.
export type Phase = "idle" | "loading" | "success";
export type Tone = "earn" | "spend";

/** Operações que dão saldo/selo/visita (verde) e que consomem (vermelho). */
const SPEND_OPS = new Set(["redeem", "reward_redeem", "gift_spend", "visit_use", "coupon_redeem", "membership_use"]);
export const toneOf = (op: string): Tone => (SPEND_OPS.has(op) ? "spend" : "earn");

export default function StatusButton({ tone, phase = "idle", disabled, className = "", children, ...rest }: {
  tone: Tone; phase?: Phase; disabled?: boolean; className?: string; children: React.ReactNode;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className" | "disabled">) {
  return (
    <button {...rest} className={`btn ${tone} sbtn ${className}`} data-phase={phase}
      disabled={disabled || phase !== "idle"} aria-busy={phase === "loading"}>
      <span className="sbtn-label">{children}</span>
      {phase !== "idle" && (
        <span className="sbtn-icon" aria-hidden="true">
          {phase === "loading" ? <span className="sbtn-spin" /> : (
            <svg viewBox="0 0 24 24" className="sbtn-check"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          )}
        </span>
      )}
      <span className="sr-only" aria-live="polite">{phase === "loading" ? "Lançando" : phase === "success" ? "Lançado" : ""}</span>
    </button>
  );
}
