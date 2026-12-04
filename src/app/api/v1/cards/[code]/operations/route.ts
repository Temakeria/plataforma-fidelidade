// POST /api/v1/cards/<code>/operations
// { "op": {"op":"purchase","amount":12000}, "store_code": "00002", "external_ref": "pdv:123" }
import { checkApiKey } from "@/lib/apikey";
import { db } from "@/lib/supabase";
import { loadCard, runOperation } from "@/lib/cards";
import { publicCard } from "@/lib/apikey";
import { fail, json } from "@/lib/util";

const ALLOWED = new Set(["purchase", "redeem", "reward_redeem", "gift_load", "gift_spend", "coupon_redeem", "membership_use", "membership_renew", "visit_use", "visit_load", "bonus"]);

export async function POST(req: Request, { params }: { params: { code: string } }) {
  const companyId = await checkApiKey(req);
  if (!companyId) return fail("Chave de API inválida", 401);
  const card = await loadCard({ code: params.code }, companyId);
  if (!card) return fail("Cartão não encontrado", 404);
  const b = await req.json();
  if (!b?.op || !ALLOWED.has(b.op.op)) return fail("Operação inválida");
  if (b.op.op === "bonus") b.op.reason = "adjust";
  let storeId: string | null = null;
  if (b.store_code) storeId = (await db().from("stores").select("id").eq("company_id", companyId).or(`code.eq.${String(b.store_code).replace(/[^\w-]/g, "")},saipos_store_id.eq.${String(b.store_code).replace(/[^\w-]/g, "")}`).maybeSingle()).data?.id ?? null;
  try {
    const r = await runOperation(card.id, b.op, { companyId, source: "api", storeId, externalRef: b.external_ref ? `api:${String(b.external_ref).slice(0, 80)}` : undefined });
    return json({ message: r.message, discount_to_apply: r.discountToApply, card: publicCard(r.card) });
  } catch (e) {
    return fail((e as Error).message, 400, (e as { code?: string }).code);
  }
}
