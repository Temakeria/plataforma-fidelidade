// Itens consumidos: lê GET https://data.saipos.io/v1/sales_items e liga cada item ao cliente
// pela venda que virou crédito (lançamento com external_ref = "saipos:<id_sale>").
// Guarda todos os itens dos últimos dias (o cliente ainda pode escanear o cupom) e, depois disso,
// só os itens de clientes do programa.
import { db } from "./supabase";
import { getSetting } from "./notify";
import { CURSOR, PAGE, SaiposSlow, dayWindows, fetchPage, spLocal, spTime, type SaiposConfig } from "./saipos";

/** Itens sem cliente ficam guardados por estes dias (prazo para ligar a venda pelo cupom escaneado). */
export const KEEP_UNLINKED_DAYS = 10;
/** Na primeira vez, busca o histórico destes dias para trás (só itens de clientes do programa). */
export const BACKFILL_DAYS = 60;

export const itemKey = (name: string) =>
  name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 120);

type Raw = Record<string, unknown>;
const yes = (v: unknown) => v === "Y" || v === true || v === 1 || v === "1";
const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100) || 0;

/** Converte uma página da Saipos em linhas da tabela (sem itens removidos/transferidos). */
export function itemRows(companyId: string, sales: Raw[], storeMap: Map<string, string>) {
  const rows: Record<string, unknown>[] = [];
  for (const sale of sales) {
    const idSale = sale.id_sale ?? sale.id;
    if (idSale == null) continue;
    const storeId = storeMap.get(String(sale.id_store ?? "")) ?? null;
    const shift = typeof sale.shift_date === "string" ? sale.shift_date.slice(0, 10) : null;
    for (const it of (Array.isArray(sale.items) ? sale.items : []) as Raw[]) {
      if (yes(it.deleted) || it.id_sale_item == null) continue;
      const name = String(it.desc_sale_item ?? "").trim() || "Item sem nome";
      const choices = (Array.isArray(it.choices) ? it.choices : []) as Raw[];
      rows.push({
        company_id: companyId, id_sale_item: Number(it.id_sale_item), external_ref: `saipos:${idSale}`, store_id: storeId,
        item_key: itemKey(name) || "item", name: name.slice(0, 200),
        code: it.integration_code != null && it.integration_code !== "" ? String(it.integration_code).slice(0, 60) : null,
        quantity: Number(it.quantity ?? 1) || 1, unit_price: cents(it.unit_price),
        choices: choices.filter((c) => !yes(c.deleted)).map((c) => String(c.desc_sale_item_choice ?? c.desc_store_choice_item ?? "").trim()).filter(Boolean).join(" · ").slice(0, 500) || null,
        sold_at: spTime(it.created_at) ?? spTime(sale.created_at), shift_date: shift,
      });
    }
  }
  return rows;
}

/** Grava itens. `onlyLinked`: só os de vendas que já viraram crédito (histórico antigo). */
export async function saveItems(companyId: string, rows: Record<string, unknown>[], onlyLinked: boolean) {
  let list = rows;
  if (onlyLinked && list.length) {
    const refs = Array.from(new Set(list.map((r) => r.external_ref as string)));
    const linked = new Set<string>();
    for (let i = 0; i < refs.length; i += 300) {
      const { data } = await db().from("transactions").select("external_ref").eq("company_id", companyId).in("external_ref", refs.slice(i, i + 300));
      for (const t of data ?? []) linked.add(t.external_ref as string);
    }
    list = list.filter((r) => linked.has(r.external_ref as string));
  }
  for (let i = 0; i < list.length; i += 500) {
    const { error } = await db().from("sale_items").upsert(list.slice(i, i + 500), { onConflict: "company_id,id_sale_item" });
    if (error) throw new Error(`Itens da Saipos: ${error.message}`);
  }
  return list.length;
}

export async function linkItems(companyId: string) {
  const { data } = await db().rpc("link_sale_items", { p_company: companyId });
  return Number(data ?? 0);
}

interface ItemsState {
  inc?: { start: string; end: string | null; offset: number };
  back?: { date: string; cursor: number; done?: boolean };
}

/** Tarefa automática: itens alterados desde a última vez e, com o tempo que sobrar, o histórico. */
export async function syncSaiposItems(companyId: string, deadline: number) {
  const cfg = await getSetting<SaiposConfig>(companyId, "saipos");
  if (!cfg?.enabled || !cfg.token) return { skipped: "Integração Saipos desligada" };
  const { data: stores } = await db().from("stores").select("id, saipos_store_id").eq("company_id", companyId).not("saipos_store_id", "is", null);
  const storeMap = new Map((stores ?? []).map((s) => [String(s.saipos_store_id), s.id as string]));

  const { data: row } = await db().from("settings").select("value").eq("company_id", companyId).eq("key", "saipos_items_state").maybeSingle();
  const state = (row?.value ?? {}) as ItemsState;
  const now = new Date();
  const today = spLocal(now).slice(0, 10);
  const yesterday = spLocal(new Date(now.getTime() - 86400000)).slice(0, 10);
  const oldest = spLocal(new Date(now.getTime() - BACKFILL_DAYS * 86400000)).slice(0, 10);
  const keepFrom = spLocal(new Date(now.getTime() - KEEP_UNLINKED_DAYS * 86400000)).slice(0, 10);
  const out = { items: 0, linked: 0, backfill: state.back?.date ?? null as string | null };
  const enough = () => Date.now() + 8000 < deadline;

  try {
    // 1) Itens alterados desde a última execução (10 min de folga).
    let inc = state.inc ?? { start: `${today}T00:00:00`, end: null, offset: 0 };
    if (inc.start < `${yesterday}T00:00:00`) inc = { start: `${today}T00:00:00`, end: null, offset: 0 };
    const end = inc.end ?? spLocal(now);
    let offset = inc.offset;
    while (enough()) {
      let page: Raw[];
      try { page = await fetchPage(cfg.token, "updated_at", inc.start, end, offset, deadline, "sales_items"); }
      catch (e) { if (e instanceof SaiposSlow) { state.inc = { start: inc.start, end, offset }; break; } throw e; }
      out.items += await saveItems(companyId, itemRows(companyId, page, storeMap), false);
      if (page.length < PAGE) {
        state.inc = { start: spLocal(new Date(new Date(`${end}-03:00`).getTime() - 10 * 60000)), end: null, offset: 0 };
        break;
      }
      offset += PAGE;
      state.inc = { start: inc.start, end, offset };
    }

    // 2) Histórico: de ontem para trás, um turno por vez, em janelas de 3 h (até BACKFILL_DAYS).
    if (!state.back) state.back = { date: yesterday, cursor: 0 };
    while (enough() && !state.back.done) {
      const b: NonNullable<ItemsState["back"]> = state.back;
      if (b.date < oldest) { b.done = true; break; }
      const wins = dayWindows(b.date);
      let w = Math.floor(b.cursor / CURSOR), off = b.cursor % CURSOR, slow = false;
      while (w < wins.length && enough()) {
        let page: Raw[];
        try { page = await fetchPage(cfg.token, "created_at", wins[w][0], wins[w][1], off, deadline, "sales_items"); }
        catch (e) { if (e instanceof SaiposSlow) { slow = true; break; } throw e; }
        // dias recentes: guarda tudo (o cupom ainda pode ser escaneado); antigos: só do programa
        out.items += await saveItems(companyId, itemRows(companyId, page, storeMap), b.date < keepFrom);
        if (page.length < PAGE) { w++; off = 0; } else off += PAGE;
      }
      if (w >= wins.length) {
        const prev: Date = new Date(`${b.date}T12:00:00Z`); prev.setUTCDate(prev.getUTCDate() - 1);
        state.back = { date: prev.toISOString().slice(0, 10), cursor: 0 };
      } else { b.cursor = w * CURSOR + off; }
      if (slow) break;
    }
    out.backfill = state.back.done ? "concluído" : state.back.date;
    out.linked = await linkItems(companyId);
  } finally {
    await db().from("settings").upsert({ company_id: companyId, key: "saipos_items_state", value: state, updated_at: new Date().toISOString() });
  }
  return out;
}

/** Limpeza diária: itens de quem não é do programa, depois do prazo do cupom. */
export async function pruneUnlinkedItems(companyId: string) {
  await linkItems(companyId);
  const before = new Date(Date.now() - KEEP_UNLINKED_DAYS * 86400000).toISOString();
  await db().from("sale_items").delete().eq("company_id", companyId).is("customer_id", null).lt("sold_at", before);
}

/** Ids dos clientes que compraram (ou não) um produto, para o público das campanhas. */
export async function customersByItem(companyId: string, search: string, days?: number) {
  const key = itemKey(search);
  if (!key) return new Set<string>();
  let q = db().from("sale_items").select("customer_id").eq("company_id", companyId).not("customer_id", "is", null)
    .ilike("item_key", `%${key.replace(/[%_]/g, "")}%`).limit(100000);
  if (days) q = q.gte("sold_at", new Date(Date.now() - days * 86400000).toISOString());
  const { data, error } = await q;
  if (error) throw error;
  return new Set((data ?? []).map((r) => r.customer_id as string));
}
