import { requireManager, route, tenantDb } from "@/lib/auth";
import { TABLES, pickWritable } from "@/lib/crud";
import { fail, json } from "@/lib/util";

export const PUT = route(async (req: Request, { params }: { params: { table: string; id: string } }) => {
  const cfg = TABLES[params.table];
  if (!cfg) return fail("Tabela inválida", 404);
  const m = await requireManager(cfg.perm);
  let row = pickWritable(cfg, await req.json());
  try { if (cfg.prepare) row = await cfg.prepare(row, false, m.company_id); } catch (e) { return fail((e as Error).message); }
  const { data, error } = await tenantDb().from(params.table).update(row)
    .eq("id", params.id).eq("company_id", m.company_id).select("*").maybeSingle();
  if (error) {
    if (error.code === "23505") return fail("Já existe um registro com esses dados.");
    if (error.code === "23503") return fail("Referência inválida.");
    throw error;
  }
  if (!data) return fail("Não encontrado", 404);
  return json({ row: data });
});

export const DELETE = route(async (_: Request, { params }: { params: { table: string; id: string } }) => {
  const cfg = TABLES[params.table];
  if (!cfg) return fail("Tabela inválida", 404);
  const m = await requireManager(cfg.perm);
  const t = tenantDb();
  // modelos com cartões emitidos são arquivados, nunca apagados
  if (params.table === "card_templates") {
    const { count } = await t.from("customer_cards").select("id", { count: "exact", head: true }).eq("template_id", params.id);
    const { data: own } = await t.from("card_templates").select("issued_count").eq("id", params.id).eq("company_id", m.company_id).maybeSingle();
    if (!own) return fail("Não encontrado", 404);
    if (count || own.issued_count) {
      await t.from("card_templates").update({ status: "archived" }).eq("id", params.id).eq("company_id", m.company_id);
      return json({ archived: true });
    }
  }
  if (params.table === "stores") {
    const { data } = await t.from("stores").update({ active: false }).eq("id", params.id).eq("company_id", m.company_id).select("id");
    return data?.length ? json({ archived: true }) : fail("Não encontrado", 404);
  }
  const { data, error } = await t.from(params.table).delete().eq("id", params.id).eq("company_id", m.company_id).select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("Não encontrado", 404);
  return json({ ok: true });
});
