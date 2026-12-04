// Bloquear/reativar e editar dados comerciais de uma empresa.
import { requirePlatformAdmin, route } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { fail, json, slugify } from "@/lib/util";

export const PUT = route(async (req: Request, { params }: { params: { id: string } }) => {
  await requirePlatformAdmin();
  const b = await req.json();
  const patch: Record<string, unknown> = {};
  if (typeof b.name === "string" && b.name.trim()) patch.name = b.name.trim().slice(0, 80);
  if (typeof b.plan === "string") patch.plan = b.plan || null;
  if (typeof b.notes === "string") patch.notes = b.notes || null;
  if (typeof b.slug === "string") {
    const slug = slugify(b.slug).slice(0, 40);
    if (slug.length < 2) return fail("Endereço inválido.");
    patch.slug = slug;
  }
  if (b.status === "blocked") { patch.status = "blocked"; patch.blocked_at = new Date().toISOString(); patch.blocked_reason = String(b.reason ?? "").slice(0, 200) || null; }
  if (b.status === "active") { patch.status = "active"; patch.blocked_at = null; patch.blocked_reason = null; }
  const { data, error } = await db().from("companies").update(patch).eq("id", params.id).select("id").maybeSingle();
  if (error) return fail(error.code === "23505" ? "Já existe uma empresa com este endereço." : error.message);
  if (!data) return fail("Não encontrada", 404);
  return json({ ok: true });
});
