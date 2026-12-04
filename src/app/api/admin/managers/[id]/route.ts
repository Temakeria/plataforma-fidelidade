import { requireManager, route, cleanPermissions } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { fail, json } from "@/lib/util";

export const PUT = route(async (req: Request, { params }: { params: { id: string } }) => {
  const me = await requireManager("manage_team");
  const b = await req.json();
  const { data: target } = await db().from("managers").select("role").eq("id", params.id).eq("company_id", me.company_id).maybeSingle();
  if (!target) return fail("Não encontrado", 404);
  if (target.role === "owner" && me.role !== "owner") return fail("Não é possível alterar o dono.", 403);
  if (target.role === "admin" && me.role !== "owner" && me.role !== "admin") return fail("Só administradores alteram administradores.", 403);
  const self = params.id === me.id;

  const patch: Record<string, unknown> = {};
  for (const k of ["full_name", "phone", "notes"]) if (k in b) patch[k] = b[k] === "" ? null : b[k];
  if (!self) {
    if ("kiosk" in b) patch.kiosk = !!b.kiosk;
    if ("active" in b) patch.active = !!b.active;
    if ("store_id" in b) {
      if (b.store_id) {
        const { data: st } = await db().from("stores").select("id").eq("id", b.store_id).eq("company_id", me.company_id).maybeSingle();
        if (!st) return fail("Loja inválida.");
      }
      patch.store_id = b.store_id || null;
    }
    if ("permissions" in b) {
      const p = cleanPermissions(me, b.permissions);
      if (typeof p === "string") return fail(p, 403);
      patch.permissions = p;
    }
    if (b.role && ["admin", "manager", "cashier"].includes(b.role) && target.role !== "owner") {
      if (b.role === "admin" && me.role !== "owner" && me.role !== "admin") return fail("Só administradores criam administradores.", 403);
      patch.role = b.role;
    }
  } else if (["role", "permissions", "active", "store_id", "kiosk"].some((k) => k in b)) {
    return fail("Você não pode alterar o próprio acesso. Peça a outro administrador.", 403);
  }

  await db().from("managers").update(patch).eq("id", params.id).eq("company_id", me.company_id);
  if (b.password) {
    if (String(b.password).length < 8) return fail("A senha precisa de pelo menos 8 caracteres.");
    const { error } = await db().auth.admin.updateUserById(params.id, { password: b.password });
    if (error) return fail(error.message);
  }
  return json({ ok: true });
});
