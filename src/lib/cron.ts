// Tarefas periódicas. Chamadas por /api/cron/<tarefa> (Vercel Cron, cron-job.org ou pg_cron).
// Rodam para todas as empresas ATIVAS, sempre com os dados de cada empresa separados.
import { expireClaims } from "./receipts";
import { db } from "./supabase";
import { deliver, getSetting } from "./notify";
import { CARD_SELECT, loadCard, runOperation, renderMessage, senderName, type FullCard } from "./cards";
import { onCardEvent, runSteps, type Automation } from "./automations";
import { sendCampaign } from "./campaigns";
import { syncSaiposCron } from "./saipos";
import { pruneUnlinkedItems, syncSaiposItems } from "./saipos-items";

const SP_TZ = "America/Sao_Paulo";
const spDate = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: SP_TZ }).format(d); // YYYY-MM-DD

async function activeCompanyIds(): Promise<string[]> {
  const { data } = await db().from("companies").select("id").eq("status", "active");
  return (data ?? []).map((c) => c.id as string);
}

/** A cada 5 min: jobs atrasados, campanhas agendadas, início/fim de promoções. */
export async function runFrequent() {
  const now = new Date().toISOString();
  const out = { jobs: 0, campaigns: 0, promotions: 0 };
  const active = new Set(await activeCompanyIds());

  const { data: jobs } = await db().from("scheduled_jobs").select("*").is("done_at", null).lte("run_at", now).limit(200);
  for (const j of jobs ?? []) {
    if (!active.has(j.company_id)) continue; // empresa bloqueada: o job espera
    const { data: claimed } = await db().from("scheduled_jobs").update({ done_at: new Date().toISOString() }).eq("id", j.id).is("done_at", null).select("id");
    if (!claimed?.length) continue;
    try {
      const job = j.job as Record<string, any>;
      if (job.type === "push") {
        const c = await loadCard({ id: job.cardId }, j.company_id);
        if (c) await deliver({ companyId: c.company_id, cardId: c.id }, "push", { title: senderName(c), body: job.body, url: `/card/${c.access_token}` }, job.origin);
      }
      if (job.type === "automation") {
        const { data: a } = await db().from("automations").select("*").eq("id", job.automationId).eq("company_id", j.company_id).maybeSingle();
        if (a && a.status === "active") await runSteps(a.id, job.cardId, (a as Automation).steps, job.step, job.extra ?? {});
      }
      out.jobs++;
    } catch (e) {
      await db().from("scheduled_jobs").update({ error: (e as Error).message }).eq("id", j.id);
    }
  }

  const { data: camps } = await db().from("push_campaigns").select("id, company_id").eq("status", "scheduled").lte("scheduled_at", now);
  for (const c of camps ?? []) { if (!active.has(c.company_id)) continue; await sendCampaign(c.id); out.campaigns++; }

  // promoções: avisos de início e fim
  const { data: promos } = await db().from("promotions").select("*").eq("active", true);
  for (const p of promos ?? []) {
    if (!active.has(p.company_id)) continue;
    const started = new Date(p.starts_at) <= new Date(), ended = new Date(p.ends_at) <= new Date();
    const which = !p.start_pushed && started && !ended && p.push_on_start ? "start" : !p.end_pushed && ended && p.push_on_end ? "end" : null;
    if (!which) continue;
    await db().from("promotions").update(which === "start" ? { start_pushed: true } : { end_pushed: true }).eq("id", p.id);
    let q = db().from("customer_cards").select(CARD_SELECT).eq("company_id", p.company_id).eq("status", "active");
    if (p.template_ids?.length) q = q.in("template_id", p.template_ids);
    const { data: cards } = await q.limit(50000);
    for (const c of (cards ?? []) as FullCard[])
      await deliver({ companyId: c.company_id, cardId: c.id }, "push", { title: p.name, body: renderMessage(which === "start" ? p.push_on_start : p.push_on_end, c), url: `/card/${c.access_token}` }, `promotion:${p.id}`);
    out.promotions++;
  }
  return out;
}

/** Diária (ex.: 9h): expiração, e para cada empresa: aniversários, inatividade, pontos a vencer. */
export async function runDaily() {
  const out = { companies: 0, birthdays: 0, inactivity: 0, expiring: 0, expiredCards: 0 };
  const { data: expired } = await db().rpc("expire_point_lots");
  out.expiredCards = Number(expired ?? 0);
  const today = new Date();

  for (const companyId of await activeCompanyIds()) {
    out.companies++;
    try { await pruneUnlinkedItems(companyId); } catch (e) { console.error("itens", companyId, e); }

    // aniversário — bônus no dia e push X dias antes (auto_pushes.days_param)
    const { data: bdayRules } = await db().from("auto_pushes").select("*").eq("company_id", companyId).eq("kind", "birthday").eq("active", true);
    const { data: bdayAutos } = await db().from("automations").select("*").eq("company_id", companyId).eq("status", "active").eq("trigger->>type", "birthday");
    const offsets = new Set<number>([0, ...(bdayRules ?? []).map((r) => r.days_param ?? 0)]);
    const { data: custs } = await db().from("customers").select("id, birth_date").eq("company_id", companyId).not("birth_date", "is", null).eq("blocked", false);
    for (const off of Array.from(offsets)) {
      const target = spDate(new Date(today.getTime() + off * 86400000)).slice(5); // MM-DD
      const ids = (custs ?? []).filter((c) => String(c.birth_date).slice(5) === target).map((c) => c.id);
      if (!ids.length) continue;
      const { data: cards } = await db().from("customer_cards").select("id").eq("company_id", companyId).in("customer_id", ids).eq("status", "active");
      for (const { id } of cards ?? []) {
        const c = await loadCard({ id }, companyId);
        if (!c) continue;
        if (off === 0) {
          const year = spDate(today).slice(0, 4);
          const { count } = await db().from("transactions").select("id", { count: "exact", head: true }).eq("card_id", id).eq("kind", "birthday").gte("created_at", `${year}-01-01`);
          if (!count && c.template.settings.birthdayBonus > 0)
            await runOperation(id, { op: "bonus", amount: c.template.settings.birthdayBonus, reason: "birthday" }, { companyId, source: "system" }).catch(() => {});
        }
        for (const r of (bdayRules ?? []).filter((r) => (r.days_param ?? 0) === off)) {
          if (r.template_ids?.length && !r.template_ids.includes(c.template_id)) continue;
          await deliver({ companyId, cardId: id }, "push", { title: "Feliz aniversário! 🎉", body: renderMessage(r.message, c), url: `/card/${c.access_token}` }, "auto:birthday");
        }
        if (off === 0) {
          for (const a of (bdayAutos ?? []) as Automation[]) await runSteps(a.id, id, a.steps, 0);
          out.birthdays++;
        }
      }
    }

    // inatividade: cartões cuja última atividade caiu exatamente há N dias
    const { data: inactRules } = await db().from("auto_pushes").select("*").eq("company_id", companyId).eq("kind", "inactivity").eq("active", true);
    const { data: inactAutos } = await db().from("automations").select("*").eq("company_id", companyId).eq("status", "active").eq("trigger->>type", "inactivity");
    const dayList = new Set<number>([...(inactRules ?? []).map((r) => r.days_param ?? 30), ...((inactAutos ?? []) as Automation[]).map((a) => a.trigger.days ?? 30)]);
    for (const days of Array.from(dayList)) {
      const start = new Date(today.getTime() - (days + 1) * 86400000).toISOString();
      const end = new Date(today.getTime() - days * 86400000).toISOString();
      const { data: cards } = await db().from("customer_cards").select("id").eq("company_id", companyId).eq("status", "active").gte("last_activity_at", start).lt("last_activity_at", end);
      for (const { id } of cards ?? []) {
        const c = await loadCard({ id }, companyId);
        if (!c) continue;
        for (const r of (inactRules ?? []).filter((r) => (r.days_param ?? 30) === days)) {
          if (r.template_ids?.length && !r.template_ids.includes(c.template_id)) continue;
          await deliver({ companyId, cardId: id }, "push", { title: "Saudade de você", body: renderMessage(r.message, c), url: `/card/${c.access_token}` }, "auto:inactivity");
        }
        for (const a of ((inactAutos ?? []) as Automation[]).filter((a) => (a.trigger.days ?? 30) === days)) await runSteps(a.id, id, a.steps, 0);
        out.inactivity++;
      }
    }
  }

  // pontos vencendo em 7 dias (aviso único por lote) — loadCard traz a empresa de cada cartão
  const in7 = new Date(today.getTime() + 7 * 86400000);
  const { data: lots } = await db().from("point_lots").select("card_id, remaining")
    .gt("remaining", 0).gte("expires_at", new Date(in7.getTime() - 86400000).toISOString()).lt("expires_at", in7.toISOString());
  const byCard = new Set((lots ?? []).map((l) => l.card_id as string));
  for (const id of Array.from(byCard)) {
    const c = await loadCard({ id });
    if (c && c.company.status === "active") { await onCardEvent("expiring", c, {}); out.expiring++; }
  }
  return out;
}

/** Saipos: busca as vendas alteradas desde a última execução, em fatias que cabem no tempo da chamada.
 *  Empresas que não couberem nesta execução ficam para a próxima (as mais atrasadas primeiro). */
export async function runSaipos() {
  const deadline = Date.now() + 22000;
  const results: Record<string, unknown> = {};
  const ids = await activeCompanyIds();
  const { data: sync } = await db().from("saipos_sync").select("company_id, last_run_at").in("company_id", ids);
  const last = new Map<string, string>();
  for (const r of sync ?? []) if (!last.has(r.company_id) || r.last_run_at > last.get(r.company_id)!) last.set(r.company_id, r.last_run_at);
  ids.sort((a, b) => (last.get(a) ?? "").localeCompare(last.get(b) ?? ""));
  for (const companyId of ids) {
    if (Date.now() + 9000 > deadline) { results[companyId] = { deferred: true }; continue; }
    try {
      results[companyId] = await syncSaiposCron(companyId, deadline);
      // itens consumidos: com o tempo que sobrar (as vendas e o crédito vêm primeiro)
      if (Date.now() + 10000 < deadline) {
        try { (results[companyId] as Record<string, unknown>).items = await syncSaiposItems(companyId, deadline); }
        catch (e) { (results[companyId] as Record<string, unknown>).items = { error: (e as Error).message }; }
      }
    } catch (e) {
      results[companyId] = { error: (e as Error).message }; // erro de uma empresa não para as outras
    }
    try { await expireClaims(companyId); } catch (e) { console.error("expireClaims", companyId, e); }
  }
  return results;
}
