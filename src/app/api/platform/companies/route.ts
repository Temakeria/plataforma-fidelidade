// Administração da plataforma: listar e criar empresas. Só platform_admins.
// Aqui NÃO se acessa dado de cliente das empresas — apenas contagens.
import { requirePlatformAdmin, route } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { validHex } from "@/lib/brand";
import { fail, json, slugify, appUrl } from "@/lib/util";

export const dynamic = "force-dynamic";

const RESERVED = new Set(["admin", "api", "app", "card", "login", "plataforma", "scanner", "www", "suporte"]);

export const GET = route(async () => {
  await requirePlatformAdmin();
  const [{ data: companies }, { data: stats }] = await Promise.all([
    db().from("companies").select("id, name, slug, status, plan, notes, blocked_reason, blocked_at, created_at").order("created_at", { ascending: false }),
    db().rpc("platform_company_stats"),
  ]);
  const byId = new Map((stats ?? []).map((s: any) => [s.company_id, s]));
  return json({ rows: (companies ?? []).map((c) => ({ ...c, stats: byId.get(c.id) ?? null })) });
});

async function findAuthUserByEmail(email: string): Promise<string | null> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db().auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return null;
    const u = data.users.find((x) => x.email?.toLowerCase() === email);
    if (u) return u.id;
    if (data.users.length < 1000) return null;
  }
  return null;
}

export const POST = route(async (req: Request) => {
  await requirePlatformAdmin();
  const b = await req.json();
  const name = String(b.name ?? "").trim().slice(0, 80);
  if (!name) return fail("Informe o nome da empresa.");
  const slug = slugify(String(b.slug || name)).slice(0, 40).replace(/-+$/, "");
  if (slug.length < 2 || RESERVED.has(slug)) return fail("Escolha outro endereço (slug) para a empresa.");
  const { data: taken } = await db().from("companies").select("id").eq("slug", slug).maybeSingle();
  if (taken) return fail("Já existe uma empresa com este endereço.");

  const ownerName = String(b.owner_name ?? "").trim();
  const email = String(b.owner_email ?? "").trim().toLowerCase();
  if (!ownerName) return fail("Informe o nome do responsável.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("E-mail do responsável inválido.");
  const brand: Record<string, string> = {};
  for (const k of ["accent", "dark", "light"]) if (b.brand?.[k]) { if (!validHex(b.brand[k])) return fail("Cores no formato #RRGGBB."); brand[k] = b.brand[k]; }

  // login do responsável: novo, ou um login que ainda não pertence a nenhuma empresa
  let userId: string | null = null, created = false;
  if (b.owner_password) {
    if (String(b.owner_password).length < 8) return fail("A senha precisa de pelo menos 8 caracteres.");
    const { data, error } = await db().auth.admin.createUser({ email, password: b.owner_password, email_confirm: true });
    if (!error) { userId = data.user.id; created = true; }
    else if (!/already|registered|exists/i.test(error.message)) return fail(error.message);
  }
  if (!userId) userId = await findAuthUserByEmail(email);
  if (!userId) {
    const { data, error } = await db().auth.admin.inviteUserByEmail(email, { redirectTo: `${appUrl()}/login` });
    if (error) return fail(error.message);
    userId = data.user.id; created = true;
  }
  const { data: existing } = await db().from("managers").select("company_id").eq("id", userId).maybeSingle();
  if (existing) return fail("Este e-mail já é da equipe de outra empresa. Use outro e-mail para o responsável.");

  const { data: company, error } = await db().from("companies").insert({ name, slug, brand, plan: b.plan || null, notes: b.notes || null }).select("*").single();
  if (error) return fail(error.code === "23505" ? "Já existe uma empresa com este endereço." : error.message);
  const { error: mErr } = await db().from("managers").insert({ id: userId, company_id: company.id, full_name: ownerName, email, role: "owner" });
  if (mErr) {
    await db().from("companies").delete().eq("id", company.id);
    if (created) await db().auth.admin.deleteUser(userId).catch(() => {});
    return fail(mErr.message);
  }
  return json({ row: company });
});
