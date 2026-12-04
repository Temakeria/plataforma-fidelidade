// Dados que o scanner precisa para mostrar e operar um cartão.
import { db } from "./supabase";
import { passViewOf } from "./view";
import { scannerActions } from "./engine/engine";
import { activePromotion } from "./promotions";
import type { FullCard } from "./cards";
import { formatPhone } from "./util";

export async function scannerCard(c: FullCard) {
  const t = c.template;
  const promo = await activePromotion(c.company_id, t.id);
  const s = t.settings as any;
  const view = passViewOf(c);

  const { data: recent } = await db().from("transactions").select("kind, balance_delta, stamps_delta, visits_delta, purchase_amount, created_at, source")
    .eq("card_id", c.id).neq("kind", "tier_change").order("created_at", { ascending: false }).limit(5);
  return {
    id: c.id, code: c.code, type: t.type, templateName: t.name, status: c.status,
    customer: { name: c.customer.full_name, phone: formatPhone(c.customer.phone), birthday: c.customer.birth_date?.slice(5) ?? null },
    view, actions: scannerActions(t.type), recent: recent ?? [],
    requireAmount: !!s.requirePurchaseAmount,
    balance: Number(c.balance), maxRedeemPercent: s.maxRedeemPercent ?? 100,
    catalog: s.catalog ?? null, plans: s.plans ?? null, packages: s.packages ?? null, presetValues: s.presetValues ?? null,
    promotion: promo ? { id: promo.id, name: promo.name, description: promo.description } : null,
  };
}
