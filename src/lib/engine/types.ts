// Tipos do motor de regras. Valores monetários em CENTAVOS.

export type CardType =
  | "stamps" | "cashback" | "discount" | "coupon"
  | "rewards" | "membership" | "gift" | "multipass";

export const CARD_TYPE_LABELS: Record<CardType, string> = {
  stamps: "Selos",
  cashback: "Cashback",
  discount: "Desconto",
  coupon: "Cupom",
  rewards: "Recompensas",
  membership: "Assinatura",
  gift: "Gift card",
  multipass: "Multipass",
};

export const CARD_TYPE_DESCRIPTIONS: Record<CardType, string> = {
  stamps: "Selo a cada compra; ao completar, o cliente ganha o prêmio.",
  cashback: "Porcentagem da compra volta como saldo, com níveis progressivos.",
  discount: "Desconto fixo na hora, com níveis por gasto acumulado.",
  coupon: "Oferta de uso único para captar clientes novos.",
  rewards: "Pontos trocados por itens de um catálogo de prêmios.",
  membership: "Clube por assinatura com limite de uso por semana ou mês.",
  gift: "Cartão pré-pago com saldo, usado de uma vez ou aos poucos.",
  multipass: "Pacote pré-pago de visitas (ex.: 10 rodízios).",
};

export interface HappyHour {
  days: number[];        // 0 = domingo
  start: string;         // "15:00"
  end: string;           // "18:00"
  multiplier: number;    // 2 = em dobro
}

export interface Tier {
  name: string;
  spendToAchieve: number; // centavos acumulados
  percent: number;        // % de cashback ou desconto
}

export interface CardExpiration {
  mode: "unlimited" | "fixed" | "after_issue";
  date?: string;          // ISO, quando fixed
  days?: number;          // quando after_issue
}

export interface ReferralSettings {
  active: boolean;
  trigger: "install" | "first_purchase";
  referrerBonus: number;  // pontos/centavos/selos conforme o tipo
  refereeBonus: number;
}

export interface CommonSettings {
  expiration: CardExpiration;
  referral: ReferralSettings;
  happyHours: HappyHour[];
  welcomeBonus: number;    // pontos/centavos/selos na emissão
  birthdayBonus: number;
  requirePurchaseAmount: boolean;
  pointsLifetimeDays: number | null;  // validade de cada lote
  tierWindowDays: number | null;      // null = gasto acumulado de sempre
}

export interface StampsSettings extends CommonSettings {
  stampsRequired: number;  // 1..30
  stampsPerVisit: number;
  rewardName: string;
  minPurchase: number;     // centavos, 0 = qualquer valor
}

export interface CashbackSettings extends CommonSettings {
  tiers: Tier[];                 // 1..6
  maxRedeemPercent: number;      // % máximo da conta pagável com cashback (100 = sem limite)
}

export interface DiscountSettings extends CommonSettings {
  tiers: Tier[];
}

export interface CouponSettings extends CommonSettings {
  offer: string;
  discountKind: "percent" | "amount" | "item";
  value: number;                 // % ou centavos
  validDays: number | null;
  nurtureMessages: { afterHours: number; message: string }[];
}

export interface RewardItem { id: string; name: string; cost: number; }
export interface RewardsSettings extends CommonSettings {
  earnMode: "visit" | "spend";
  pointsPerVisit: number;
  spendPerPoint: number;         // centavos para 1 ponto
  firstVisitBonus: number;
  catalog: RewardItem[];
}

export interface MembershipPlan {
  id: string; name: string; price: number; periodDays: number;
  usageLimit: number;            // 0 = ilimitado
  usagePeriod: "day" | "week" | "month";
  benefits: string;
}
export interface MembershipSettings extends CommonSettings {
  plans: MembershipPlan[];
}

export interface GiftSettings extends CommonSettings {
  presetValues: number[];        // centavos
  allowPartial: boolean;
}

export interface MultipassPackage { id: string; name: string; visits: number; price: number; }
export interface MultipassSettings extends CommonSettings {
  packages: MultipassPackage[];
  serviceName: string;
}

export type TemplateSettings =
  | StampsSettings | CashbackSettings | DiscountSettings | CouponSettings
  | RewardsSettings | MembershipSettings | GiftSettings | MultipassSettings;

export interface CardState {
  status: "active" | "expired" | "blocked" | "used";
  balance: number;
  stamps: number;
  rewardsAvailable: number;
  visitsLeft: number;
  totalSpent: number;
  tierIndex: number;
  membershipPlan: string | null;
  membershipUntil: string | null;
  expiresAt: string | null;
  firstPurchaseAt: string | null;
}

export type Operation =
  | { op: "purchase"; amount: number; redeem?: number }      // compra (com resgate opcional de saldo)
  | { op: "redeem"; amount: number }                         // resgatar saldo sem compra registrada
  | { op: "reward_redeem"; itemId?: string }                 // selo: prêmio | recompensas: item do catálogo
  | { op: "gift_load"; amount: number }
  | { op: "gift_spend"; amount: number }
  | { op: "coupon_redeem" }
  | { op: "membership_use" }
  | { op: "membership_renew"; planId: string }
  | { op: "visit_use"; visits?: number }
  | { op: "visit_load"; packageId: string }
  | { op: "bonus"; amount: number; reason: "issue_bonus" | "birthday" | "referral" | "adjust" };

export interface EngineContext {
  now: Date;
  usesInPeriod?: number;   // membership: usos no período corrente
  spendInWindow?: number;  // gasto na janela de níveis, se tierWindowDays definido
}

export interface TxDraft {
  kind:
    | "issue_bonus" | "purchase" | "earn" | "redeem" | "stamp" | "reward_redeem"
    | "gift_load" | "gift_spend" | "coupon_redeem" | "discount_apply"
    | "membership_use" | "membership_renew" | "visit_use" | "visit_load"
    | "birthday" | "referral" | "adjust" | "tier_change";
  purchase_amount?: number;
  balance_delta?: number;
  stamps_delta?: number;
  visits_delta?: number;
  meta?: Record<string, unknown>;
}

export interface EngineResult {
  state: CardState;
  txs: TxDraft[];
  newLots: { amount: number; expires_at: string | null }[];
  consume: number;               // a consumir dos lotes (FIFO)
  discountToApply: number;       // centavos que o caixa deve abater na conta
  message: string;               // resumo para o caixa
  events: EngineEvent[];
}

export type EngineEvent =
  | { type: "reward_ready"; count: number }
  | { type: "tier_up"; from: number; to: number; tierName: string }
  | { type: "first_purchase" }
  | { type: "points_reached"; balance: number };

export class EngineError extends Error {
  constructor(public code: string, message: string) { super(message); }
}
