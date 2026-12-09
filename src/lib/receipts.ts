// Cupom fiscal escaneado pelo cliente: liga o QR da NFC-e à venda da Saipos e credita.
import { db } from "./supabase";
import { getSetting } from "./notify";
import { runOperation, type FullCard } from "./cards";
import type { SaiposConfig } from "./saipos";

export const RECEIPT_DEFAULT_DAYS = 3;
/** Diferença máxima (centavos) para considerar que o caixa já lançou a mesma compra. */
const SAME_AMOUNT_TOLERANCE = 50;
/** Janela (h) em torno da venda para procurar o lançamento do caixa. */
const SAME_PURCHASE_HOURS = 12;

/** Extrai a chave de acesso (44 dígitos) do conteúdo do QR da NFC-e ou do texto digitado. */
export function parseAccessKey(raw: string): string | null {
  const s = String(raw ?? "").trim();
  const inText = s.match(/\d{44}/)?.[0];
  const digitsOnly = s.replace(/\D/g, "");
  const key = inText ?? (digitsOnly.length === 44 ? digitsOnly : null);
  if (!key || !validAccessKey(key)) return null;
  return key;
}

/** Dígito verificador (módulo 11) e modelo 65 (NFC-e). */
export function validAccessKey(key: string): boolean {
  if (!/^\d{44}$/.test(key)) return false;
  if (key.slice(20, 22) !== "65") return false;
  let sum = 0, w = 2;
  for (let i = 42; i >= 0; i--) { sum += Number(key[i]) * w; w = w === 9 ? 2 : w + 1; }
  const r = sum % 11;
  const dv = r < 2 ? 0 : 11 - r;
  return dv === Number(key[43]);
}

/** Ano/mês de emissão gravados na chave (AAMM, posições 3–6). */
export function keyMonth(key: string): { year: number; month: number } {
  return { year: 2000 + Number(key.slice(2, 4)), month: Number(key.slice(4, 6)) };
}

export interface ReceiptConfig { enabled: boolean; days: number; templateSlug: string | null }
export async function receiptConfig(companyId: string): Promise<ReceiptConfig> {
  const cfg = await getSetting<SaiposConfig>(companyId, "saipos");
  return {
    enabled: !!(cfg?.enabled && cfg?.receiptScan && cfg?.templateSlug),
    days: Math.max(1, Math.min(30, Number(cfg?.receiptDays) || RECEIPT_DEFAULT_DAYS)),
    templateSlug: cfg?.templateSlug ?? null,
  };
}

export const REJECT_MESSAGES: Record<string, string> = {
  canceled: "Esta venda foi cancelada na loja.",
  expired: "Este cupom passou do prazo para ganhar cashback.",
  already_scanner: "Esta compra já foi lançada no caixa.",
  already_credited: "Esta compra já foi creditada.",
  not_found: "Não encontramos esta compra nas lojas do programa.",
  not_allowed: "Este cartão não acumula por cupom fiscal.",
  error: "Não conseguimos creditar este cupom. Fale com a loja.",
};

interface SaleRow { access_key: string; external_ref: string; store_id: string | null; amount: number; shift_date: string | null; sale_at: string | null; canceled: boolean }

function spToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

/** Tenta creditar um cupom (claim) com a venda correspondente. Retorna o novo status. */
export async function resolveClaim(
  claim: { id: string; company_id: string; card_id: string },
  sale: SaleRow,
  days: number,
): Promise<{ status: "credited" | "rejected"; reason?: string; message?: string }> {
  const finish = async (status: "credited" | "rejected", reason?: string, message?: string) => {
    await db().from("receipt_claims").update({
      status, reason: reason ?? null, amount: Number(sale.amount), store_id: sale.store_id, resolved_at: new Date().toISOString(),
    }).eq("id", claim.id).eq("status", "pending");
    return { status, reason, message };
  };

  if (sale.canceled) return finish("rejected", "canceled");
  if (sale.shift_date) {
    const limit = new Date(`${spToday()}T12:00:00Z`);
    limit.setUTCDate(limit.getUTCDate() - days);
    if (new Date(`${sale.shift_date}T12:00:00Z`) < limit) return finish("rejected", "expired");
  }

  // O caixa já lançou esta compra pelo scanner? Mesmo cartão, mesma loja, mesmo valor, perto do horário.
  const ref = sale.sale_at ? new Date(sale.sale_at) : new Date(`${sale.shift_date ?? spToday()}T15:00:00Z`);
  let q = db().from("transactions").select("id, purchase_amount")
    .eq("card_id", claim.card_id).eq("kind", "purchase").in("source", ["scanner", "admin", "api"])
    .gte("created_at", new Date(ref.getTime() - SAME_PURCHASE_HOURS * 3600000).toISOString())
    .lte("created_at", new Date(ref.getTime() + SAME_PURCHASE_HOURS * 3600000).toISOString());
  if (sale.store_id) q = q.eq("store_id", sale.store_id);
  const { data: near } = await q;
  if ((near ?? []).some((t) => Math.abs(Number(t.purchase_amount ?? 0) - Number(sale.amount)) <= SAME_AMOUNT_TOLERANCE))
    return finish("rejected", "already_scanner");

  try {
    const r = await runOperation(claim.card_id, { op: "purchase", amount: Number(sale.amount) }, {
      companyId: claim.company_id, source: "customer", storeId: sale.store_id,
      externalRef: sale.external_ref, note: "Cupom fiscal escaneado pelo cliente",
    });
    return finish("credited", undefined, r.message);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "duplicate") return finish("rejected", "already_credited");
    console.error("receipt", claim.id, e);
    return finish("rejected", "error");
  }
}

/** Cliente escaneou/digitou um cupom. */
export async function claimReceipt(card: FullCard, raw: string): Promise<{ status: "credited" | "pending" | "rejected"; message: string }> {
  const companyId = card.company_id;
  const cfg = await receiptConfig(companyId);
  if (!cfg.enabled || card.template.slug !== cfg.templateSlug) return { status: "rejected", message: REJECT_MESSAGES.not_allowed };
  if (card.status !== "active") return { status: "rejected", message: "Este cartão não está ativo." };

  const key = parseAccessKey(raw);
  if (!key) return { status: "rejected", message: "Não reconheci este código. Escaneie o QR do cupom fiscal (NFC-e) ou digite os 44 números da chave de acesso." };

  // Mês de emissão gravado na chave: descarta cupons antigos sem consultar nada.
  const { year, month } = keyMonth(key);
  const oldest = new Date(); oldest.setDate(oldest.getDate() - cfg.days - 1);
  if (year * 12 + month < oldest.getFullYear() * 12 + oldest.getMonth() + 1)
    return { status: "rejected", message: REJECT_MESSAGES.expired };

  // Limite de tentativas por cartão (evita abuso).
  const since = new Date(Date.now() - 3600000).toISOString();
  const { count } = await db().from("receipt_claims").select("id", { count: "exact", head: true }).eq("card_id", card.id).gte("created_at", since);
  if ((count ?? 0) >= 10) return { status: "rejected", message: "Muitos cupons em pouco tempo. Tente de novo mais tarde." };

  const { data: existing } = await db().from("receipt_claims").select("id, card_id, status, reason").eq("company_id", companyId).eq("access_key", key).maybeSingle();
  if (existing) {
    if (existing.card_id !== card.id) return { status: "rejected", message: "Este cupom já foi usado em outro cartão." };
    if (existing.status === "credited") return { status: "credited", message: "Este cupom já foi creditado no seu cartão." };
    if (existing.status === "pending") return { status: "pending", message: "Este cupom já está registrado. O cashback entra assim que a loja enviar a venda." };
    return { status: "rejected", message: REJECT_MESSAGES[existing.reason ?? "error"] ?? REJECT_MESSAGES.error };
  }

  const { data: claim, error } = await db().from("receipt_claims").insert({ company_id: companyId, card_id: card.id, access_key: key }).select("id, company_id, card_id").single();
  if (error) {
    if (error.code === "23505") return { status: "rejected", message: "Este cupom já foi usado em outro cartão." };
    throw error;
  }

  const { data: sale } = await db().from("saipos_sales").select("*").eq("company_id", companyId).eq("access_key", key).maybeSingle();
  if (!sale) return { status: "pending", message: "Cupom recebido! O cashback entra no seu cartão assim que a loja enviar a venda (em até 30 minutos)." };

  const r = await resolveClaim(claim, sale as SaleRow, cfg.days);
  return r.status === "credited"
    ? { status: "credited", message: r.message || "Compra registrada!" }
    : { status: "rejected", message: REJECT_MESSAGES[r.reason ?? "error"] ?? REJECT_MESSAGES.error };
}

/** Depois da sincronização: credita os cupons pendentes cujas vendas chegaram. */
export async function processPendingClaims(companyId: string, keys?: string[]) {
  const cfg = await receiptConfig(companyId);
  let q = db().from("receipt_claims").select("id, company_id, card_id, access_key").eq("company_id", companyId).eq("status", "pending");
  if (keys) { if (!keys.length) return { credited: 0, rejected: 0 }; q = q.in("access_key", keys); }
  const { data: claims } = await q.limit(500);
  const out = { credited: 0, rejected: 0 };
  if (!claims?.length) return out;
  const { data: sales } = await db().from("saipos_sales").select("*").eq("company_id", companyId).in("access_key", claims.map((c) => c.access_key));
  const byKey = new Map((sales ?? []).map((s) => [s.access_key as string, s as SaleRow]));
  for (const c of claims) {
    const sale = byKey.get(c.access_key);
    if (!sale) continue;
    const r = await resolveClaim(c, sale, cfg.days);
    out[r.status]++;
  }
  return out;
}

/** Cupons que nunca apareceram na Saipos dentro do prazo são recusados. Limpa vendas antigas. */
export async function expireClaims(companyId: string) {
  const cfg = await receiptConfig(companyId);
  const cutoff = new Date(Date.now() - (cfg.days + 1) * 86400000).toISOString();
  const { error } = await db().from("receipt_claims").update({ status: "rejected", reason: "not_found", resolved_at: new Date().toISOString() })
    .eq("company_id", companyId).eq("status", "pending").lt("created_at", cutoff);
  if (error) throw error;
  const old = new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10);
  await db().from("saipos_sales").delete().eq("company_id", companyId).lt("shift_date", old);
}
