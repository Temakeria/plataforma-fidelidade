import { db } from "./supabase";
import { EngineError } from "./engine/types";

export async function activePromotion(companyId: string, templateId: string) {
  const now = new Date().toISOString();
  const { data } = await db().from("promotions").select("*")
    .eq("company_id", companyId).eq("active", true).lte("starts_at", now).gte("ends_at", now).contains("template_ids", [templateId])
    .order("starts_at", { ascending: false }).limit(1);
  return data?.[0] ?? null;
}

/** Registra uso de promoção respeitando limite por cliente e global. */
export async function registerPromotionUse(companyId: string, promotionId: string, cardId: string, storeId: string | null, managerId: string | null) {
  const { data: p } = await db().from("promotions").select("*").eq("id", promotionId).eq("company_id", companyId).maybeSingle();
  const now = new Date();
  if (!p || !p.active || new Date(p.starts_at) > now || new Date(p.ends_at) < now) throw new EngineError("promo", "Promoção fora do período.");
  if (p.limit_per_member) {
    const { count } = await db().from("promotion_uses").select("id", { count: "exact", head: true }).eq("promotion_id", p.id).eq("card_id", cardId);
    if ((count ?? 0) >= p.limit_per_member) throw new EngineError("promo_limit", "Cliente já usou esta promoção o máximo de vezes.");
  }
  // incremento condicional evita passar do limite global com caixas simultâneos
  const q = db().from("promotions").update({ uses: p.uses + 1 }).eq("id", p.id).eq("uses", p.uses);
  const { data: upd } = await (p.max_global_uses ? q.lt("uses", p.max_global_uses) : q).select("id");
  if (!upd?.length) throw new EngineError("promo_global", p.max_global_uses && p.uses >= p.max_global_uses ? "Promoção esgotada." : "Tente de novo.");
  const { error } = await db().from("promotion_uses").insert({ company_id: companyId, promotion_id: p.id, card_id: cardId, store_id: storeId, manager_id: managerId });
  if (error) throw new EngineError("promo", "Não foi possível registrar a promoção.");
  await db().from("transactions").insert({ company_id: companyId, card_id: cardId, store_id: storeId, manager_id: managerId, kind: "promotion_use", source: "scanner", meta: { promotion: p.name } });
  return p.name as string;
}
