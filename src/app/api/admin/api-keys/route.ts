import { createHash, randomBytes } from "crypto";
import { requireManager, route } from "@/lib/auth";
import { API_KEY_PREFIX } from "@/lib/apikey";
import { db } from "@/lib/supabase";
import { fail, json } from "@/lib/util";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const m = await requireManager("manage_settings");
  const { data } = await db().from("api_keys").select("id, name, prefix, last_used_at, revoked, created_at").eq("company_id", m.company_id).order("created_at", { ascending: false });
  return json({ rows: data ?? [] });
});

export const POST = route(async (req: Request) => {
  const m = await requireManager("manage_settings");
  const { name } = await req.json();
  if (!String(name ?? "").trim()) return fail("Dê um nome à chave");
  const key = API_KEY_PREFIX + randomBytes(24).toString("base64url");
  await db().from("api_keys").insert({ company_id: m.company_id, name: String(name).slice(0, 60), prefix: key.slice(0, 10), key_hash: createHash("sha256").update(key).digest("hex") });
  return json({ key }); // exibida uma única vez
});

export const DELETE = route(async (req: Request) => {
  const m = await requireManager("manage_settings");
  const id = new URL(req.url).searchParams.get("id");
  await db().from("api_keys").update({ revoked: true }).eq("id", id).eq("company_id", m.company_id);
  return json({ ok: true });
});
