import { requireManager, route, can } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { json } from "@/lib/util";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const m = await requireManager("scan");
  let q = db().from("stores").select("id, name").eq("company_id", m.company_id).eq("active", true).order("name");
  if (m.store_id) q = q.eq("id", m.store_id);
  const { data: stores } = await q;
  return json({
    manager: { name: m.full_name, role: m.role, storeId: m.store_id, kiosk: m.kiosk, canAdjust: can(m, "adjust_balance") },
    company: { name: m.company.name, brand: m.company.brand },
    stores: stores ?? [],
  });
});
