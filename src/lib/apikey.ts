import { createHash } from "crypto";
import { db } from "./supabase";
import { cardSummary, cardUrl, type FullCard } from "./cards";

export const API_KEY_PREFIX = "lyt_";

/** Valida "Authorization: Bearer lyt_..." e devolve a EMPRESA dona da chave (ou null). */
export async function checkApiKey(req: Request): Promise<string | null> {
  const key = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!key?.startsWith(API_KEY_PREFIX)) return null;
  const hash = createHash("sha256").update(key).digest("hex");
  const { data } = await db().from("api_keys").select("id, company_id, company:companies(status)").eq("key_hash", hash).eq("revoked", false).maybeSingle();
  if (!data || (data.company as any)?.status !== "active") return null;
  await db().from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return data.company_id as string;
}

export function publicCard(c: FullCard) {
  return {
    id: c.id, code: c.code, url: cardUrl(c), status: c.status, template: { slug: c.template.slug, name: c.template.name, type: c.template.type },
    customer: { id: c.customer.id, name: c.customer.full_name, phone: c.customer.phone, email: c.customer.email },
    balance: Number(c.balance), stamps: c.stamps, rewards_available: c.rewards_available, visits_left: c.visits_left,
    tier_index: c.tier_index, total_spent: Number(c.total_spent), summary: cardSummary(c), created_at: c.created_at,
  };
}
