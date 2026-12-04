import { describe, it, expect } from "vitest";
import { applyOperation, happyHourMultiplier, tierFor, periodStart } from "./engine";
import { defaultSettings } from "./defaults";
import type { CardState, CashbackSettings, StampsSettings, RewardsSettings, MembershipSettings, GiftSettings, MultipassSettings } from "./types";

const base = (): CardState => ({
  status: "active", balance: 0, stamps: 0, rewardsAvailable: 0, visitsLeft: 0,
  totalSpent: 0, tierIndex: 0, membershipPlan: null, membershipUntil: null, expiresAt: null, firstPurchaseAt: null,
});
// quarta-feira 12:00 em São Paulo
const now = new Date("2026-11-04T15:00:00Z");

describe("cashback", () => {
  const st = defaultSettings("cashback") as CashbackSettings;

  it("credita 3% no Bronze e cria lote com validade", () => {
    const r = applyOperation("cashback", st, base(), { op: "purchase", amount: 12000 }, { now });
    expect(r.state.balance).toBe(360);
    expect(r.newLots[0].amount).toBe(360);
    expect(r.newLots[0].expires_at).not.toBeNull();
  });

  it("cashback não gera cashback e respeita saldo", () => {
    const s = { ...base(), balance: 1000 };
    const r = applyOperation("cashback", st, s, { op: "purchase", amount: 10000, redeem: 1000 }, { now });
    expect(r.consume).toBe(1000);
    expect(r.discountToApply).toBe(1000);
    expect(r.state.balance).toBe(270); // 3% de 90,00
    expect(() => applyOperation("cashback", st, s, { op: "redeem", amount: 2000 }, { now })).toThrow(/Saldo insuficiente/);
  });

  it("sobe de nível só a partir da próxima compra", () => {
    const s = { ...base(), totalSpent: 95000 };
    const r = applyOperation("cashback", { ...st, tierWindowDays: null }, s, { op: "purchase", amount: 10000 }, { now });
    expect(r.state.balance).toBe(300);      // ainda 3%
    expect(r.state.tierIndex).toBe(1);      // virou Prata
    expect(r.events.some((e) => e.type === "tier_up")).toBe(true);
    const r2 = applyOperation("cashback", { ...st, tierWindowDays: null }, r.state, { op: "purchase", amount: 10000 }, { now });
    expect(r2.state.balance - r.state.balance).toBe(500);
  });

  it("exige valor quando configurado", () => {
    expect(() => applyOperation("cashback", st, base(), { op: "purchase", amount: 0 }, { now })).toThrow(/valor/);
  });

  it("recusa cartão vencido", () => {
    const s = { ...base(), expiresAt: "2026-01-01T00:00:00Z" };
    expect(() => applyOperation("cashback", st, s, { op: "purchase", amount: 100 }, { now })).toThrow(/vencido/);
  });
});

describe("selos", () => {
  const st = { ...(defaultSettings("stamps") as StampsSettings), stampsRequired: 3 };

  it("completa a cartela e gera prêmio", () => {
    let s = base();
    for (let i = 0; i < 3; i++) s = applyOperation("stamps", st, s, { op: "purchase", amount: 5000 }, { now }).state;
    expect(s.stamps).toBe(0);
    expect(s.rewardsAvailable).toBe(1);
    const r = applyOperation("stamps", st, s, { op: "reward_redeem" }, { now });
    expect(r.state.rewardsAvailable).toBe(0);
  });

  it("selo em dobro no happy hour", () => {
    const hh = { ...st, happyHours: [{ days: [3], start: "11:00", end: "14:00", multiplier: 2 }] };
    expect(happyHourMultiplier(hh.happyHours, now)).toBe(2);
    const r = applyOperation("stamps", hh, base(), { op: "purchase", amount: 5000 }, { now });
    expect(r.state.stamps).toBe(2);
  });
});

describe("demais tipos", () => {
  it("recompensas por gasto e troca no catálogo", () => {
    const st = { ...(defaultSettings("rewards") as RewardsSettings), earnMode: "spend" as const, spendPerPoint: 1000 };
    const r = applyOperation("rewards", st, base(), { op: "purchase", amount: 8500 }, { now });
    expect(r.state.balance).toBe(8);
    const r2 = applyOperation("rewards", st, r.state, { op: "reward_redeem", itemId: "r2" }, { now });
    expect(r2.state.balance).toBe(0);
    expect(r2.consume).toBe(8);
  });

  it("assinatura respeita limite de uso", () => {
    const st = defaultSettings("membership") as MembershipSettings;
    const s = applyOperation("membership", st, base(), { op: "membership_renew", planId: "p1" }, { now }).state;
    expect(s.membershipUntil).not.toBeNull();
    expect(() => applyOperation("membership", st, s, { op: "membership_use" }, { now, usesInPeriod: 4 })).toThrow(/Limite/);
    expect(applyOperation("membership", st, s, { op: "membership_use" }, { now, usesInPeriod: 1 }).txs[0].kind).toBe("membership_use");
  });

  it("gift card parcial", () => {
    const st = defaultSettings("gift") as GiftSettings;
    const s = applyOperation("gift", st, base(), { op: "gift_load", amount: 10000 }, { now }).state;
    const r = applyOperation("gift", st, s, { op: "gift_spend", amount: 4000 }, { now });
    expect(r.state.balance).toBe(6000);
  });

  it("multipass", () => {
    const st = defaultSettings("multipass") as MultipassSettings;
    const s = applyOperation("multipass", st, base(), { op: "visit_load", packageId: "m1" }, { now }).state;
    expect(s.visitsLeft).toBe(10);
    expect(applyOperation("multipass", st, s, { op: "visit_use" }, { now }).state.visitsLeft).toBe(9);
  });

  it("cupom é de uso único", () => {
    const st = defaultSettings("coupon");
    const r = applyOperation("coupon", st, base(), { op: "purchase", amount: 10000 }, { now });
    expect(r.discountToApply).toBe(1000);
    expect(r.state.status).toBe("used");
    expect(() => applyOperation("coupon", st, r.state, { op: "coupon_redeem" }, { now })).toThrow(/utilizado/);
  });

  it("desconto por nível", () => {
    const st = defaultSettings("discount");
    const r = applyOperation("discount", st, base(), { op: "purchase", amount: 20000 }, { now });
    expect(r.discountToApply).toBe(1000);
  });
});

describe("utilitários", () => {
  it("tierFor", () => {
    const t = (defaultSettings("cashback") as CashbackSettings).tiers;
    expect(tierFor(t, 0)).toBe(0);
    expect(tierFor(t, 100000)).toBe(1);
    expect(tierFor(t, 999999)).toBe(2);
  });
  it("periodStart mês em SP", () => {
    expect(periodStart("month", now).toISOString()).toBe("2026-11-01T03:00:00.000Z");
  });
});
