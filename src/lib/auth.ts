import { db, sessionClient } from "./supabase";

export type Role = "owner" | "admin" | "manager" | "cashier";

export interface CompanyBrand {
  logoUrl?: string;      // logo para fundo escuro
  logoDarkUrl?: string;  // logo para fundo claro
  iconUrl?: string;
  accent?: string; dark?: string; light?: string;
}
export interface Company {
  id: string; name: string; slug: string; status: "active" | "blocked";
  brand: CompanyBrand; blocked_reason: string | null;
}
export interface Manager {
  id: string; company_id: string; full_name: string; email: string; role: Role;
  store_id: string | null; permissions: Record<string, boolean>; kiosk: boolean; active: boolean;
  company: Company;
}

/** Permissões padrão por papel; `permissions` do gerente pode ligar/desligar cada uma.
 *  Mantenha igual à função has_perm() do banco (supabase/migrations/0001_schema.sql). */
export const PERMISSIONS = {
  scan: "Usar o scanner",
  adjust_balance: "Ajustar saldo manualmente",
  view_customers: "Ver clientes",
  edit_customers: "Editar clientes",
  manage_cards: "Criar e editar cartões",
  send_push: "Enviar mensagens",
  manage_promotions: "Gerenciar promoções",
  manage_automations: "Gerenciar automações",
  manage_team: "Gerenciar equipe e lojas",
  manage_settings: "Integrações, marca, webhooks e API",
  view_reports: "Ver relatórios",
  export_data: "Exportar dados",
} as const;
export type Permission = keyof typeof PERMISSIONS;

const ROLE_DEFAULTS: Record<Role, Permission[]> = {
  owner: Object.keys(PERMISSIONS) as Permission[],
  admin: Object.keys(PERMISSIONS) as Permission[],
  manager: ["scan", "view_customers", "edit_customers", "send_push", "view_reports", "adjust_balance"],
  cashier: ["scan"],
};

export function can(m: Manager, p: Permission): boolean {
  if (m.role === "owner") return true;
  if (p in (m.permissions ?? {})) return !!m.permissions[p];
  return ROLE_DEFAULTS[m.role].includes(p);
}

/** Só aceita permissões conhecidas e que quem está concedendo também tem. */
export function cleanPermissions(me: Manager, raw: unknown): Record<string, boolean> | string {
  const out: Record<string, boolean> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(k in PERMISSIONS)) continue;
    if (v === true && !can(me, k as Permission)) return `Você não pode conceder "${PERMISSIONS[k as Permission]}".`;
    out[k] = v === true;
  }
  return out;
}

export interface Session {
  userId: string;
  email: string | null;
  manager: Manager | null;        // null se não for da equipe de nenhuma empresa
  platformAdmin: boolean;
}

export async function currentSession(): Promise<Session | null> {
  const { data: { user } } = await sessionClient().auth.getUser();
  if (!user) return null;
  const [{ data: m }, { data: pa }] = await Promise.all([
    db().from("managers").select("*, company:companies(id, name, slug, status, brand, blocked_reason)").eq("id", user.id).eq("active", true).maybeSingle(),
    db().from("platform_admins").select("user_id").eq("user_id", user.id).maybeSingle(),
  ]);
  return { userId: user.id, email: user.email ?? null, manager: (m as Manager) ?? null, platformAdmin: !!pa };
}

export async function currentManager(): Promise<Manager | null> {
  return (await currentSession())?.manager ?? null;
}

export class AuthError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Exige um membro ativo de uma empresa ativa (e a permissão, se pedida). */
export async function requireManager(permission?: Permission): Promise<Manager> {
  const s = await currentSession();
  if (!s) throw new AuthError(401, "Faça login.");
  const m = s.manager;
  if (!m) throw new AuthError(403, "Seu login não está ligado a nenhuma empresa.");
  if (m.company.status !== "active") throw new AuthError(403, "O acesso desta empresa está suspenso. Fale com o suporte.");
  if (permission && !can(m, permission)) throw new AuthError(403, "Sem permissão para esta ação.");
  return m;
}

export async function requirePlatformAdmin(): Promise<Session> {
  const s = await currentSession();
  if (!s) throw new AuthError(401, "Faça login.");
  if (!s.platformAdmin) throw new AuthError(403, "Área restrita à administração da plataforma.");
  return s;
}

/** Cliente do banco COM o login do usuário: o banco aplica RLS (só a empresa dele
 *  e só o que o papel permite). Use para leituras e escritas do painel. */
export const tenantDb = () => sessionClient();

/** Envolve um handler de rota: converte erros de auth/validação em respostas JSON. */
export function route<T extends unknown[]>(fn: (...args: T) => Promise<Response>) {
  return async (...args: T): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof AuthError) return Response.json({ error: e.message }, { status: e.status });
      const err = e as { code?: string; message?: string };
      if (err?.code === "42501" || /row-level security/.test(err?.message ?? ""))
        return Response.json({ error: "Sem permissão para esta ação." }, { status: 403 });
      if (err?.code && err.message && !String(err.code).match(/^\d|^P/))
        return Response.json({ error: err.message, code: err.code }, { status: 400 });
      console.error(e);
      return Response.json({ error: "Erro interno. Tente de novo." }, { status: 500 });
    }
  };
}
