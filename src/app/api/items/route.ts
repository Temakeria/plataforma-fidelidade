// Produtos mais pedidos pelos clientes do programa (itens da Saipos).
import { requireManager, route } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { fail, json } from "@/lib/util";

export const dynamic = "force-dynamic";

const day = (v: string | null, fallback: Date) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fallback.toISOString().slice(0, 10));

export const GET = route(async (req: Request) => {
  const m = await requireManager("view_reports");
  const u = new URL(req.url);
  const from = day(u.searchParams.get("from"), new Date(Date.now() - 30 * 86400000));
  const to = day(u.searchParams.get("to"), new Date());
  if (from > to) return fail("A data inicial é depois da final.");
  const store = u.searchParams.get("store") || null;
  const limit = Math.min(500, Math.max(1, Number(u.searchParams.get("limit")) || 50));
  const { data, error } = await db().rpc("top_sale_items", {
    p_company: m.company_id, p_from: `${from}T00:00:00-03:00`, p_to: new Date(new Date(`${to}T00:00:00-03:00`).getTime() + 86400000).toISOString(),
    p_store: store, p_limit: limit,
  });
  if (error) return fail(error.message);
  const rows = (data ?? []) as { item_key: string; name: string; quantity: number; revenue: number; customers: number; orders: number }[];

  if (u.searchParams.get("format") === "csv") {
    const esc = (s: unknown) => { let v = String(s ?? ""); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[";\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
    const body = "\uFEFF" + ["produto;quantidade;valor;clientes;vendas", ...rows.map((r) =>
      [esc(r.name), String(r.quantity).replace(".", ","), (Number(r.revenue) / 100).toFixed(2).replace(".", ","), r.customers, r.orders].join(";"))].join("\n");
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="produtos-${from}-a-${to}.csv"` } });
  }

  const { data: st } = await db().from("settings").select("value").eq("company_id", m.company_id).eq("key", "saipos_items_state").maybeSingle();
  const back = (st?.value as { back?: { date?: string; done?: boolean } } | null)?.back;
  return json({ from, to, rows, sync: st ? { started: true, history: back?.done ? "done" : back?.date ?? null } : { started: false } });
});
