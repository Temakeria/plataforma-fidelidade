// Auto-push e automações (gatilho -> filtros -> passos). Sempre da empresa do cartão.
import { db } from "./supabase";
import { deliver, type Channel } from "./notify";
import { loadCard, renderMessage, runOperation, senderName, type FullCard } from "./cards";

export const TRIGGERS = {
  card_issued: "Cartão emitido",
  purchase: "Compra registrada",
  points_reached: "Saldo de pontos atingido",
  reward_ready: "Prêmio de selos disponível",
  reward_used: "Prêmio resgatado",
  tier_up: "Subiu de nível",
  referral_completed: "Amigo indicado concluiu",
  birthday: "Aniversário",
  inactivity: "Sem visita há X dias",
} as const;
export type TriggerType = keyof typeof TRIGGERS;

export const AUTO_PUSH_KINDS = {
  welcome: { label: "Boas-vindas (ao instalar o cartão)", trigger: "card_issued" },
  after_visit: { label: "Após a visita (agradecimento / pedir avaliação)", trigger: "purchase" },
  reward_ready: { label: "Prêmio disponível", trigger: "reward_ready" },
  tier_up: { label: "Subiu de nível", trigger: "tier_up" },
  birthday: { label: "Aniversário", trigger: "birthday" },
  inactivity: { label: "Saudade (sem visita)", trigger: "inactivity" },
  expiring: { label: "Pontos perto de vencer", trigger: "expiring" },
} as const;

export interface Filter { field: "template" | "tier_index" | "balance_gte" | "balance_lte" | "utm" | "stamps_gte"; value: string }
export type Step =
  | { type: "wait"; minutes: number }
  | { type: "message"; channel: Channel; title?: string; text: string }
  | { type: "add_bonus"; amount: number }
  | { type: "condition"; filter: Filter };

export interface Automation {
  id: string; company_id: string; name: string; status: string;
  trigger: { type: TriggerType; threshold?: number; days?: number; oncePerCard?: boolean };
  filters: Filter[]; steps: Step[]; run_count: number;
}

export function matches(f: Filter, c: FullCard): boolean {
  switch (f.field) {
    case "template": return c.template_id === f.value;
    case "tier_index": return String(c.tier_index) === String(f.value);
    case "balance_gte": return Number(c.balance) >= Number(f.value);
    case "balance_lte": return Number(c.balance) <= Number(f.value);
    case "stamps_gte": return c.stamps >= Number(f.value);
    case "utm": return (c.utm_source ?? "") === f.value;
  }
}

async function sendAutoPush(kind: string, card: FullCard, extra: Record<string, string>) {
  const { data: rules } = await db().from("auto_pushes").select("*")
    .eq("company_id", card.company_id).eq("kind", kind).eq("active", true);
  for (const r of rules ?? []) {
    if (r.template_ids?.length && !r.template_ids.includes(card.template_id)) continue;
    const body = renderMessage(r.message, card, extra);
    if (r.delay_minutes > 0) {
      await db().from("scheduled_jobs").insert({
        company_id: card.company_id,
        run_at: new Date(Date.now() + r.delay_minutes * 60000).toISOString(),
        job: { type: "push", cardId: card.id, body, origin: `auto:${kind}` },
      });
    } else {
      await deliver({ companyId: card.company_id, cardId: card.id }, "push", { title: senderName(card), body, url: `/card/${card.access_token}` }, `auto:${kind}`);
    }
  }
}

/** Chamado em cada evento de cartão. */
export async function onCardEvent(trigger: TriggerType | "expiring", card: FullCard, data: Record<string, unknown>) {
  const extra = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)]));
  const kind = Object.entries(AUTO_PUSH_KINDS).find(([, v]) => v.trigger === trigger)?.[0];
  if (kind) await sendAutoPush(kind, card, extra).catch((e) => console.error("auto-push", e));
  if (trigger === "expiring") return;

  const { data: autos } = await db().from("automations").select("*")
    .eq("company_id", card.company_id).eq("status", "active").eq("trigger->>type", trigger);
  for (const a of (autos ?? []) as Automation[]) {
    if (trigger === "points_reached" && a.trigger.threshold != null && Number(card.balance) < a.trigger.threshold) continue;
    if (a.filters?.some((f) => !matches(f, card))) continue;
    const once = a.trigger.oncePerCard ?? trigger === "points_reached";
    if (once) {
      const { count } = await db().from("automation_runs").select("id", { count: "exact", head: true }).eq("automation_id", a.id).eq("card_id", card.id);
      if (count) continue;
    }
    await db().from("automation_runs").insert({ automation_id: a.id, card_id: card.id });
    await db().from("automations").update({ run_count: a.run_count + 1 }).eq("id", a.id);
    await runSteps(a.id, card.id, a.steps, 0, extra);
  }
}

export async function runSteps(automationId: string, cardId: string, steps: Step[], from: number, extra: Record<string, string> = {}) {
  for (let i = from; i < steps.length; i++) {
    const step = steps[i];
    const card = await loadCard({ id: cardId });
    if (!card || card.company.status !== "active") return;
    if (step.type === "wait") {
      await db().from("scheduled_jobs").insert({
        company_id: card.company_id,
        run_at: new Date(Date.now() + step.minutes * 60000).toISOString(),
        job: { type: "automation", automationId, cardId, step: i + 1, extra },
      });
      return;
    }
    if (step.type === "condition" && !matches(step.filter, card)) return;
    if (step.type === "message") {
      if (step.channel !== "push" && !card.customer.consent_marketing) continue; // LGPD: fora do push só com opt-in
      await deliver(
        { companyId: card.company_id, cardId, phone: card.customer.phone, email: card.customer.email },
        step.channel,
        { title: step.title || senderName(card), subject: step.title, body: renderMessage(step.text, card, extra), url: `/card/${card.access_token}` },
        `automation:${automationId}`,
      );
    }
    if (step.type === "add_bonus" && step.amount > 0)
      await runOperation(cardId, { op: "bonus", amount: step.amount, reason: "adjust" }, { companyId: card.company_id, source: "system", note: "automação" }).catch(() => {});
  }
}
