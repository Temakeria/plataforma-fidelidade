import type {
  CardType, CommonSettings, TemplateSettings,
} from "./types";

export const common = (): CommonSettings => ({
  expiration: { mode: "unlimited" },
  referral: { active: false, trigger: "first_purchase", referrerBonus: 0, refereeBonus: 0 },
  happyHours: [],
  welcomeBonus: 0,
  birthdayBonus: 0,
  requirePurchaseAmount: true,
  pointsLifetimeDays: null,
  tierWindowDays: null,
});

export function defaultSettings(type: CardType): TemplateSettings {
  const c = common();
  switch (type) {
    case "stamps":
      return { ...c, stampsRequired: 10, stampsPerVisit: 1, rewardName: "1 item grátis", minPurchase: 0 };
    case "cashback":
      return {
        ...c,
        pointsLifetimeDays: 180,
        tierWindowDays: 365,
        maxRedeemPercent: 100,
        tiers: [
          { name: "Bronze", spendToAchieve: 0, percent: 3 },
          { name: "Prata", spendToAchieve: 100000, percent: 5 },
          { name: "Ouro", spendToAchieve: 300000, percent: 7 },
        ],
      };
    case "discount":
      return { ...c, tiers: [{ name: "Cliente", spendToAchieve: 0, percent: 5 }] };
    case "coupon":
      return { ...c, offer: "10% na primeira visita", discountKind: "percent", value: 10, validDays: 30, nurtureMessages: [] };
    case "rewards":
      return {
        ...c, earnMode: "visit", pointsPerVisit: 1, spendPerPoint: 1000, firstVisitBonus: 0,
        catalog: [
          { id: "r1", name: "Refrigerante", cost: 3 },
          { id: "r2", name: "Sobremesa", cost: 8 },
          { id: "r3", name: "R$ 50 de desconto", cost: 20 },
        ],
      };
    case "membership":
      return {
        ...c, requirePurchaseAmount: false,
        plans: [{ id: "p1", name: "Clube", price: 4990, periodDays: 30, usageLimit: 4, usagePeriod: "month", benefits: "1 benefício por semana" }],
      };
    case "gift":
      return { ...c, presetValues: [5000, 10000, 15000, 20000], allowPartial: true };
    case "multipass":
      return {
        ...c, requirePurchaseAmount: false, serviceName: "Visita",
        packages: [{ id: "m1", name: "Pacote de 10", visits: 10, price: 89000 }],
      };
  }
}

export const defaultFormFields = () => [
  { key: "full_name", label: "Nome completo", type: "text", required: true, unique: false, builtin: true },
  { key: "phone", label: "Celular (WhatsApp)", type: "phone", required: true, unique: true, builtin: true },
  { key: "cpf", label: "CPF", type: "cpf", required: true, unique: true, builtin: true },
  { key: "email", label: "E-mail", type: "email", required: false, unique: false, builtin: true },
  { key: "birth_date", label: "Data de nascimento", type: "date", required: false, unique: false, builtin: true },
];

export type FormField = ReturnType<typeof defaultFormFields>[number];

export const defaultDesign = () => ({
  logoUrl: "",
  iconUrl: "",
  bannerUrl: "",
  background: "",   // vazio = usa as cores da empresa
  text: "",
  accent: "",
  showLogoOnForm: true,
  showBgOnForm: true,
  fieldLabels: {} as Record<string, string>,
});

export const defaultInfo = () => ({
  description: "",
  companyName: "",   // vazio = usa o nome da empresa
  links: [] as { type: "url" | "phone" | "email" | "address"; value: string; text: string }[],
  feedbackLinks: [] as { platform: string; url: string }[],
  terms: "",
  termsUrl: "",
  issuer: { name: "", email: "", phone: "" },
  privacyText: "Li e aceito a política de privacidade e autorizo o uso dos meus dados para o programa de fidelidade (LGPD).",
  marketingConsentText: "Quero receber ofertas por push, WhatsApp e e-mail.",
  phoneCountry: "55",
});
