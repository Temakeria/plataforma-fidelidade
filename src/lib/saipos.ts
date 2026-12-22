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
export function spTime(v: unknown): string | null {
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
async function callSaipos(path: string, query: Record<string, string | number>, auth: string, timeoutMs = 20000): Promise<{ status: number; text: string }> {
  const secret = process.env.SAIPOS_PROXY_SECRET;
  if (secret) {
    const url = process.env.SAIPOS_PROXY_URL || `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/saipos-proxy`;
    // Chave publishable (sb_publishable_…) do Supabase: as Edge Functions novas não aceitam a anon antiga.
    const apikey = process.env.SAIPOS_PROXY_APIKEY;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-region": "sa-east-1", "x-proxy-secret": secret, ...(apikey ? { apikey } : {}) },
      body: JSON.stringify({ path, query, auth }),
      signal: AbortSignal.timeout(timeoutMs),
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
  const res = await fetch(u, { headers: { Authorization: auth, Accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  return { status: res.status, text: await res.text() };
}

const clean = (t: string) => String(t).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);

export const PAGE = 300;          // padrão da Saipos; páginas maiores da rede toda estouram o tempo deles
const BUDGET_MS = 18000;   // cada chamada ao sistema tem tempo limitado (Netlify): trabalha em fatias

/** A Saipos demorou mais do que o tempo que sobra nesta chamada: para aqui e continua na próxima. */
export class SaiposSlow extends Error {}

type Query = Record<string, string | number>;
const authCache = new Map<string, string>();

/** A Saipos às vezes responde 429/5xx quando está sobrecarregada: tenta de novo, sem passar do prazo. */
async function callWithRetry(query: Query, auth: string, deadline: number, path = "search_sales") {
  // Cada chamada só pode usar o tempo que sobra até o prazo (com folga), para nunca estourar o limite do Netlify.
  const once = async () => {
    const left = deadline - Date.now() - 2500;
    if (left < 4000) throw new SaiposSlow("sem tempo nesta chamada");
    try { return await callSaipos(path, query, auth, Math.min(20000, left)); }
    catch (e) {
      const name = (e as Error)?.name;
      if (name === "TimeoutError" || name === "AbortError" || /aborted|timeout/i.test(String((e as Error)?.message))) throw new SaiposSlow("Saipos demorou");
      throw e;
    }
  };
  let r = await once();
  for (const w of [1500, 4000]) {
    if (![429, 500, 502, 503, 504].includes(r.status)) break;
    if (Date.now() + w + 8000 > deadline) throw new SaiposSlow("Saipos sobrecarregada");
    await new Promise((res) => setTimeout(res, w));
    r = await once();
  }
  return r;
}

/** Uma página de vendas (ou de itens, com path "sales_items") da Saipos. */
export async function fetchPage(token: string, column: "shift_date" | "updated_at" | "created_at", start: string, end: string, offset: number, deadline: number, path = "search_sales") {
  const t = token.trim();
  // A documentação não diz o formato do cabeçalho: tenta "Bearer <token>" e, se recusar, o token puro.
  const options = /^bearer\s/i.test(t) ? [t] : [`Bearer ${t}`, t];
  const query = { p_date_column_filter: column, p_filter_date_start: start, p_filter_date_end: end, p_limit: PAGE, p_offset: offset };
  let auth = authCache.get(t) ?? options[0];
  let r = await callWithRetry(query, auth, deadline, path);
  if ((r.status === 401 || r.status === 403) && !authCache.has(t) && options.length > 1) {
    const alt = await callWithRetry(query, options[1], deadline, path);
    if (alt.status >= 200 && alt.status < 300) { r = alt; auth = options[1]; }
  }
  if (r.status < 200 || r.status >= 300) throw new Error(`Saipos ${r.status}: ${clean(r.text)}`);
  authCache.set(t, auth);
  if (!r.text.trim()) return [];
  let data: unknown;
  try { data = JSON.parse(r.text); } catch { throw new Error(`Saipos respondeu algo inesperado: ${clean(r.text)}`); }
  // Janela sem vendas: a Saipos responde "null" (ou vazio) em vez de uma lista.
  if (data === null || data === "" || (typeof data === "object" && !Array.isArray(data) && Object.keys(data as object).length === 0)) return [];
  const d = data as { sales?: unknown; data?: unknown };
  if (d.sales === null || d.data === null) return [];
  const page = Array.isArray(data) ? data : Array.isArray(d.sales) ? d.sales : Array.isArray(d.data) ? d.data : null;
  if (!page) throw new Error(`Resposta da Saipos sem lista de vendas: ${clean(r.text)}`);
  return page as Record<string, unknown>[];
}

/** Vendas de um turno inteiro (usado em testes e ferramentas; o sistema usa as fatias abaixo). */
export async function fetchSales(token: string, shiftDate: string) {
  const all: Record<string, unknown>[] = [];
  const deadline = Date.now() + 10 * 60000;
  for (let offset = 0; offset < 50000; offset += PAGE) {
    const page = await fetchPage(token, "shift_date", `${shiftDate}T00:00:00`, `${shiftDate}T23:59:59`, offset, deadline);
    all.push(...page);
    if (page.length < PAGE) break;
  }
  return all;
}

export interface SyncResult {
  date: string; sales: number; credited: number; duplicate: number; noDocument: number; noCustomer: number;
  canceled: number; errors: number; delivery: number; receipts: number; receiptCredited: number; receiptRejected: number;
}
const emptyResult = (date: string): SyncResult => ({ date, sales: 0, credited: 0, duplicate: 0, noDocument: 0, noCustomer: 0, canceled: 0, errors: 0, delivery: 0, receipts: 0, receiptCredited: 0, receiptRejected: 0 });
export function addResults(a: SyncResult, b: Partial<SyncResult>) {
  for (const k of Object.keys(a) as (keyof SyncResult)[]) if (k !== "date" && typeof b[k] === "number") (a[k] as number) += b[k] as number;
  return a;
}

interface Ctx { companyId: string; cfg: SaiposConfig; tplId: string; storeMap: Map<string, string>; storeIds: string[] }
async function loadCtx(companyId: string, requireEnabled: boolean): Promise<Ctx | null> {
  const cfg = await getSetting<SaiposConfig>(companyId, "saipos");
  if (requireEnabled && !cfg?.enabled) return null;
  if (!cfg?.templateSlug) throw new Error("Defina o cartão que recebe o crédito do Saipos");
  const { data: tpl } = await db().from("card_templates").select("id").eq("company_id", companyId).eq("slug", cfg.templateSlug).maybeSingle();
  if (!tpl) throw new Error(`Cartão "${cfg.templateSlug}" não encontrado`);
  const { data: stores } = await db().from("stores").select("id, saipos_store_id").eq("company_id", companyId).not("saipos_store_id", "is", null);
  return {
    companyId, cfg, tplId: tpl.id,
    storeMap: new Map((stores ?? []).map((s) => [String(s.saipos_store_id), s.id as string])),
    storeIds: (stores ?? []).map((s) => s.id as string),
  };
}

/** Processa um lote de vendas: índice de cupons, crédito por CPF e cupons pendentes. Seguro repetir. */
async function processSales(ctx: Ctx, sales: Record<string, unknown>[], fallbackShift: string, out: SyncResult) {
  const { companyId, cfg, storeMap } = ctx;
  out.sales += sales.length;

  // Índice pela chave da NFC-e, para o cliente escanear o cupom fiscal.
  const receiptRows: Record<string, unknown>[] = [];
  for (const raw of sales) {
    const s = extractSale(raw, cfg);
    if (!s.id || !s.accessKey) continue;
    if (!cfg.includeDelivery && s.saleType === 1) continue;
    receiptRows.push({
      company_id: companyId, access_key: s.accessKey, external_ref: `saipos:${s.id}`, store_id: storeMap.get(s.storeId) ?? null,
      amount: s.amountCents, shift_date: s.shiftDate ?? fallbackShift, sale_at: s.createdAt, canceled: s.canceled, updated_at: new Date().toISOString(),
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
      ? (await db().from("customer_cards").select("id").eq("customer_id", cust.id).eq("template_id", ctx.tplId).eq("status", "active").maybeSingle()).data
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
  out.receipts += receiptRows.length; out.receiptCredited += receipts.credited; out.receiptRejected += receipts.rejected;
}

async function saveSyncStatus(ctx: Ctx, shiftDate: string, out: SyncResult) {
  const now = new Date().toISOString();
  if (ctx.storeIds.length)
    await db().from("saipos_sync").upsert(ctx.storeIds.map((id) => ({ store_id: id, company_id: ctx.companyId, last_shift_date: shiftDate, last_run_at: now, last_result: out })));
}

/** Processa vendas já em mãos (JSON colado no painel / testes). */
export async function syncSaipos(companyId: string, shiftDate: string, salesOverride: Record<string, unknown>[]) {
  const ctx = (await loadCtx(companyId, false))!;
  const out = emptyResult(shiftDate);
  await processSales(ctx, salesOverride, shiftDate, out);
  await saveSyncStatus(ctx, shiftDate, out);
  return out;
}

/** Janelas de 3 h por horário de criação cobrindo um turno (das 06:00 do dia às 06:00 do dia seguinte).
 *  Consultas pequenas: a Saipos recusa (sobrecarga) a busca do turno inteiro da rede de uma vez. */
const WINDOW_H = 3;
export function dayWindows(shiftDate: string): [string, string][] {
  const out: [string, string][] = [];
  const base = new Date(`${shiftDate}T06:00:00Z`).getTime();
  const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 19);
  for (let h = 0; h < 24; h += WINDOW_H) out.push([fmt(base + h * 3600000), fmt(base + (h + WINDOW_H) * 3600000 - 1000)]);
  return out;
}
/** Posição dentro do dia: janela * 1.000.000 + deslocamento na janela. */
export const CURSOR = 1_000_000;

/** Lê um turno aos poucos a partir de `cursor`; devolve o próximo cursor (null no fim) e se a Saipos
 *  demorou demais (aí para onde estava, sem perder nada, e a próxima chamada tenta de novo). */
async function syncDaySlice(ctx: Ctx, shiftDate: string, cursor: number, deadline: number, out: SyncResult): Promise<{ next: number | null; slow: boolean }> {
  const wins = dayWindows(shiftDate);
  let w = Math.floor(cursor / CURSOR), off = cursor % CURSOR;
  while (w < wins.length) {
    let page: Record<string, unknown>[];
    try { page = await fetchPage(ctx.cfg.token, "created_at", wins[w][0], wins[w][1], off, deadline); }
    catch (e) { if (e instanceof SaiposSlow) return { next: w * CURSOR + off, slow: true }; throw e; }
    await processSales(ctx, page, shiftDate, out);
    if (page.length < PAGE) { w++; off = 0; } else off += PAGE;
    if (w < wins.length && Date.now() + 9000 > deadline) return { next: w * CURSOR + off, slow: false };
  }
  return { next: null, slow: false };
}

/** "Buscar vendas do dia" no painel: processa um pedaço por chamada e devolve onde parou. */
export async function syncSaiposDay(companyId: string, shiftDate: string, offset = 0) {
  const ctx = await loadCtx(companyId, false);
  if (!ctx?.cfg.token) throw new Error("Cole o token da Saipos e salve antes de buscar.");
  const out = emptyResult(shiftDate);
  const { next, slow } = await syncDaySlice(ctx, shiftDate, offset, Date.now() + BUDGET_MS, out);
  await saveSyncStatus(ctx, shiftDate, out);
  return { result: out, nextOffset: next, slow };
}

interface SyncState {
  inc?: { start: string; end: string | null; offset: number };
  catchup?: { date: string; offset: number; done: boolean };
}
const RECENT_H = 3;
export const spLocal = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "medium" }).format(d).replace(" ", "T");

/** Tarefa automática: busca só o que mudou desde a última vez (updated_at) e, com o tempo que sobrar,
 *  repassa o turno de ontem inteiro. Trabalha em fatias e continua de onde parou na próxima execução. */
export async function syncSaiposCron(companyId: string, deadline: number) {
  const ctx = await loadCtx(companyId, true);
  if (!ctx) return { skipped: "Integração Saipos desligada" };
  if (!ctx.cfg.token) return { skipped: "Sem token" };
  const { data: row } = await db().from("settings").select("value").eq("company_id", companyId).eq("key", "saipos_state").maybeSingle();
  const state = (row?.value ?? {}) as SyncState;
  const now = new Date();
  const today = spLocal(now).slice(0, 10);
  const yesterday = spLocal(new Date(now.getTime() - 86400000)).slice(0, 10);
  const out = emptyResult(today);
  const enough = () => Date.now() + 9000 < deadline;

  try {
    // 1) Vendas alteradas desde a última execução (com 10 min de folga).
    // Começa pelas vendas de hoje (ontem é coberto pelo repasse abaixo). Atraso grande: recomeça de hoje.
    let inc = state.inc ?? { start: `${today}T00:00:00`, end: null, offset: 0 };
    if (inc.start < `${yesterday}T00:00:00`) inc = { start: `${today}T00:00:00`, end: null, offset: 0 };
    const end = inc.end ?? spLocal(now);
    let offset = inc.offset;
    while (true) {
      let page: Record<string, unknown>[];
      try { page = await fetchPage(ctx.cfg.token, "updated_at", inc.start, end, offset, deadline); }
      catch (e) { if (e instanceof SaiposSlow) { state.inc = { start: inc.start, end, offset }; break; } throw e; }
      await processSales(ctx, page, today, out);
      if (page.length < PAGE) {
        state.inc = { start: spLocal(new Date(new Date(`${end}-03:00`).getTime() - 10 * 60000)), end: null, offset: 0 };
        break;
      }
      offset += PAGE;
      state.inc = { start: inc.start, end, offset };
      if (!enough()) break;
    }

    // 2) Relê as vendas criadas nas últimas 3 h: a chave da NFC-e pode aparecer depois do fechamento
    //    sem a Saipos marcar a venda como alterada, e o cupom do cliente ficaria esperando até amanhã.
    if (enough()) {
      const from = spLocal(new Date(now.getTime() - RECENT_H * 3600000)), to = spLocal(now);
      for (let off = 0; enough(); off += PAGE) {
        let page: Record<string, unknown>[];
        try { page = await fetchPage(ctx.cfg.token, "created_at", from, to, off, deadline); }
        catch (e) { if (e instanceof SaiposSlow) break; throw e; }
        await processSales(ctx, page, today, out);
        if (page.length < PAGE) break;
      }
    }

    // 3) Repasse completo do turno de ontem (pega o que escapou), aos poucos.
    if (enough() && !(state.catchup?.date === yesterday && state.catchup.done)) {
      const c = state.catchup?.date === yesterday ? state.catchup : { date: yesterday, offset: 0, done: false };
      const { next } = await syncDaySlice(ctx, yesterday, c.offset, deadline, out);
      if (next === null) c.done = true; else c.offset = next;
      state.catchup = c;
    }
  } finally {
    await db().from("settings").upsert({ company_id: companyId, key: "saipos_state", value: state, updated_at: new Date().toISOString() });
    await saveSyncStatus(ctx, today, out);
  }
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
