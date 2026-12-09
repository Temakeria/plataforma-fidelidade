// Crédito automático pelas vendas do Saipos.
// API de dados da Saipos: GET https://data.saipos.io/v1/search_sales (filtro por shift_date).
// A venda é ligada ao cliente pelo CPF informado na nota (CPF na nota). Cada venda
// é lançada uma única vez (external_ref = "saipos:<id da venda>").
import { db } from "./supabase";
import { getSetting } from "./notify";
import { runOperation } from "./cards";
import { processPendingClaims } from "./receipts";
import { onlyDigits, isValidCpf } from "./util";

export interface SaiposConfig {
  token: string;
  templateSlug: string;            // cartão que recebe o crédito (ex.: "cashback")
  documentPaths?: string[];        // onde está o CPF na venda (caminhos com ponto)
  idPath?: string;                 // id da venda
  amountPath?: string;             // valor total
  enabled: boolean;
  includeDelivery?: boolean;
  receiptScan?: boolean;           // cliente pode escanear o QR do cupom fiscal
  receiptDays?: number;            // prazo para escanear (dias)
}

/** Datas da Saipos vêm sem fuso: são horário de Brasília. */
function spTime(v: unknown): string | null {
  if (typeof v !== "string" || !v) return null;
  const iso = v.includes("T") ? v : v.replace(" ", "T");
  return /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : `${iso}-03:00`;
}

const DEFAULT_DOC_PATHS = [
  "customer.cpf_cnpj", "customer.cpf", "customer.document", "customer.cpf_cnpj", "cpf", "document",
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
    createdAt: spTime(sale.created_at),
    shiftDate: typeof sale.shift_date === "string" ? sale.shift_date.slice(0, 10) : null,
    accessKey: (() => { const k = onlyDigits(String(pick(sale, "nfce.chave_acesso") ?? "")); return k.length === 44 ? k : null; })(),
    document,
  };
}

/** Consulta a API de dados da Saipos (GET https://data.saipos.io/v1/<path>?...).
 *  Com SAIPOS_PROXY_SECRET definido, passa pela função saipos-proxy do Supabase em São Paulo. */
async function callSaipos(path: string, query: Record<string, string | number>, auth: string): Promise<{ status: number; text: string }> {
  const secret = process.env.SAIPOS_PROXY_SECRET;
  if (secret) {
    const url = process.env.SAIPOS_PROXY_URL || `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/saipos-proxy`;
    // Chave publishable (sb_publishable_…) do Supabase: as Edge Functions novas não aceitam a anon antiga.
    const apikey = process.env.SAIPOS_PROXY_APIKEY;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-region": "sa-east-1", "x-proxy-secret": secret, ...(apikey ? { apikey } : {}) },
      body: JSON.stringify({ path, query, auth }),
      signal: AbortSignal.timeout(40000),
      cache: "no-store",
    });
    const raw = await res.text();
    if (!res.ok) throw new Error(`Ponte Saipos (Supabase) ${res.status}: ${raw.slice(0, 200)}`);
    let r: { status?: number; body?: string };
    try { r = JSON.parse(raw); } catch { r = {}; }
    if (typeof r.status !== "number" || typeof r.body !== "string")
      throw new Error(`A função saipos-proxy do Supabase não está com o código atual da ponte. Resposta: ${raw.slice(0, 150)}`);
    if (r.status === 0) throw new Error(`Não consegui conectar na Saipos: ${r.body.slice(0, 200)}`);
    return { status: r.status, text: r.body };
  }
  const u = new URL(`https://data.saipos.io/v1/${path}`);
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, String(v));
  const res = await fetch(u, { headers: { Authorization: auth, Accept: "application/json" }, signal: AbortSignal.timeout(30000), cache: "no-store" });
  return { status: res.status, text: await res.text() };
}

const clean = (t: string) => String(t).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);

/** A Saipos às vezes responde 502/503/504 quando está sobrecarregada: tenta de novo com espera. */
async function callWithRetry(query: Record<string, string | number>, auth: string) {
  const waits = [2000, 5000, 10000];
  let r = await callSaipos("search_sales", query, auth);
  for (const w of waits) {
    if (![429, 500, 502, 503, 504].includes(r.status)) break;
    await new Promise((res) => setTimeout(res, w));
    r = await callSaipos("search_sales", query, auth);
  }
  return r;
}

/** Vendas de um turno (shift_date), paginando. */
export async function fetchSales(token: string, shiftDate: string) {
  const t = token.trim();
  // A documentação não diz o formato do cabeçalho: tenta "Bearer <token>" e, se recusar, o token puro.
  const authOptions = /^bearer\s/i.test(t) ? [t] : [`Bearer ${t}`, t];
  // Páginas de 300 (padrão da Saipos): páginas grandes da rede toda estouram o tempo do servidor deles.
  const limit = 300;
  const all: Record<string, unknown>[] = [];
  let auth = authOptions[0];
  for (let offset = 0; offset < 50000; offset += limit) {
    const query = {
      p_date_column_filter: "shift_date",
      p_filter_date_start: `${shiftDate}T00:00:00`,
      p_filter_date_end: `${shiftDate}T23:59:59`,
      p_limit: limit,
      p_offset: offset,
    };
    let r = await callWithRetry(query, auth);
    if (offset === 0 && (r.status === 401 || r.status === 403) && authOptions.length > 1) {
      const alt = await callWithRetry(query, authOptions[1]);
      if (alt.status >= 200 && alt.status < 300) { r = alt; auth = authOptions[1]; }
    }
    if (r.status < 200 || r.status >= 300) throw new Error(`Saipos ${r.status}: ${clean(r.text)}`);
    let data: unknown;
    try { data = JSON.parse(r.text); } catch { throw new Error(`Saipos respondeu algo inesperado: ${clean(r.text)}`); }
    const d = data as { sales?: unknown; data?: unknown };
    const page = Array.isArray(data) ? data : Array.isArray(d.sales) ? d.sales : Array.isArray(d.data) ? d.data : null;
    if (!page) throw new Error(`Resposta da Saipos sem lista de vendas: ${clean(r.text)}`);
    all.push(...(page as Record<string, unknown>[]));
    if (page.length < limit) break;
  }
  return all;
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

  // Índice pela chave da NFC-e, para o cliente escanear o cupom fiscal.
  const receiptRows: Record<string, unknown>[] = [];
  for (const raw of sales) {
    const s = extractSale(raw, cfg);
    if (!s.id || !s.accessKey) continue;
    if (!cfg.includeDelivery && s.saleType === 1) continue;
    receiptRows.push({
      company_id: companyId, access_key: s.accessKey, external_ref: `saipos:${s.id}`, store_id: storeMap.get(s.storeId) ?? null,
      amount: s.amountCents, shift_date: s.shiftDate ?? shiftDate, sale_at: s.createdAt, canceled: s.canceled, updated_at: new Date().toISOString(),
    });
  }
  for (let i = 0; i < receiptRows.length; i += 500)
    await db().from("saipos_sales").upsert(receiptRows.slice(i, i + 500), { onConflict: "company_id,access_key" });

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

  const receipts = await processPendingClaims(companyId, receiptRows.map((r) => r.access_key as string));
  Object.assign(out, { receipts: receiptRows.length, receiptCredited: receipts.credited, receiptRejected: receipts.rejected });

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
