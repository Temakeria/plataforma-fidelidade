import { requireManager, route, can } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { loadCard, runOperation, cardUrl } from "@/lib/cards";
import { scannerCard } from "@/lib/scanner";
import { registerPromotionUse } from "@/lib/promotions";
import { deliver } from "@/lib/notify";
import type { Operation } from "@/lib/engine/types";
import { fail, json } from "@/lib/util";

const ALLOWED = new Set(["purchase", "redeem", "reward_redeem", "gift_load", "gift_spend", "coupon_redeem", "membership_use", "membership_renew", "visit_use", "visit_load"]);

export const POST = route(async (req: Request) => {
  const m = await requireManager("scan");
  const companyId = m.company_id;
  const b = await req.json();
  const card = await loadCard({ id: String(b?.cardId ?? "") }, companyId);
  if (!card) return fail("Cartão não encontrado.", 404);
  const storeId = m.store_id ?? (typeof b.storeId === "string" && b.storeId ? b.storeId : null);
  if (!storeId) return fail("Escolha a loja antes de lançar.");
  const { data: store } = await db().from("stores").select("id").eq("id", storeId).eq("company_id", companyId).eq("active", true).maybeSingle();
  if (!store) return fail("Loja inválida.");

  if (b.action === "promotion") {
    const name = await registerPromotionUse(companyId, String(b.promotionId), card.id, storeId, m.id);
    return json({ message: `Promoção registrada: ${name}`, discountToApply: 0, card: await scannerCard((await loadCard({ id: card.id }, companyId))!) });
  }
  if (b.action === "resend_link") {
    const text = `Seu cartão ${card.template.name}: ${cardUrl(card)}`;
    const ok = (card.customer.phone && await deliver({ companyId, cardId: card.id, phone: card.customer.phone }, "whatsapp", { body: text }, "resend_link"))
      || (card.customer.email && await deliver({ companyId, cardId: card.id, email: card.customer.email }, "email", { subject: `Seu cartão ${card.company.name}`, body: text }, "resend_link"));
    return ok ? json({ message: "Link enviado ao cliente." }) : fail("Não foi possível enviar: configure WhatsApp ou e-mail em Integrações.");
  }
  if (b.action === "adjust") {
    if (!can(m, "adjust_balance")) return fail("Sem permissão para ajustes.", 403);
    const amount = Number(b.amount);
    if (!Number.isInteger(amount) || amount <= 0) return fail("Valor inválido.");
    const r = await runOperation(card.id, { op: "bonus", amount, reason: "adjust" }, { companyId, source: "scanner", storeId, managerId: m.id, note: String(b.note ?? "").slice(0, 200) });
    return json({ message: r.message, discountToApply: 0, card: await scannerCard(r.card) });
  }

  const op = b.op as Operation;
  if (!op || !ALLOWED.has(op.op)) return fail("Operação inválida.");
  for (const k of ["amount", "redeem", "visits"] as const)
    if (k in op && (op as any)[k] != null && (!Number.isInteger((op as any)[k]) || (op as any)[k] < 0 || (op as any)[k] > 100_000_00)) return fail("Valor inválido.");

  const r = await runOperation(card.id, op, { companyId, source: "scanner", storeId, managerId: m.id });
  return json({ message: r.message, discountToApply: r.discountToApply, events: r.events, card: await scannerCard(r.card) });
});
