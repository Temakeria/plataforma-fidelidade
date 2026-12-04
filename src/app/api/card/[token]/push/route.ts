import { loadCard } from "@/lib/cards";
import { db } from "@/lib/supabase";
import { fail, json } from "@/lib/util";

export async function POST(req: Request, { params }: { params: { token: string } }) {
  const card = await loadCard({ token: params.token });
  if (!card || card.company.status !== "active") return fail("Cartão não encontrado", 404);
  const b = await req.json();
  const endpoint = String(b?.endpoint ?? ""), p256dh = String(b?.keys?.p256dh ?? ""), auth = String(b?.keys?.auth ?? "");
  if (!endpoint.startsWith("https://") || !p256dh || !auth) return fail("Inscrição inválida");
  await db().from("push_subscriptions").upsert({ card_id: card.id, endpoint, p256dh, auth }, { onConflict: "card_id,endpoint" });
  return json({ ok: true });
}
