// API pública da EMPRESA dona da chave. Autenticação: Authorization: Bearer lyt_...
// GET  /api/v1/cards?cpf=|phone=|code=   -> cartões do cliente
// POST /api/v1/cards {template, values{full_name,phone,cpf,email,birth_date}, consent_lgpd, consent_marketing, utm}
import { checkApiKey } from "@/lib/apikey";
import { db } from "@/lib/supabase";
import { CARD_SELECT, issueCard, loadCard, type FullCard } from "@/lib/cards";
import { publicCard } from "@/lib/apikey";
import { fail, json, onlyDigits, normalizePhone } from "@/lib/util";

export const dynamic = "force-dynamic";


export async function GET(req: Request) {
  const companyId = await checkApiKey(req);
  if (!companyId) return fail("Chave de API inválida", 401);
  const u = new URL(req.url);
  const code = u.searchParams.get("code");
  if (code) { const c = await loadCard({ code }, companyId); return json({ cards: c ? [publicCard(c)] : [] }); }
  const cpf = onlyDigits(u.searchParams.get("cpf")), phone = u.searchParams.get("phone");
  if (!cpf && !phone) return fail("Informe cpf, phone ou code");
  let q = db().from("customers").select("id").eq("company_id", companyId);
  q = cpf ? q.eq("cpf", cpf) : q.eq("phone", normalizePhone(phone!));
  const { data: cust } = await q.maybeSingle();
  if (!cust) return json({ cards: [] });
  const { data } = await db().from("customer_cards").select(CARD_SELECT).eq("company_id", companyId).eq("customer_id", cust.id);
  return json({ cards: ((data ?? []) as FullCard[]).map(publicCard) });
}

export async function POST(req: Request) {
  const companyId = await checkApiKey(req);
  if (!companyId) return fail("Chave de API inválida", 401);
  const b = await req.json();
  try {
    const c = await issueCard({ id: companyId }, String(b.template), { values: b.values ?? {}, consentLgpd: !!b.consent_lgpd, consentMarketing: !!b.consent_marketing, utm: b.utm ?? "api" });
    return json({ card: publicCard(c) }, 201);
  } catch (e) {
    return fail((e as Error).message, 400, (e as { code?: string }).code);
  }
}
