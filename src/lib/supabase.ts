import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

let _admin: SupabaseClient | null = null;

/** O Next.js guarda respostas de fetch em cache por padrão. Dados de fidelidade
 *  (saldo, bloqueio, permissões) precisam ser sempre os atuais. */
const noStore: typeof fetch = (input, init) => fetch(input, { ...init, cache: "no-store" });

/** Cliente com service role — SOMENTE no servidor. Ignora RLS. */
export function db(): SupabaseClient {
  if (!_admin) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("Configure NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY");
    _admin = createClient(url, key, { auth: { persistSession: false }, global: { fetch: noStore } });
  }
  return _admin;
}

/** Cliente com a sessão do usuário logado (gerente/caixa). */
export function sessionClient() {
  const store = cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { fetch: noStore },
      cookies: {
        getAll: () => store.getAll(),
        setAll: (list) => {
          try { list.forEach(({ name, value, options }) => store.set(name, value, options)); } catch { /* server component */ }
        },
      },
    },
  );
}
