import { requireManager, route } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { fail } from "@/lib/util";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function csv(rows: Record<string, unknown>[]) {
  if (!rows.length) return "﻿";
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    let s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s; // evita injeção de fórmula no Excel
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [cols.join(";"), ...rows.map((r) => cols.map((c) => esc(r[c])).join(";"))].join("\n");
}

const money = (c: unknown) => (Number(c ?? 0) / 100).toFixed(2).replace(".", ",");

async function all(companyId: string, table: string, select: string, apply?: (q: any) => any) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db().from(table).select(select).eq("company_id", companyId).range(from, from + 999);
    if (apply) q = apply(q);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000 || out.length >= 200000) break;
  }
  return out;
}

export const GET = route(async (req: Request) => {
  const m = await requireManager("export_data");
  const url = new URL(req.url);
  const type = url.searchParams.get("type");
  const from = url.searchParams.get("from"), to = url.searchParams.get("to");
  let rows: Record<string, unknown>[] = [];

  if (type === "customers") {
    const data = await all(m.company_id, "customer_cards", "code, status, balance, stamps, rewards_available, visits_left, tier_index, total_spent, utm_source, created_at, last_activity_at, template:card_templates(name, type), customer:customers(full_name, cpf, phone, email, birth_date, consent_marketing)");
    rows = data.map((r) => ({
      nome: r.customer?.full_name, cpf: r.customer?.cpf, celular: r.customer?.phone, email: r.customer?.email, nascimento: r.customer?.birth_date,
      aceita_ofertas: r.customer?.consent_marketing ? "sim" : "não", cartao: r.template?.name, codigo: r.code, status: r.status,
      saldo: ["cashback", "gift"].includes(r.template?.type) ? money(r.balance) : r.balance, selos: r.stamps, premios: r.rewards_available,
      visitas: r.visits_left, gasto_total: money(r.total_spent), origem: r.utm_source, cadastro: r.created_at, ultima_visita: r.last_activity_at,
    }));
  } else if (type === "transactions") {
    const data = await all(m.company_id, "transactions", "created_at, kind, source, purchase_amount, balance_delta, stamps_delta, visits_delta, external_ref, meta, store:stores(name), manager:managers(full_name), card:customer_cards(code, customer:customers(full_name), template:card_templates(name, type))",
      (q) => { q = q.order("created_at", { ascending: false }); if (from) q = q.gte("created_at", from); if (to) q = q.lte("created_at", to + "T23:59:59"); return q; });
    rows = data.map((t) => ({
      data: t.created_at, tipo: t.kind, origem: t.source, loja: t.store?.name, operador: t.manager?.full_name,
      cliente: t.card?.customer?.full_name, cartao: t.card?.template?.name, codigo: t.card?.code,
      valor_compra: t.purchase_amount != null ? money(t.purchase_amount) : "",
      saldo: ["cashback", "gift"].includes(t.card?.template?.type) ? money(t.balance_delta) : t.balance_delta,
      selos: t.stamps_delta, visitas: t.visits_delta, ref_externa: t.external_ref, obs: (t.meta as any)?.note ?? "",
    }));
  } else if (type === "feedback") {
    const data = await all(m.company_id, "feedback", "created_at, rating, comment, alerted, store:stores(name), card:customer_cards(customer:customers(full_name, phone))");
    rows = data.map((f) => ({ data: f.created_at, nota: f.rating, comentario: f.comment, loja: f.store?.name, cliente: f.card?.customer?.full_name, celular: f.card?.customer?.phone }));
  } else return fail("Tipo inválido");

  return new Response(csv(rows), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${m.company.slug}-${type}-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
});
