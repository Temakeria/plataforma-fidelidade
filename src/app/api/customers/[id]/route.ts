// [id] = id do CARTÃO (a lista do CRM é por cartão). Só cartões da empresa do usuário.
import { requireManager, route, tenantDb, type Permission } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { loadCard, runOperation, cardUrl } from "@/lib/cards";
import { scannerCard } from "@/lib/scanner";
import { dispatchWebhooks } from "@/lib/events";
import { fail, json, isValidCpf, normalizePhone, onlyDigits } from "@/lib/util";

export const dynamic = "force-dynamic";

export const GET = route(async (_: Request, { params }: { params: { id: string } }) => {
  const m = await requireManager("view_customers");
  const card = await loadCard({ id: params.id }, m.company_id);
  if (!card) return fail("Não encontrado", 404);
  const t = tenantDb();
  const [{ data: txs }, { data: others }, { data: msgs }, { data: fb }, { data: top }, { data: recent }] = await Promise.all([
    t.from("transactions").select("*, store:stores(name), manager:managers(full_name)").eq("card_id", card.id).order("created_at", { ascending: false }).limit(200),
    t.from("customer_cards").select("id, code, template:card_templates(name)").eq("customer_id", card.customer_id).neq("id", card.id),
    t.from("message_log").select("channel, origin, status, created_at").eq("card_id", card.id).order("created_at", { ascending: false }).limit(30),
    db().from("feedback").select("rating, comment, created_at").eq("company_id", m.company_id).eq("card_id", card.id).order("created_at", { ascending: false }),
    db().rpc("customer_sale_items", { p_company: m.company_id, p_customer: card.customer_id }),
    db().from("sale_items").select("name, quantity, unit_price, choices, sold_at, external_ref, store:stores(name)")
      .eq("company_id", m.company_id).eq("customer_id", card.customer_id).order("sold_at", { ascending: false }).limit(60),
  ]);
  let referrer = null;
  if (card.referred_by) referrer = (await t.from("customer_cards").select("id, customer:customers(full_name)").eq("id", card.referred_by).maybeSingle()).data;
  const { count: referrals } = await t.from("customer_cards").select("id", { count: "exact", head: true }).eq("referred_by", card.id);
  return json({
    card: await scannerCard(card), customer: card.customer,
    template: { id: card.template.id, name: card.template.name, type: card.template.type },
    url: cardUrl(card), transactions: txs ?? [], otherCards: others ?? [], messages: msgs ?? [], feedback: fb ?? [],
    referrer, referrals: referrals ?? 0,
    items: { top: top ?? [], recent: recent ?? [] },
  });
});

const ADMIN_OPS = new Set(["purchase", "redeem", "reward_redeem", "gift_load", "gift_spend", "coupon_redeem", "membership_use", "membership_renew", "visit_use", "visit_load"]);

/** Editar dados, bloquear, ajustar saldo ou lançar operação pelo painel. */
export const PUT = route(async (req: Request, { params }: { params: { id: string } }) => {
  const b = await req.json();
  const need: Permission = b.action === "bonus" || b.action === "op" ? "adjust_balance" : "edit_customers";
  const m = await requireManager(need);
  const card = await loadCard({ id: params.id }, m.company_id);
  if (!card) return fail("Não encontrado", 404);

  if (b.action === "update") {
    const patch: Record<string, unknown> = {};
    if (typeof b.full_name === "string" && b.full_name.trim()) patch.full_name = b.full_name.trim().slice(0, 120);
    if (typeof b.email === "string") patch.email = b.email.trim().toLowerCase() || null;
    if (typeof b.birth_date === "string") patch.birth_date = b.birth_date || null;
    if (typeof b.cpf === "string") { const c = onlyDigits(b.cpf); if (c && !isValidCpf(c)) return fail("CPF inválido"); patch.cpf = c || null; }
    if (typeof b.phone === "string") patch.phone = b.phone ? normalizePhone(b.phone) : null;
    if (typeof b.blocked === "boolean") patch.blocked = b.blocked;
    const { error } = await db().from("customers").update(patch).eq("id", card.customer_id).eq("company_id", m.company_id);
    if (error) return fail(error.code === "23505" ? "CPF ou celular já usado por outro cliente." : error.message);
    await dispatchWebhooks(m.company_id, "customer.updated", { customer_id: card.customer_id, fields: Object.keys(patch) });
    return json({ ok: true });
  }
  if (b.action === "card_status") {
    if (!["active", "blocked"].includes(b.status)) return fail("Status inválido");
    await db().from("customer_cards").update({ status: b.status, version: card.version + 1 }).eq("id", card.id).eq("company_id", m.company_id);
    return json({ ok: true });
  }
  if (b.action === "bonus") {
    const amount = Number(b.amount);
    if (!Number.isInteger(amount) || amount <= 0) return fail("Valor inválido");
    const r = await runOperation(card.id, { op: "bonus", amount, reason: "adjust" }, { companyId: m.company_id, source: "admin", managerId: m.id, note: String(b.note ?? "").slice(0, 200) });
    return json({ message: r.message });
  }
  if (b.action === "op") {
    if (!b.op || !ADMIN_OPS.has(b.op.op)) return fail("Operação inválida");
    const r = await runOperation(card.id, b.op, { companyId: m.company_id, source: "admin", managerId: m.id, storeId: b.storeId || null, note: "pelo painel" });
    return json({ message: r.message });
  }
  return fail("Ação inválida");
});

/** LGPD: apaga dados pessoais e mantém o histórico anonimizado. */
export const DELETE = route(async (_: Request, { params }: { params: { id: string } }) => {
  const m = await requireManager("edit_customers");
  const card = await loadCard({ id: params.id }, m.company_id);
  if (!card) return fail("Não encontrado", 404);
  const { data: cards } = await db().from("customer_cards").select("id").eq("company_id", m.company_id).eq("customer_id", card.customer_id);
  await db().from("push_subscriptions").delete().in("card_id", (cards ?? []).map((c) => c.id));
  await db().from("customers").update({
    full_name: "Cliente removido", cpf: null, phone: null, email: null, birth_date: null, extra: {}, blocked: true, consent_marketing: false,
  }).eq("id", card.customer_id).eq("company_id", m.company_id);
  await db().from("customer_cards").update({ status: "blocked" }).eq("customer_id", card.customer_id).eq("company_id", m.company_id);
  return json({ ok: true });
});
