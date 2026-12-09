// Crédito automático pelas vendas do Saipos.
// Usa o mesmo endpoint do resumo diário: POST https://data.saipos.io/v1/search_sales {shift_date}.
// A venda é ligada ao cliente pelo CPF informado na nota (CPF na nota). Cada venda
// é lançada uma única vez (external_ref = "saipos:<id da venda>").
import { db } from "./supabase";
import { getSetting } from "./notify";
import { runOperation } from "./cards";
import { onlyDigits, isValidCpf } from "./util";

export interface SaiposConfig {
  token: string;
  templateSlug: string;            // cartão que recebe o crédito (ex.: "cashback")
  documentPaths?: string[];        // onde está o CPF na venda (caminhos com ponto)
  idPath?: string;                 // id da venda
  amountPath?: string;             // valor total
  enabled: boolean;
  includeDelivery?: boolean;
}

const DEFAULT_DOC_PATHS = [
  "customer.cpf", "customer.document", "customer.cpf_cnpj", "cpf", "document",
  "cpf_cnpj", "customer_document", "nfce.cpf", "fiscal.cpf", "client.cpf",
];

function pick(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
}

export function extractSale(sale: Record<string, unknown>, cfg: Partial<SaiposConfig>) {
  const id = pick(sale, cfg.idPath || "id_sale") ?? sale.id;
  const amount = Number(pick(sale, cfg.amountPath || "total_amount") ?? 0);
  let document: string | null = null;
  for (const p of cfg.documentPaths?.length ? cfg.documentPaths : DEFAULT_DOC_PATHS) {
    const v = onlyDigits(String(pick(sale, p) ?? ""));
    if (v.length === 11 && isValidCpf(v)) { document = v; break; }
  }
  return {
    id: id != null ? String(id) : null,
    storeId: String(sale.id_store ?? ""),
    amountCents: Math.round(amount * 100),
    canceled: sale.canceled === "Y" || sale.canceled === true,
    saleType: Number(sale.id_sale_type ?? 0),
    createdAt: (sale.created_at as string) ?? null,
    document,
  };
}

/** Chama a Saipos. Com SAIPOS_PROXY_SECRET definido, passa pela função saipos-proxy do
 *  Supabase executada em São Paulo (a Saipos bloqueia servidores fora do Brasil). */
async function callSaipos(token: string, body: unknown): Promise<{ status: number; text: string }> {
  const secret = process.env.SAIPOS_PROXY_SECRET;
  if (secret) {
    const url = process.env.SAIPOS_PROXY_URL || `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/saipos-proxy`;
    // Chave publishable (sb_publishable_…) do Supabase: as Edge Functions novas não aceitam a anon antiga.
    const apikey = process.env.SAIPOS_PROXY_APIKEY;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-region": "sa-east-1", "x-proxy-secret": secret, ...(apikey ? { apikey } : {}) },
      body: JSON.stringify({ token, body }),
      signal: AbortSignal.timeout(40000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Ponte Saipos (Supabase) ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const r = (await res.json()) as { status: number; body: string };
    if (r.status === 0) throw new Error(`Não consegui conectar na Saipos: ${r.body.slice(0, 200)}`);
    return { status: r.status, text: r.body };
  }
  const res = await fetch("https://data.saipos.io/v1/search_sales", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
    cache: "no-store",
  });
  return { status: res.status, text: await res.text() };
}

export async function fetchSales(token: string, shiftDate: string) {
  const { status, text } = await callSaipos(token, { shift_date: shiftDate, include_items: false });
  if (status < 200 || status >= 300) throw new Error(`Saipos ${status}: ${text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200)}`);
  let data: { sales?: unknown; data?: unknown } | unknown[];
  try { data = JSON.parse(text); } catch { throw new Error(`Saipos respondeu algo inesperado: ${text.slice(0, 200)}`); }
  const list = Array.isArray(data) ? data : Array.isArray(data.sales) ? data.sales : Array.isArray(data.data) ? data.data : null;
  if (!list) throw new Error(`Resposta da Saipos sem lista de vendas: ${text.slice(0, 200)}`);
  return list as Record<string, unknown>[];
}

/** Processa um dia de vendas. Seguro para rodar várias vezes. */
export async function syncSaipos(companyId: string, shiftDate: string, salesOverride?: Record<string, unknown>[]) {
  const cfg = await getSetting<SaiposConfig>(companyId, "saipos");
  if (!cfg?.enabled && !salesOverride) return { skipped: "Integração Saipos desligada" };
  if (!cfg?.templateSlug) throw new Error("Defina o cartão que recebe o crédito do Saipos");

  const { data: tpl } = await db().from("card_templates").select("id").eq("company_id", companyId).eq("slug", cfg.templateSlug).maybeSingle();
  if (!tpl) throw new Error(`Cartão "${cfg.templateSlug}" não encontrado`);
  const { data: stores } = await db().from("stores").select("id, saipos_store_id").eq("company_id", companyId).not("saipos_store_id", "is", null);
  const storeMap = new Map((stores ?? []).map((s) => [String(s.saipos_store_id), s.id as string]));

  const sales = salesOverride ?? await fetchSales(cfg.token, shiftDate);
  const out = { date: shiftDate, sales: sales.length, credited: 0, duplicate: 0, noDocument: 0, noCustomer: 0, canceled: 0, errors: 0, delivery: 0 };

  for (const raw of sales) {
    const s = extractSale(raw, cfg);
    if (!s.id) continue;
    if (s.canceled) { out.canceled++; continue; }
    if (!cfg.includeDelivery && s.saleType === 1) { out.delivery++; continue; }
    if (!s.document) { out.noDocument++; continue; }
    const ref = `saipos:${s.id}`;
    const storeId = storeMap.get(s.storeId) ?? null;

    const { data: cust } = await db().from("customers").select("id").eq("company_id", companyId).eq("cpf", s.document).maybeSingle();
    const card = cust
      ? (await db().from("customer_cards").select("id").eq("customer_id", cust.id).eq("template_id", tpl.id).eq("status", "active").maybeSingle()).data
      : null;
    if (!card) {
      out.noCustomer++;
      await db().from("saipos_unmatched").upsert({ company_id: companyId, external_ref: ref, store_id: storeId, document: s.document, amount: s.amountCents, sale_at: s.createdAt }, { onConflict: "company_id,external_ref", ignoreDuplicates: true });
      continue;
    }
    try {
      await runOperation(card.id, { op: "purchase", amount: s.amountCents }, { companyId, source: "saipos", storeId, externalRef: ref, note: `Saipos venda ${s.id}` });
      out.credited++;
      await db().from("saipos_unmatched").delete().eq("company_id", companyId).eq("external_ref", ref);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "duplicate") out.duplicate++;
      else { out.errors++; console.error("saipos", ref, e); }
    }
  }

  for (const st of stores ?? [])
    await db().from("saipos_sync").upsert({ store_id: st.id, company_id: companyId, last_shift_date: shiftDate, last_run_at: new Date().toISOString(), last_result: out });
  return out;
}

/** Ao cadastrar um cliente, credita vendas recentes já feitas com o CPF dele (até 7 dias). */
export async function claimUnmatched(companyId: string, cardId: string, cpf: string) {
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data } = await db().from("saipos_unmatched").select("*").eq("company_id", companyId).eq("document", cpf).gte("created_at", since);
  for (const u of data ?? []) {
    try {
      await runOperation(cardId, { op: "purchase", amount: Number(u.amount) }, { companyId, source: "saipos", storeId: u.store_id, externalRef: u.external_ref, note: "Saipos (venda anterior ao cadastro)" });
      await db().from("saipos_unmatched").delete().eq("company_id", companyId).eq("external_ref", u.external_ref);
    } catch { /* duplicada ou cartão sem acúmulo */ }
  }
}
