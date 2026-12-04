import { loadCard } from "@/lib/cards";
import { db } from "@/lib/supabase";
import { sendEmail, sendTelegram, getSetting } from "@/lib/notify";
import { dispatchWebhooks } from "@/lib/events";
import { fail, json } from "@/lib/util";

export async function POST(req: Request, { params }: { params: { token: string } }) {
  const card = await loadCard({ token: params.token });
  if (!card || card.company.status !== "active") return fail("Cartão não encontrado", 404);
  const companyId = card.company_id;
  const b = await req.json();
  const rating = Number(b?.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return fail("Escolha de 1 a 5 estrelas.");
  const since = new Date(Date.now() - 6 * 3600000).toISOString();
  const { count } = await db().from("feedback").select("id", { count: "exact", head: true }).eq("card_id", card.id).gte("created_at", since);
  if (count) return fail("Você já avaliou recentemente. Obrigado!");

  const comment = typeof b.comment === "string" ? b.comment.slice(0, 1000) : null;
  // a loja precisa ser desta empresa
  let store: { id: string; name: string } | null = null;
  if (typeof b.storeId === "string" && b.storeId)
    store = (await db().from("stores").select("id, name").eq("id", b.storeId).eq("company_id", companyId).maybeSingle()).data;
  const { data: fb, error } = await db().from("feedback").insert({ company_id: companyId, card_id: card.id, store_id: store?.id ?? null, rating, comment }).select("id").single();
  if (error) throw error;

  const cfg = await getSetting<{ alertBelow?: number; alertEmail?: string }>(companyId, "feedback");
  if (rating <= (cfg?.alertBelow ?? 3)) {
    const text = `Avaliação ${rating}★ de ${card.customer.full_name}${store ? ` (${store.name})` : ""}\n${comment || "(sem comentário)"}\nTel: ${card.customer.phone ?? "—"}`;
    await Promise.allSettled([
      cfg?.alertEmail ? sendEmail(companyId, cfg.alertEmail, `Avaliação negativa: ${rating}★`, text) : Promise.resolve(),
      sendTelegram(companyId, text),
    ]);
    await db().from("feedback").update({ alerted: true }).eq("id", fb.id);
  }
  await dispatchWebhooks(companyId, "feedback.created", { card_id: card.id, rating, comment, store_id: store?.id ?? null });
  return json({ ok: true });
}
