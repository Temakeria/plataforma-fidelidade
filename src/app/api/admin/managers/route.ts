import { requireManager, route, PERMISSIONS, cleanPermissions } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { fail, json, appUrl } from "@/lib/util";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const m = await requireManager("manage_team");
  const { data } = await db().from("managers").select("*, store:stores(name)").eq("company_id", m.company_id).order("full_name");
  return json({ rows: data ?? [], permissions: PERMISSIONS });
});

export const POST = route(async (req: Request) => {
  const me = await requireManager("manage_team");
  const b = await req.json();
  const email = String(b.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("E-mail inválido");
  if (!String(b.full_name ?? "").trim()) return fail("Informe o nome");
  const role = ["admin", "manager", "cashier"].includes(b.role) ? b.role : "cashier";
  if (role === "admin" && me.role !== "owner" && me.role !== "admin") return fail("Só administradores criam administradores.", 403);
  const permissions = cleanPermissions(me, b.permissions);
  if (typeof permissions === "string") return fail(permissions, 403);
  if (b.store_id) {
    const { data: st } = await db().from("stores").select("id").eq("id", b.store_id).eq("company_id", me.company_id).maybeSingle();
    if (!st) return fail("Loja inválida.");
  }

  let userId: string;
  if (b.password) {
    if (String(b.password).length < 8) return fail("A senha precisa de pelo menos 8 caracteres.");
    const { data, error } = await db().auth.admin.createUser({ email, password: b.password, email_confirm: true });
    if (error) return fail(/already|registered|exists/i.test(error.message) ? "Este e-mail já tem login na plataforma. Use outro e-mail." : error.message);
    userId = data.user.id;
  } else {
    const { data, error } = await db().auth.admin.inviteUserByEmail(email, { redirectTo: `${appUrl()}/login` });
    if (error) return fail(/already|registered|exists/i.test(error.message) ? "Este e-mail já tem login na plataforma. Use outro e-mail." : error.message);
    userId = data.user.id;
  }
  const { data, error } = await db().from("managers").insert({
    id: userId, company_id: me.company_id, email, full_name: String(b.full_name).trim(), phone: b.phone || null, role,
    store_id: b.store_id || null, permissions, kiosk: !!b.kiosk, notes: b.notes || null,
  }).select("*").single();
  if (error) {
    await db().auth.admin.deleteUser(userId).catch(() => {});
    return fail(error.message);
  }
  return json({ row: data });
});
