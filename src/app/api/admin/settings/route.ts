import { requireManager, route } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { fail, json } from "@/lib/util";

export const dynamic = "force-dynamic";

const KEYS = ["smtp", "twilio", "whatsapp", "telegram", "saipos", "feedback"] as const;
const SECRET = /pass|token|secret|authToken|accessToken|clientToken/i;
const MASK = "••••••••";

export const GET = route(async () => {
  const m = await requireManager("manage_settings");
  const { data } = await db().from("settings").select("key, value").eq("company_id", m.company_id).in("key", KEYS as unknown as string[]);
  const out: Record<string, Record<string, unknown>> = {};
  for (const r of data ?? []) {
    out[r.key] = Object.fromEntries(Object.entries(r.value as Record<string, unknown>).map(([k, v]) => [k, SECRET.test(k) && v ? MASK : v]));
  }
  return json({ settings: out, vapidConfigured: !!process.env.VAPID_PRIVATE_KEY, cronConfigured: !!process.env.CRON_SECRET });
});

export const PUT = route(async (req: Request) => {
  const m = await requireManager("manage_settings");
  const b = await req.json();
  if (!KEYS.includes(b.key)) return fail("Chave inválida");
  const { data: cur } = await db().from("settings").select("value").eq("company_id", m.company_id).eq("key", b.key).maybeSingle();
  const prev = (cur?.value ?? {}) as Record<string, unknown>;
  const value: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(b.value ?? {})) value[k] = v === MASK ? prev[k] : v; // mantém segredo se não mudou
  await db().from("settings").upsert({ company_id: m.company_id, key: b.key, value, updated_at: new Date().toISOString() });
  return json({ ok: true });
});
