// Nome, logo e cores da empresa do usuário.
import { requireManager, route } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { validHex } from "@/lib/brand";
import { fail, json } from "@/lib/util";

export const dynamic = "force-dynamic";

const okUrl = (v: unknown) => v === "" || (typeof v === "string" && /^https:\/\/|^\/[^/]/.test(v) && v.length < 600);

export const GET = route(async () => {
  const m = await requireManager();
  const { data } = await db().from("companies").select("id, name, slug, brand").eq("id", m.company_id).single();
  return json({ company: data });
});

export const PUT = route(async (req: Request) => {
  const m = await requireManager("manage_settings");
  const b = await req.json();
  const name = String(b.name ?? "").trim().slice(0, 80);
  if (!name) return fail("Informe o nome da empresa.");
  const brand: Record<string, string> = {};
  for (const k of ["accent", "dark", "light"]) {
    const v = b.brand?.[k];
    if (v) { if (!validHex(v)) return fail("Use cores no formato #RRGGBB."); brand[k] = v; }
  }
  for (const k of ["logoUrl", "logoDarkUrl", "iconUrl"]) {
    const v = b.brand?.[k] ?? "";
    if (!okUrl(v)) return fail("Endereço de imagem inválido.");
    if (v) brand[k] = v;
  }
  await db().from("companies").update({ name, brand }).eq("id", m.company_id);
  return json({ ok: true });
});
