import { requireManager, route } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { json } from "@/lib/util";

export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const m = await requireManager("view_reports");
  const store = m.store_id ?? new URL(req.url).searchParams.get("store");
  let q = db().from("feedback").select("*, store:stores(name), card:customer_cards(id, customer:customers(full_name, phone))").eq("company_id", m.company_id).order("created_at", { ascending: false }).limit(300);
  if (store) q = q.eq("store_id", store);
  const { data } = await q;
  return json({ rows: data ?? [] });
});
