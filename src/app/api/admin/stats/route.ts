import { requireManager, route } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { json } from "@/lib/util";

export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const m = await requireManager("view_reports");
  const url = new URL(req.url);
  const days = Math.min(Math.max(Number(url.searchParams.get("days") ?? 30), 1), 365);
  const store = m.store_id ?? (url.searchParams.get("store") || null);
  const to = new Date(), from = new Date(to.getTime() - (days - 1) * 86400000);
  from.setHours(0, 0, 0, 0);
  const { data, error } = await db().rpc("dashboard_stats", { p_company: m.company_id, p_from: from.toISOString(), p_to: to.toISOString(), p_store: store });
  if (error) throw error;
  const { data: msgs } = await db().from("message_log").select("status").eq("company_id", m.company_id).gte("created_at", from.toISOString()).limit(100000);
  const sent = (msgs ?? []).filter((x) => x.status === "sent").length;
  const { data: fb } = await db().from("feedback").select("rating").eq("company_id", m.company_id).gte("created_at", from.toISOString());
  const avg = fb?.length ? fb.reduce((a, f) => a + f.rating, 0) / fb.length : null;
  return json({ ...data, messages_sent: sent, feedback_count: fb?.length ?? 0, feedback_avg: avg, days });
});
