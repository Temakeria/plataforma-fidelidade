"use client";
// Utilitários para componentes de cliente.
export async function api<T = any>(url: string, body?: unknown, method?: string): Promise<T> {
  const res = await fetch(url, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data as T;
}

export const brl = (cents: number | null | undefined) =>
  ((cents ?? 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function toCents(v: string | number): number {
  if (typeof v === "number") return Math.round(v * 100);
  const s = v.trim().replace(/[^\d,.-]/g, "");
  const norm = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(norm);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}
export const centsToInput = (c: number) => (c / 100).toFixed(2).replace(".", ",");

export const fmtDateTime = (d: string | null) =>
  d ? new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—";
export const fmtDate = (d: string | null) =>
  d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—";

export const TX_LABELS: Record<string, string> = {
  issue_bonus: "Bônus de boas-vindas", purchase: "Compra", earn: "Ganhou", redeem: "Usou saldo", stamp: "Selo",
  reward_redeem: "Prêmio retirado", gift_load: "Recarga", gift_spend: "Usou saldo", coupon_redeem: "Cupom usado",
  discount_apply: "Desconto", membership_use: "Uso da assinatura", membership_renew: "Assinatura renovada",
  visit_use: "Visita usada", visit_load: "Pacote comprado", birthday: "Presente de aniversário", referral: "Indicação",
  adjust: "Ajuste", expire: "Pontos vencidos", promotion_use: "Promoção", tier_change: "Mudou de nível",
};
