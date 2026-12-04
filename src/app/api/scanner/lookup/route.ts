import { requireManager, route } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { CARD_SELECT, loadCard, type FullCard } from "@/lib/cards";
import { scannerCard } from "@/lib/scanner";
import { fail, json, onlyDigits, normalizePhone } from "@/lib/util";

/** Busca por QR (código), CPF, celular ou nome — só dentro da empresa do caixa. */
export const POST = route(async (req: Request) => {
  const m = await requireManager("scan");
  const companyId = m.company_id;
  const b = await req.json();
  const raw = String(b?.q ?? "").trim();
  if (raw.length < 3) return fail("Digite pelo menos 3 caracteres.");

  // QR pode vir como URL do cartão ou código puro
  const code = raw.includes("/") ? raw.split("/").pop()! : raw;
  const byCode = /^[A-Z0-9]{6,12}$/i.test(code) ? await loadCard({ code }, companyId) : null;
  if (byCode) return json({ cards: [await scannerCard(byCode)] });

  const digits = onlyDigits(raw);
  const customers = db().from("customers").select("id").eq("company_id", companyId);
  let customerIds: string[] = [];
  if (digits.length === 11) {
    const { data } = await customers.or(`cpf.eq.${digits},phone.eq.${normalizePhone(digits)}`);
    customerIds = (data ?? []).map((c) => c.id);
  } else if (digits.length >= 8) {
    const { data } = await customers.like("phone", `%${digits}`).limit(10);
    customerIds = (data ?? []).map((c) => c.id);
  } else {
    const safe = raw.replace(/[%,()]/g, " ").slice(0, 60);
    const { data } = await customers.ilike("full_name", `%${safe}%`).limit(10);
    customerIds = (data ?? []).map((c) => c.id);
  }
  if (!customerIds.length) return json({ cards: [] });
  const { data: cards } = await db().from("customer_cards").select(CARD_SELECT)
    .eq("company_id", companyId).in("customer_id", customerIds)
    .order("last_activity_at", { ascending: false, nullsFirst: false }).limit(10);
  return json({ cards: await Promise.all(((cards ?? []) as FullCard[]).map(scannerCard)) });
});
