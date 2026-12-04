import { requireManager, route } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { resolveSegment, sendCampaign, type Segment } from "@/lib/campaigns";
import { fail, json } from "@/lib/util";

export const maxDuration = 300;

/** preview: conta o público | send: cria e envia agora | schedule: agenda */
export const POST = route(async (req: Request) => {
  const m = await requireManager("send_push");
  const b = await req.json();
  const segment = (b.segment ?? {}) as Segment;
  if (b.action === "preview") {
    const cards = await resolveSegment(m.company_id, segment);
    const consent = cards.filter((c) => c.customer.consent_marketing).length;
    return json({ audience: cards.length, withConsent: consent });
  }
  if (!String(b.title ?? "").trim() || !String(b.body ?? "").trim()) return fail("Preencha título e mensagem.");
  if (!["push", "whatsapp", "sms", "email"].includes(b.channel)) return fail("Canal inválido.");
  const scheduled = b.action === "schedule";
  if (scheduled && (!b.scheduled_at || new Date(b.scheduled_at) <= new Date())) return fail("Escolha uma data futura.");
  const { data, error } = await db().from("push_campaigns").insert({
    company_id: m.company_id,
    title: String(b.title).slice(0, 80), body: String(b.body).slice(0, 1000), url: b.url || null, channel: b.channel,
    segment, scheduled_at: scheduled ? b.scheduled_at : null, status: scheduled ? "scheduled" : "draft", created_by: m.id,
  }).select("id").single();
  if (error) throw error;
  if (scheduled) return json({ id: data.id, scheduled: true });
  const stats = await sendCampaign(data.id);
  return json({ id: data.id, stats });
});
