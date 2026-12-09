import { requireManager, route } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { syncSaipos, syncSaiposDay } from "@/lib/saipos";
import { fail, json } from "@/lib/util";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = route(async () => {
  const m = await requireManager("manage_settings");
  const [{ data: sync }, { data: unmatched, count }] = await Promise.all([
    db().from("saipos_sync").select("last_shift_date, last_run_at, last_result, store:stores(name)").eq("company_id", m.company_id).order("last_run_at", { ascending: false }).limit(1),
    db().from("saipos_unmatched").select("*, store:stores(name)", { count: "exact" }).eq("company_id", m.company_id).order("created_at", { ascending: false }).limit(50),
  ]);
  return json({ last: sync?.[0] ?? null, unmatched: unmatched ?? [], unmatchedCount: count ?? 0 });
});

/** Sincroniza um dia manualmente, ou testa com um JSON colado (campo sales). */
export const POST = route(async (req: Request) => {
  const m = await requireManager("manage_settings");
  const b = await req.json();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.date ?? ""))) return fail("Data inválida (AAAA-MM-DD).");
  try {
    if (Array.isArray(b.sales)) return json({ result: await syncSaipos(m.company_id, b.date, b.sales), nextOffset: null });
    const offset = Number.isInteger(b.offset) && b.offset >= 0 ? b.offset : 0;
    return json(await syncSaiposDay(m.company_id, b.date, offset)); // { result, nextOffset }: o painel chama de novo até nextOffset = null
  } catch (e) {
    // Mostra o motivo real (token inválido, cartão não escolhido, Saipos fora do ar…)
    const msg = e instanceof Error ? e.message : String(e);
    console.error("saipos sync", msg);
    const friendly = /Saipos 40[13]/.test(msg) ? `Token recusado pela Saipos. ${msg}`
      : /Saipos (429|5\d\d)/.test(msg) ? "A Saipos está sobrecarregada agora e não respondeu. Tente de novo em alguns minutos (a sincronização automática também tenta sozinha)."
      : /timeout|aborted/i.test(msg) ? "A Saipos demorou demais para responder. Tente de novo."
      : /fetch failed|ENOTFOUND|ECONNREFUSED/i.test(msg) ? "Não consegui conectar na Saipos."
      : msg;
    return fail(friendly, 502);
  }
});
