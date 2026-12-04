// Modo totem: o próprio cliente digita o celular num tablet do balcão e ganha
// a visita (selo ou pontos por visita). Uma vez a cada 4 horas por cartão.
import { requireManager, route } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { CARD_SELECT, runOperation, type FullCard } from "@/lib/cards";
import { passViewOf } from "@/lib/view";
import { fail, json, normalizePhone } from "@/lib/util";

export const POST = route(async (req: Request) => {
  const m = await requireManager("scan");
  if (!m.kiosk) return fail("Este login não está em modo totem.", 403);
  const companyId = m.company_id;
  const b = await req.json();
  const phone = normalizePhone(String(b?.phone ?? ""));
  if (phone.length < 12) return fail("Celular inválido.");
  const { data: cust } = await db().from("customers").select("id").eq("company_id", companyId).eq("phone", phone).maybeSingle();
  if (!cust) return fail("Celular não cadastrado. Escaneie o QR do balcão para criar seu cartão.", 404);
  const { data: cards } = await db().from("customer_cards").select(CARD_SELECT)
    .eq("company_id", companyId).eq("customer_id", cust.id).eq("status", "active");
  const eligible = ((cards ?? []) as FullCard[]).filter((c) =>
    !c.template.settings.requirePurchaseAmount &&
    (c.template.type === "stamps" || (c.template.type === "rewards" && (c.template.settings as any).earnMode === "visit")));
  if (!eligible.length) return fail("Nenhum cartão elegível para o totem. Fale com o caixa.");

  const results = [];
  const since = new Date(Date.now() - 4 * 3600000).toISOString();
  for (const c of eligible) {
    const { count } = await db().from("transactions").select("id", { count: "exact", head: true }).eq("card_id", c.id).eq("kind", "purchase").gte("created_at", since);
    if (count) { results.push({ name: c.template.name, message: "Visita de hoje já registrada." }); continue; }
    const r = await runOperation(c.id, { op: "purchase", amount: 0 }, { companyId, source: "scanner", storeId: m.store_id, managerId: m.id, note: "totem" });
    results.push({ name: c.template.name, message: r.message, view: passViewOf(r.card) });
  }
  return json({ results });
});
