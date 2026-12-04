// CRUD do painel. Roda com o LOGIN do usuário (tenantDb): o banco só devolve e só
// aceita linhas da empresa dele, conforme o papel (RLS). O filtro por company_id
// aqui é uma segunda trava.
import { requireManager, route, tenantDb } from "@/lib/auth";
import { TABLES, pickWritable } from "@/lib/crud";
import { fail, json } from "@/lib/util";

export const dynamic = "force-dynamic";

export const GET = route(async (req: Request, { params }: { params: { table: string } }) => {
  const cfg = TABLES[params.table];
  if (!cfg) return fail("Tabela inválida", 404);
  const m = await requireManager(cfg.readPerm ?? cfg.perm);
  const url = new URL(req.url);
  let q = tenantDb().from(params.table).select(cfg.select ?? "*").eq("company_id", m.company_id)
    .order(cfg.order.col, { ascending: cfg.order.asc }).limit(500);
  const id = url.searchParams.get("id");
  if (id) q = q.eq("id", id);
  const tpl = url.searchParams.get("template_id");
  if (tpl && params.table === "utm_links") q = q.eq("template_id", tpl);
  const { data, error } = await q;
  if (error) throw error;
  return json({ rows: data });
});

export const POST = route(async (req: Request, { params }: { params: { table: string } }) => {
  const cfg = TABLES[params.table];
  if (!cfg) return fail("Tabela inválida", 404);
  const m = await requireManager(cfg.perm);
  let row = pickWritable(cfg, await req.json());
  try { if (cfg.prepare) row = await cfg.prepare(row, true, m.company_id); } catch (e) { return fail((e as Error).message); }
  const { data, error } = await tenantDb().from(params.table).insert({ ...row, company_id: m.company_id }).select("*").single();
  if (error) {
    if (error.code === "23505") return fail("Já existe um registro com esses dados.");
    if (error.code === "23503") return fail("Referência inválida.");
    throw error;
  }
  return json({ row: data });
});
