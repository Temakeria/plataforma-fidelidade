import { db } from "./supabase";
import { applyOperation, cardExpiry, periodStart, balanceLabel } from "./engine/engine";
import {
  EngineError,
  type CardState, type CardType, type EngineEvent, type Operation, type TemplateSettings,
  type MembershipSettings, type StampsSettings, type CashbackSettings,
} from "./engine/types";
import { dispatchWebhooks } from "./events";
import { appUrl, isValidCpf, normalizePhone, onlyDigits, shortCode, brl } from "./util";
import type { FormField } from "./engine/defaults";
import type { CompanyBrand } from "./auth";

export interface CompanyRef { id: string; name: string; slug: string; status: "active" | "blocked"; brand: CompanyBrand }
export interface Template {
  id: string; company_id: string; slug: string; type: CardType; name: string; status: string;
  settings: TemplateSettings; design: Record<string, any>; info: Record<string, any>;
  form_fields: FormField[]; issue_limit: number; issued_count: number;
}
export interface Customer {
  id: string; company_id: string; full_name: string; cpf: string | null; phone: string | null; email: string | null;
  birth_date: string | null; extra: Record<string, unknown>; consent_marketing: boolean; blocked: boolean; created_at: string;
}
export interface CardRow {
  id: string; company_id: string; template_id: string; customer_id: string; code: string; access_token: string;
  status: CardState["status"]; balance: number; stamps: number; rewards_available: number; visits_left: number;
  total_spent: number; tier_index: number; membership_plan: string | null; membership_until: string | null;
  expires_at: string | null; referral_code: string; referred_by: string | null; referral_rewarded: boolean;
  utm_source: string | null; first_purchase_at: string | null; last_activity_at: string | null; version: number; created_at: string;
}
export type FullCard = CardRow & { template: Template; customer: Customer; company: CompanyRef };

export const CARD_SELECT = "*, template:card_templates(*), customer:customers(*), company:companies(id, name, slug, status, brand)";

/** Carrega um cartão. Com companyId, só encontra cartões daquela empresa. */
export async function loadCard(by: { id?: string; code?: string; token?: string }, companyId?: string): Promise<FullCard | null> {
  let q = db().from("customer_cards").select(CARD_SELECT);
  if (by.id) q = q.eq("id", by.id);
  else if (by.code) q = q.eq("code", by.code.trim().toUpperCase());
  else if (by.token) q = q.eq("access_token", by.token);
  else return null;
  if (companyId) q = q.eq("company_id", companyId);
  const { data } = await q.maybeSingle();
  return (data as FullCard) ?? null;
}

export function toState(c: CardRow): CardState {
  return {
    status: c.status, balance: Number(c.balance), stamps: c.stamps, rewardsAvailable: c.rewards_available,
    visitsLeft: c.visits_left, totalSpent: Number(c.total_spent), tierIndex: c.tier_index,
    membershipPlan: c.membership_plan, membershipUntil: c.membership_until, expiresAt: c.expires_at,
    firstPurchaseAt: c.first_purchase_at,
  };
}

export function cardUrl(c: Pick<CardRow, "access_token">) { return `${appUrl()}/card/${c.access_token}`; }
export function issueUrl(companySlug: string, templateSlug: string) { return `${appUrl()}/c/${companySlug}/${templateSlug}`; }

/** Nome que aparece como remetente nas mensagens: o do cartão, senão o da empresa. */
export function senderName(c: FullCard) { return c.template.info?.companyName || c.company.name; }

/** Resumo do saldo para exibir em qualquer lugar. */
export function cardSummary(c: FullCard): string {
  const t = c.template;
  switch (t.type) {
    case "stamps": return `${c.stamps}/${(t.settings as StampsSettings).stampsRequired} selos` + (c.rewards_available ? ` · ${c.rewards_available} prêmio(s)` : "");
    case "cashback": return `${brl(c.balance)} · ${(t.settings as CashbackSettings).tiers[c.tier_index]?.name ?? ""}`;
    case "discount": return `${(t.settings as CashbackSettings).tiers[c.tier_index]?.percent ?? 0}% de desconto`;
    case "rewards": return `${c.balance} pontos`;
    case "gift": return brl(c.balance);
    case "multipass": return `${c.visits_left} restante(s)`;
    case "membership": return c.membership_until && new Date(c.membership_until) > new Date() ? `Ativo até ${new Date(c.membership_until).toLocaleDateString("pt-BR")}` : "Inativo";
    case "coupon": return c.status === "used" ? "Utilizado" : "Disponível";
  }
}

/** Substitui {nome}, {saldo}, {selos}, {nivel}, {link}, {indicacao}, {empresa} numa mensagem. */
export function renderMessage(text: string, c: FullCard, extra: Record<string, string> = {}): string {
  const first = c.customer.full_name.split(" ")[0];
  const tier = (c.template.settings as CashbackSettings).tiers?.[c.tier_index]?.name ?? "";
  const vars: Record<string, string> = {
    nome: first, nome_completo: c.customer.full_name, saldo: balanceLabel(c.template.type, Number(c.balance)),
    selos: String(c.stamps), premios: String(c.rewards_available), visitas: String(c.visits_left),
    nivel: tier, link: cardUrl(c), empresa: senderName(c),
    indicacao: `${issueUrl(c.company.slug, c.template.slug)}?ref=${c.referral_code}`, ...extra,
  };
  return text.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
}

export interface OpContext {
  /** Empresa de quem está operando. O cartão PRECISA ser dela. */
  companyId: string;
  storeId?: string | null; managerId?: string | null;
  source: "scanner" | "saipos" | "admin" | "system" | "api" | "customer";
  externalRef?: string; note?: string;
}

export interface OpResult {
  card: FullCard; message: string; discountToApply: number; events: EngineEvent[]; transactionIds: string[];
}

/** Executa uma operação com controle de concorrência e dispara os efeitos. */
export async function runOperation(cardId: string, op: Operation, ctx: OpContext): Promise<OpResult> {
  if (!ctx.companyId) throw new EngineError("no_company", "Empresa não informada.");
  for (let attempt = 0; attempt < 3; attempt++) {
    const card = await loadCard({ id: cardId }, ctx.companyId);
    if (!card) throw new EngineError("not_found", "Cartão não encontrado.");
    if (card.company.status !== "active") throw new EngineError("company_blocked", "Programa suspenso.");
    if (card.customer.blocked) throw new EngineError("blocked", "Cliente bloqueado.");
    const now = new Date();
    const settings = card.template.settings;

    const engineCtx: { now: Date; usesInPeriod?: number; spendInWindow?: number } = { now };
    if (card.template.type === "membership" && op.op === "membership_use") {
      const plan = (settings as MembershipSettings).plans.find((p) => p.id === card.membership_plan);
      if (plan) {
        const { count } = await db().from("transactions").select("id", { count: "exact", head: true })
          .eq("card_id", cardId).eq("kind", "membership_use").gte("created_at", periodStart(plan.usagePeriod, now).toISOString());
        engineCtx.usesInPeriod = count ?? 0;
      }
    }
    if (settings.tierWindowDays && op.op === "purchase") {
      const since = new Date(now.getTime() - settings.tierWindowDays * 86400000).toISOString();
      const { data } = await db().from("transactions").select("purchase_amount, meta")
        .eq("card_id", cardId).eq("kind", "purchase").gte("created_at", since);
      engineCtx.spendInWindow = (data ?? []).reduce((a, t) => a + Number((t.meta as any)?.paid ?? t.purchase_amount ?? 0), 0);
    }

    const r = applyOperation(card.template.type, settings, toState(card), op, engineCtx);
    const txs = r.txs.map((t, i) => ({
      ...t,
      source: ctx.source,
      store_id: ctx.storeId ?? null,
      manager_id: ctx.managerId ?? null,
      meta: { ...(t.meta ?? {}), ...(ctx.note ? { note: ctx.note } : {}) },
      // a referência externa (ex. venda Saipos) vai na 1ª transação para bloquear duplicidade
      external_ref: i === 0 ? ctx.externalRef ?? null : null,
    }));
    const patch = {
      balance: r.state.balance, stamps: r.state.stamps, rewards_available: r.state.rewardsAvailable,
      visits_left: r.state.visitsLeft, total_spent: r.state.totalSpent, tier_index: r.state.tierIndex,
      membership_plan: r.state.membershipPlan, membership_until: r.state.membershipUntil,
      status: r.state.status, first_purchase_at: r.state.firstPurchaseAt,
    };
    const { data, error } = await db().rpc("commit_card_op", {
      p_card_id: cardId, p_expected_version: card.version, p_patch: patch,
      p_txs: txs, p_new_lots: r.newLots, p_consume: r.consume,
    });
    if (error) {
      if (error.message.includes("version_conflict")) continue;
      if (error.message.includes("insufficient_balance")) throw new EngineError("insufficient_balance", "Saldo insuficiente (pontos podem ter expirado).");
      if (error.message.includes("transactions_external_ref_uq")) throw new EngineError("duplicate", "Esta venda já foi lançada.");
      if (error.message.includes("company_blocked")) throw new EngineError("company_blocked", "Programa suspenso.");
      if (error.message.includes("store_id_fkey")) throw new EngineError("store", "Loja inválida para esta empresa.");
      throw error;
    }
    const updated = (await loadCard({ id: cardId }, ctx.companyId))!;
    const ids = (data as { transaction_ids: string[] }).transaction_ids;
    await afterOperation(updated, op, r.events, ctx, ids).catch((e) => console.error("afterOperation", e));
    return { card: updated, message: r.message, discountToApply: r.discountToApply, events: r.events, transactionIds: ids };
  }
  throw new EngineError("busy", "Cartão em uso por outra operação. Tente de novo.");
}

/** Efeitos colaterais: indicação, push automáticos, automações e webhooks. */
async function afterOperation(card: FullCard, op: Operation, events: EngineEvent[], ctx: OpContext, txIds: string[]) {
  const { onCardEvent } = await import("./automations");
  await dispatchWebhooks(card.company_id, "transaction.created", {
    card_id: card.id, code: card.code, customer_id: card.customer_id, template: card.template.slug,
    operation: op, transaction_ids: txIds, balance: card.balance, stamps: card.stamps, source: ctx.source,
  });

  if (op.op === "purchase") await onCardEvent("purchase", card, { valor: brl(op.amount) });
  if (op.op === "reward_redeem") await onCardEvent("reward_used", card, {});

  for (const ev of events) {
    if (ev.type === "first_purchase" && card.referred_by && !card.referral_rewarded) {
      const ref = card.template.settings.referral;
      if (ref.active && ref.trigger === "first_purchase") await completeReferral(card);
    }
    if (ev.type === "reward_ready") {
      await onCardEvent("reward_ready", card, { count: ev.count });
      await dispatchWebhooks(card.company_id, "reward.ready", { card_id: card.id, rewards_available: ev.count });
    }
    if (ev.type === "tier_up") {
      await onCardEvent("tier_up", card, { tier: ev.tierName });
      await dispatchWebhooks(card.company_id, "tier.up", { card_id: card.id, tier: ev.tierName });
    }
    if (ev.type === "points_reached") await onCardEvent("points_reached", card, { balance: ev.balance });
  }
}

export async function completeReferral(card: FullCard) {
  const ref = card.template.settings.referral;
  const { data: claimed } = await db().from("customer_cards")
    .update({ referral_rewarded: true }).eq("id", card.id).eq("referral_rewarded", false).select("id");
  if (!claimed?.length || !card.referred_by) return; // já pago
  const ctx = { companyId: card.company_id, source: "system" as const };
  if (ref.refereeBonus > 0) await runOperation(card.id, { op: "bonus", amount: ref.refereeBonus, reason: "referral" }, { ...ctx, note: "indicado" }).catch(() => {});
  if (ref.referrerBonus > 0) await runOperation(card.referred_by, { op: "bonus", amount: ref.referrerBonus, reason: "referral" }, { ...ctx, note: `indicou ${card.customer.full_name}` }).catch(() => {});
  await dispatchWebhooks(card.company_id, "referral.completed", { card_id: card.id, referrer_card_id: card.referred_by });
  const referrer = await loadCard({ id: card.referred_by }, card.company_id);
  if (referrer) {
    const { onCardEvent } = await import("./automations");
    await onCardEvent("referral_completed", referrer, { friend: card.customer.full_name.split(" ")[0] });
  }
}

// ------------------------------------------------------------ emissão
export interface IssueInput {
  values: Record<string, string>;
  consentLgpd: boolean; consentMarketing: boolean;
  utm?: string | null; ref?: string | null;
}

/** Programa ativo de uma empresa ativa, pelo link público /c/<empresa>/<cartão>. */
export async function loadPublicTemplate(companySlug: string, templateSlug: string) {
  const { data: company } = await db().from("companies").select("id, name, slug, status, brand").eq("slug", companySlug).maybeSingle();
  if (!company) return null;
  const { data: template } = await db().from("card_templates").select("*").eq("company_id", company.id).eq("slug", templateSlug).maybeSingle();
  if (!template) return null;
  return { company: company as CompanyRef, template: template as Template };
}

/** Emite cartão. Por companyId (API da própria empresa) ou companySlug (link público). */
export async function issueCard(company: { id?: string; slug?: string }, templateSlug: string, input: IssueInput): Promise<FullCard> {
  let q = db().from("companies").select("id, name, slug, status, brand");
  q = company.id ? q.eq("id", company.id) : q.eq("slug", company.slug ?? "");
  const { data: co } = await q.maybeSingle();
  if (!co || co.status !== "active") throw new EngineError("not_found", "Programa não encontrado ou inativo.");
  const companyId = co.id as string;

  const { data: tpl } = await db().from("card_templates").select("*")
    .eq("company_id", companyId).eq("slug", templateSlug).eq("status", "active").maybeSingle();
  const template = tpl as Template | null;
  if (!template) throw new EngineError("not_found", "Programa não encontrado ou inativo.");
  if (!input.consentLgpd) throw new EngineError("consent", "É preciso aceitar a política de privacidade.");

  const v = input.values;
  const fields = template.form_fields;
  for (const f of fields) if (f.required && !String(v[f.key] ?? "").trim()) throw new EngineError("field", `Preencha: ${f.label}.`);
  const cpf = v.cpf ? onlyDigits(v.cpf) : null;
  if (cpf && !isValidCpf(cpf)) throw new EngineError("cpf", "CPF inválido.");
  const phone = v.phone ? normalizePhone(v.phone, template.info?.phoneCountry || "55") : null;
  if (phone && phone.length < 12) throw new EngineError("phone", "Celular inválido.");
  if (!cpf && !phone && !v.email) throw new EngineError("contact", "Informe celular, CPF ou e-mail.");
  const email = v.email?.trim().toLowerCase() || null;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new EngineError("email", "E-mail inválido.");

  // procura o cliente NESTA empresa, por CPF e depois por telefone
  let customer: Customer | null = null;
  if (cpf) customer = (await db().from("customers").select("*").eq("company_id", companyId).eq("cpf", cpf).maybeSingle()).data;
  if (!customer && phone) customer = (await db().from("customers").select("*").eq("company_id", companyId).eq("phone", phone).maybeSingle()).data;
  if (customer?.blocked) throw new EngineError("blocked", "Cadastro indisponível. Fale com a loja.");

  const extra: Record<string, string> = {};
  for (const f of fields) if (!f.builtin && v[f.key]) extra[f.key] = String(v[f.key]).slice(0, 300);

  if (customer) {
    if (customer.cpf && cpf && customer.cpf !== cpf) throw new EngineError("conflict", "Este celular já está ligado a outro CPF.");
    const { data: existing } = await db().from("customer_cards").select("id").eq("template_id", template.id).eq("customer_id", customer.id).maybeSingle();
    if (existing) {
      // Não devolve o link a quem só digitou CPF/telefone: envia para o contato já cadastrado.
      const c = (await loadCard({ id: existing.id }, companyId))!;
      const { deliver } = await import("./notify");
      const text = `Aqui está o link do seu cartão ${template.name}: ${cardUrl(c)}`;
      const sent = (customer.phone && await deliver({ companyId, cardId: c.id, phone: customer.phone }, "whatsapp", { body: text }, "resend_link"))
        || (customer.email && await deliver({ companyId, cardId: c.id, email: customer.email }, "email", { subject: `Seu cartão ${co.name}`, body: text }, "resend_link"));
      throw new EngineError("exists", sent
        ? "Você já tem este cartão. Enviamos o link para o WhatsApp/e-mail cadastrado."
        : "Você já tem este cartão. Peça ao caixa para reenviar o link.");
    }
    await db().from("customers").update({
      email: customer.email ?? email, birth_date: customer.birth_date ?? (v.birth_date || null),
      cpf: customer.cpf ?? cpf, phone: customer.phone ?? phone,
      extra: { ...customer.extra, ...extra }, consent_marketing: input.consentMarketing || customer.consent_marketing,
    }).eq("id", customer.id).eq("company_id", companyId);
  } else {
    const { data, error } = await db().from("customers").insert({
      company_id: companyId,
      full_name: (v.full_name || "").trim().slice(0, 120) || "Cliente", cpf, phone, email,
      birth_date: v.birth_date || null, extra, consent_lgpd: true,
      consent_marketing: input.consentMarketing, consent_at: new Date().toISOString(),
    }).select("*").single();
    if (error) {
      if (error.code === "23505") throw new EngineError("duplicate", "CPF ou celular já cadastrado.");
      throw error;
    }
    customer = data as Customer;
  }

  const { data: ok } = await db().rpc("reserve_issue", { p_template: template.id });
  if (!ok) throw new EngineError("limit", "Limite de cartões deste programa atingido.");

  let referredBy: string | null = null;
  if (input.ref && template.settings.referral?.active) {
    const { data: r } = await db().from("customer_cards").select("id, customer_id")
      .eq("company_id", companyId).eq("referral_code", input.ref.toUpperCase()).maybeSingle();
    if (r && r.customer_id !== customer.id) referredBy = r.id;
  }

  let created: CardRow | null = null;
  for (let i = 0; i < 5 && !created; i++) {
    const { data, error } = await db().from("customer_cards").insert({
      company_id: companyId, template_id: template.id, customer_id: customer.id, code: shortCode(8),
      expires_at: cardExpiry(template.settings, new Date()), referred_by: referredBy,
      utm_source: input.utm?.slice(0, 60) || null,
    }).select("*").single();
    if (!error) created = data as CardRow;
    else if (error.code !== "23505" || error.message.includes("template_id")) throw error;
  }
  if (!created) throw new Error("Falha ao gerar código do cartão.");

  const opCtx = { companyId, source: "system" as const };
  if (template.settings.welcomeBonus > 0 && ["stamps", "cashback", "rewards", "gift", "multipass"].includes(template.type))
    await runOperation(created.id, { op: "bonus", amount: template.settings.welcomeBonus, reason: "issue_bonus" }, { ...opCtx, note: "boas-vindas" }).catch(() => {});

  const card = (await loadCard({ id: created.id }, companyId))!;
  await dispatchWebhooks(companyId, "card.issued", { card_id: card.id, code: card.code, template: template.slug, customer: { id: customer.id, name: customer.full_name, phone: customer.phone, email: customer.email }, utm: card.utm_source });
  const { onCardEvent } = await import("./automations");
  await onCardEvent("card_issued", card, {});
  if (referredBy && template.settings.referral.trigger === "install") await completeReferral(card);
  if (customer.cpf) {
    const { claimUnmatched } = await import("./saipos");
    const { getSetting } = await import("./notify");
    const cfg = await getSetting<{ templateSlug?: string }>(companyId, "saipos");
    if (cfg?.templateSlug === template.slug) await claimUnmatched(companyId, card.id, customer.cpf).catch(() => {});
  }
  return (await loadCard({ id: created.id }, companyId))!;
}
