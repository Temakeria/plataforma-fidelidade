// Configuração do CRUD genérico do painel (tabelas simples).
import type { Permission } from "./auth";
import { defaultSettings, defaultDesign, defaultInfo, defaultFormFields } from "./engine/defaults";
import type { CardType } from "./engine/types";
import { slugify } from "./util";
import { db } from "./supabase";
import { assertPublicHttpsUrl } from "./events";

interface TableCfg {
  perm: Permission;
  readPerm?: Permission;
  write: string[];
  order: { col: string; asc: boolean };
  select?: string;
  prepare?: (row: Record<string, any>, isNew: boolean, companyId: string) => Promise<Record<string, any>>;
  hideOnRead?: string[];
}

const TYPES: CardType[] = ["stamps", "cashback", "discount", "coupon", "rewards", "membership", "gift", "multipass"];

export const TABLES: Record<string, TableCfg> = {
  card_templates: {
    perm: "manage_cards", readPerm: "view_customers",
    write: ["name", "slug", "type", "status", "settings", "design", "info", "form_fields", "issue_limit"],
    order: { col: "created_at", asc: true },
    prepare: async (row, isNew, companyId) => {
      if (isNew) {
        if (!TYPES.includes(row.type)) throw new Error("Tipo de cartão inválido");
        row.settings ??= defaultSettings(row.type);
        row.design ??= defaultDesign();
        row.info ??= defaultInfo();
        row.form_fields ??= defaultFormFields();
        const base = slugify(row.slug || row.name || row.type) || row.type; let slug = base;
        for (let i = 2; (await db().from("card_templates").select("id").eq("company_id", companyId).eq("slug", slug).maybeSingle()).data; i++) slug = `${base}-${i}`;
        row.slug = slug;
      } else {
        delete row.type; // tipo não muda depois de criado
        if (row.slug) row.slug = slugify(row.slug);
      }
      row.updated_at = new Date().toISOString();
      return row;
    },
  },
  stores: { perm: "manage_team", readPerm: "scan", write: ["name", "code", "saipos_store_id", "cnpj", "address", "lat", "lng", "geo_message", "active"], order: { col: "name", asc: true } },
  auto_pushes: { perm: "send_push", write: ["kind", "template_ids", "message", "delay_minutes", "days_param", "active"], order: { col: "created_at", asc: true } },
  automations: { perm: "manage_automations", write: ["name", "status", "trigger", "filters", "steps"], order: { col: "created_at", asc: false } },
  promotions: {
    perm: "manage_promotions",
    write: ["name", "description", "template_ids", "starts_at", "ends_at", "banner_url", "card_fields", "push_on_start", "push_on_end", "limit_per_member", "max_global_uses", "active"],
    order: { col: "starts_at", asc: false },
    prepare: async (row) => {
      if (row.starts_at && row.ends_at && new Date(row.ends_at) <= new Date(row.starts_at)) throw new Error("O fim deve ser depois do início");
      return row;
    },
  },
  webhooks: { perm: "manage_settings", write: ["url", "events", "active"], order: { col: "created_at", asc: false },
    prepare: async (row) => { if (row.url !== undefined) await assertPublicHttpsUrl(String(row.url)); return row; } },
  utm_links: { perm: "manage_cards", write: ["template_id", "tag"], order: { col: "created_at", asc: true },
    prepare: async (row) => { row.tag = slugify(String(row.tag ?? "")); if (!row.tag) throw new Error("Informe o canal"); return row; } },
  push_campaigns: { perm: "send_push", write: ["title", "body", "url", "channel", "segment", "scheduled_at", "status"], order: { col: "created_at", asc: false } },
};

export function pickWritable(cfg: TableCfg, body: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const k of cfg.write) if (k in body) out[k] = body[k];
  return out;
}
