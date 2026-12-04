import { loadCard } from "@/lib/cards";
import { passViewOf } from "@/lib/view";
import { activePromotion } from "@/lib/promotions";
import { db } from "@/lib/supabase";
import { fail, json } from "@/lib/util";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: { token: string } }) {
  const card = await loadCard({ token: params.token });
  if (!card) return fail("Cartão não encontrado", 404);
  if (card.company.status !== "active") return fail("Programa indisponível", 410);
  const promo = await activePromotion(card.company_id, card.template_id);
  const view = passViewOf(card, promo ? { name: promo.name, description: promo.description, bannerUrl: promo.banner_url } : null);
  const { data: history } = await db().from("transactions")
    .select("kind, balance_delta, stamps_delta, visits_delta, purchase_amount, created_at, meta")
    .eq("card_id", card.id).neq("kind", "tier_change").order("created_at", { ascending: false }).limit(15);
  return json({ view, history: history ?? [] });
}
