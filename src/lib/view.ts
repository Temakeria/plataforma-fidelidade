// Visão pública de um cartão (sem dados sensíveis), usada pelo cartão PWA,
// pela pré-visualização do construtor e pelo scanner.
import type {
  CardType, CashbackSettings, StampsSettings, RewardsSettings, MembershipSettings,
  MultipassSettings, CouponSettings, DiscountSettings,
} from "./engine/types";
import { logoFor, resolveBrand, type Brand } from "./brand";

export interface PassView {
  type: CardType;
  name: string;
  design: { bannerUrl?: string; background: string; text: string; accent: string; fieldLabels?: Record<string, string> };
  logo: string | null;          // null = mostrar companyName em texto
  companyName: string;
  holder: string;
  code: string;
  status: string;
  primary: { label: string; value: string };
  fields: { label: string; value: string }[];
  stamps?: { required: number; filled: number; reward: string; ready: number };
  progress?: { pct: number; caption: string };
  tier?: string;
  catalog?: { name: string; cost: number; can: boolean }[];
  promotion?: { name: string; description: string | null; bannerUrl: string | null } | null;
}

const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const date = (d: string | null) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");

interface Src {
  company: { name: string; brand?: Brand | null };
  type: CardType; name: string; settings: any; design: any; info: any;
  holder: string; code: string; status: string; balance: number; stamps: number; rewards_available: number;
  visits_left: number; total_spent: number; tier_index: number; membership_plan: string | null;
  membership_until: string | null; expires_at: string | null;
}

export function buildPassView(c: Src, promotion?: PassView["promotion"]): PassView {
  const label = (k: string, d: string) => c.design?.fieldLabels?.[k] || d;
  // cores e logo: o que o cartão definir, senão a marca da empresa
  const brand = resolveBrand(c.company.brand);
  const d = c.design ?? {};
  const background = d.background || brand.dark;
  const design = { ...d, background, text: d.text || brand.light, accent: d.accent || brand.accent };
  const logo = d.logoUrl || logoFor(c.company.brand, background);
  const v: PassView = {
    type: c.type, name: c.name, design, logo, companyName: c.info?.companyName || c.company.name,
    holder: c.holder, code: c.code, status: c.status, primary: { label: "", value: "" }, fields: [], promotion: promotion ?? null,
  };
  if (c.expires_at) v.fields.push({ label: label("expires", "Válido até"), value: date(c.expires_at) });

  switch (c.type) {
    case "stamps": {
      const s = c.settings as StampsSettings;
      v.primary = { label: label("primary", "Selos"), value: `${c.stamps}/${s.stampsRequired}` };
      v.stamps = { required: s.stampsRequired, filled: c.stamps, reward: s.rewardName, ready: c.rewards_available };
      v.fields.unshift({ label: label("reward", "Prêmio"), value: s.rewardName });
      if (c.rewards_available) v.fields.unshift({ label: "Prêmios para retirar", value: String(c.rewards_available) });
      break;
    }
    case "cashback":
    case "discount": {
      const s = c.settings as CashbackSettings | DiscountSettings;
      const tiers = [...s.tiers];
      const t = tiers[c.tier_index] ?? tiers[0];
      v.tier = t?.name;
      if (c.type === "cashback") {
        v.primary = { label: label("primary", "Seu cashback"), value: brl(c.balance) };
        v.fields.unshift({ label: label("percent", "Você ganha"), value: `${t?.percent ?? 0}% por compra` });
      } else {
        v.primary = { label: label("primary", "Seu desconto"), value: `${t?.percent ?? 0}%` };
      }
      const next = tiers.filter((x) => x.spendToAchieve > (tiers[c.tier_index]?.spendToAchieve ?? 0)).sort((a, b) => a.spendToAchieve - b.spendToAchieve)[0];
      if (next) {
        const cur = tiers[c.tier_index]?.spendToAchieve ?? 0;
        const pct = Math.min(100, Math.max(0, ((c.total_spent - cur) / (next.spendToAchieve - cur)) * 100));
        v.progress = { pct, caption: `Faltam ${brl(Math.max(next.spendToAchieve - c.total_spent, 0))} para ${next.name} (${next.percent}%)` };
      }
      break;
    }
    case "rewards": {
      const s = c.settings as RewardsSettings;
      v.primary = { label: label("primary", "Seus pontos"), value: String(c.balance) };
      v.catalog = s.catalog.map((i) => ({ name: i.name, cost: i.cost, can: c.balance >= i.cost }));
      const next = s.catalog.filter((i) => i.cost > c.balance).sort((a, b) => a.cost - b.cost)[0];
      if (next) v.progress = { pct: (c.balance / next.cost) * 100, caption: `Faltam ${next.cost - c.balance} pontos para ${next.name}` };
      v.fields.unshift({ label: "Como ganhar", value: s.earnMode === "visit" ? `${s.pointsPerVisit} por visita` : `1 a cada ${brl(s.spendPerPoint)}` });
      break;
    }
    case "gift":
      v.primary = { label: label("primary", "Saldo"), value: brl(c.balance) };
      break;
    case "multipass": {
      const s = c.settings as MultipassSettings;
      v.primary = { label: label("primary", `${s.serviceName} restantes`), value: String(c.visits_left) };
      break;
    }
    case "membership": {
      const s = c.settings as MembershipSettings;
      const plan = s.plans.find((p) => p.id === c.membership_plan);
      const active = c.membership_until && new Date(c.membership_until) > new Date();
      v.primary = { label: label("primary", "Assinatura"), value: active ? plan?.name ?? "Ativa" : "Inativa" };
      if (active) v.fields.unshift({ label: "Renova em", value: date(c.membership_until) });
      if (plan) v.fields.push({ label: "Benefícios", value: plan.benefits });
      break;
    }
    case "coupon": {
      const s = c.settings as CouponSettings;
      v.primary = { label: label("primary", "Seu cupom"), value: s.offer };
      v.fields.unshift({ label: "Situação", value: c.status === "used" ? "Utilizado" : "Disponível" });
      break;
    }
  }
  v.fields.unshift({ label: label("holder", "Cliente"), value: c.holder });
  return v;
}

/** Atalho: visão de um cartão completo carregado do banco. */
export function passViewOf(card: import("./cards").FullCard, promotion?: PassView["promotion"]): PassView {
  const t = card.template;
  return buildPassView({
    company: card.company,
    type: t.type, name: t.name, settings: t.settings, design: t.design, info: t.info,
    holder: card.customer.full_name, code: card.code, status: card.status, balance: Number(card.balance),
    stamps: card.stamps, rewards_available: card.rewards_available, visits_left: card.visits_left,
    total_spent: Number(card.total_spent), tier_index: card.tier_index, membership_plan: card.membership_plan,
    membership_until: card.membership_until, expires_at: card.expires_at,
  }, promotion);
}
