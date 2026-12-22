// Segmentação e envio de campanhas (push / WhatsApp / SMS / e-mail) de UMA empresa.
import { db } from "./supabase";
import { deliver, type Channel } from "./notify";
import { CARD_SELECT, renderMessage, type FullCard } from "./cards";
import { customersByItem } from "./saipos-items";

export interface Segment {
  templateIds?: string[];
  tiers?: number[];
  utm?: string;
  storeId?: string;          // última loja visitada
  inactiveDays?: number;     // sem compra há X dias
  activeDays?: number;       // comprou nos últimos X dias
  birthdayMonth?: number;    // 1..12
  minBalance?: number;
  hasReward?: boolean;
  onlyWithPush?: boolean;
  boughtItem?: string;       // comprou este produto (Saipos)
  boughtDays?: number;       // ...nos últimos X dias
  notBoughtItem?: string;    // nunca comprou este produto
}

/** Retorna os cartões do segmento dentro da empresa (até 50 mil). */
export async function resolveSegment(companyId: string, seg: Segment): Promise<FullCard[]> {
  let q = db().from("customer_cards")
    .select(CARD_SELECT.replace("customer:customers(*)", "customer:customers!inner(*)"))
    .eq("company_id", companyId).eq("status", "active").eq("customer.blocked", false).limit(50000);
  if (seg.templateIds?.length) q = q.in("template_id", seg.templateIds);
  if (seg.tiers?.length) q = q.in("tier_index", seg.tiers);
  if (seg.utm) q = q.eq("utm_source", seg.utm);
  if (seg.minBalance) q = q.gte("balance", seg.minBalance);
  if (seg.hasReward) q = q.gt("rewards_available", 0);
  const day = 86400000;
  if (seg.inactiveDays) q = q.lt("last_activity_at", new Date(Date.now() - seg.inactiveDays * day).toISOString());
  if (seg.activeDays) q = q.gte("last_activity_at", new Date(Date.now() - seg.activeDays * day).toISOString());
  const { data, error } = await q;
  if (error) throw error;
  let cards = (data ?? []) as unknown as FullCard[];

  if (seg.birthdayMonth) cards = cards.filter((c) => c.customer.birth_date && Number(c.customer.birth_date.slice(5, 7)) === seg.birthdayMonth);
  if (seg.storeId) {
    const ids = cards.map((c) => c.id);
    const last = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 500) {
      const { data: tx } = await db().from("transactions").select("card_id, store_id, created_at")
        .eq("company_id", companyId).in("card_id", ids.slice(i, i + 500)).not("store_id", "is", null).order("created_at", { ascending: false });
      for (const t of tx ?? []) if (!last.has(t.card_id)) last.set(t.card_id, t.store_id);
    }
    cards = cards.filter((c) => last.get(c.id) === seg.storeId);
  }
  if (seg.boughtItem?.trim()) {
    const who = await customersByItem(companyId, seg.boughtItem, seg.boughtDays);
    cards = cards.filter((c) => who.has(c.customer_id));
  }
  if (seg.notBoughtItem?.trim()) {
    const who = await customersByItem(companyId, seg.notBoughtItem);
    cards = cards.filter((c) => !who.has(c.customer_id));
  }
  if (seg.onlyWithPush) {
    const ids = new Set<string>();
    const all = cards.map((c) => c.id);
    for (let i = 0; i < all.length; i += 500) {
      const { data: subs } = await db().from("push_subscriptions").select("card_id").in("card_id", all.slice(i, i + 500));
      subs?.forEach((s) => ids.add(s.card_id));
    }
    cards = cards.filter((c) => ids.has(c.id));
  }
  return cards;
}

export async function sendCampaign(id: string) {
  const { data: claimed } = await db().from("push_campaigns")
    .update({ status: "sending" }).eq("id", id).in("status", ["draft", "scheduled"]).select("*");
  const c = claimed?.[0];
  if (!c) return { skipped: true };
  const cards = await resolveSegment(c.company_id, c.segment as Segment);
  let sent = 0, failed = 0, skipped = 0;
  const channel = c.channel as Channel;
  for (const card of cards) {
    if (channel !== "push" && !card.customer.consent_marketing) { skipped++; continue; }
    const ok = await deliver(
      { companyId: c.company_id, cardId: card.id, phone: card.customer.phone, email: card.customer.email },
      channel,
      { title: renderMessage(c.title, card), subject: renderMessage(c.title, card), body: renderMessage(c.body, card), url: c.url || `/card/${card.access_token}` },
      "campaign", c.id,
    );
    if (ok) sent++; else failed++;
  }
  const stats = { audience: cards.length, sent, failed, skipped_no_consent: skipped };
  await db().from("push_campaigns").update({ status: "sent", sent_at: new Date().toISOString(), stats }).eq("id", id);
  return stats;
}
