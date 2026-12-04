import { requireManager, route, tenantDb } from "@/lib/auth";
import { json, onlyDigits } from "@/lib/util";

export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const m = await requireManager("view_customers");
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const page = Math.max(Number(url.searchParams.get("page") ?? 0), 0);
  const template = url.searchParams.get("template");
  const size = 50;

  let query = tenantDb().from("customer_cards")
    .select("id, code, status, balance, stamps, rewards_available, visits_left, tier_index, total_spent, utm_source, last_activity_at, created_at, template:card_templates(id, name, type, settings), customer:customers!inner(id, full_name, cpf, phone, email, birth_date, blocked)", { count: "exact" })
    .eq("company_id", m.company_id)
    .order("created_at", { ascending: false }).range(page * size, page * size + size - 1);
  if (template) query = query.eq("template_id", template);
  if (q) {
    const d = onlyDigits(q);
    if (d.length >= 4) query = query.or(`cpf.like.%${d}%,phone.like.%${d}%`, { referencedTable: "customers" });
    else if (/^[A-Z0-9]{6,}$/i.test(q)) query = query.eq("code", q.toUpperCase());
    else query = query.ilike("customers.full_name", `%${q.replace(/[%,()]/g, " ")}%`);
  }
  const { data, count, error } = await query;
  if (error) throw error;
  return json({ rows: data, total: count ?? 0, page, size });
});
