// Motor de regras puro: recebe estado do cartão + regras + operação
// e devolve o novo estado, as transações e os eventos. Sem I/O, testável.

import {
  EngineError,
  type CardState, type CardType, type EngineContext, type EngineEvent, type EngineResult,
  type Operation, type TemplateSettings, type TxDraft, type HappyHour, type Tier,
  type StampsSettings, type CashbackSettings, type DiscountSettings, type CouponSettings,
  type RewardsSettings, type MembershipSettings, type GiftSettings, type MultipassSettings,
} from "./types";

const TZ = "America/Sao_Paulo";

/** Dia da semana e minutos do dia no fuso de São Paulo. */
export function localClock(now: Date): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const wd = parts.find((p) => p.type === "weekday")!.value;
  const h = Number(parts.find((p) => p.type === "hour")!.value);
  const m = Number(parts.find((p) => p.type === "minute")!.value);
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd);
  return { day, minutes: h * 60 + m };
}

export function happyHourMultiplier(hours: HappyHour[] | undefined, now: Date): number {
  if (!hours?.length) return 1;
  const { day, minutes } = localClock(now);
  let best = 1;
  for (const hh of hours) {
    if (!hh.days.includes(day)) continue;
    const [sh, sm] = hh.start.split(":").map(Number);
    const [eh, em] = hh.end.split(":").map(Number);
    const s = sh * 60 + sm, e = eh * 60 + em;
    if (minutes >= s && minutes < e) best = Math.max(best, hh.multiplier);
  }
  return best;
}

/** Nível pelo gasto acumulado (tiers ordenados por spendToAchieve). */
export function tierFor(tiers: Tier[], spent: number): number {
  let idx = 0;
  const sorted = [...tiers].map((t, i) => ({ t, i })).sort((a, b) => a.t.spendToAchieve - b.t.spendToAchieve);
  for (const { t, i } of sorted) if (spent >= t.spendToAchieve) idx = i;
  return idx;
}

const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86400000);

function lotExpiry(settings: TemplateSettings, now: Date): string | null {
  return settings.pointsLifetimeDays ? addDays(now, settings.pointsLifetimeDays).toISOString() : null;
}

function assertActive(state: CardState, now: Date) {
  if (state.status === "blocked") throw new EngineError("blocked", "Cartão bloqueado.");
  if (state.status === "used") throw new EngineError("used", "Cartão já utilizado.");
  if (state.status === "expired" || (state.expiresAt && new Date(state.expiresAt) <= now))
    throw new EngineError("expired", "Cartão vencido.");
}

const brl = (c: number) =>
  (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Unidade do saldo para mensagens. */
export function balanceLabel(type: CardType, value: number): string {
  if (type === "cashback" || type === "gift") return brl(value);
  if (type === "rewards") return `${value} ponto${value === 1 ? "" : "s"}`;
  return String(value);
}

export function applyOperation(
  type: CardType,
  settings: TemplateSettings,
  current: CardState,
  op: Operation,
  ctx: EngineContext,
): EngineResult {
  const now = ctx.now;
  const s: CardState = { ...current };
  const txs: TxDraft[] = [];
  const events: EngineEvent[] = [];
  const newLots: EngineResult["newLots"] = [];
  let consume = 0;
  let discountToApply = 0;
  let message = "";

  // Bônus de sistema funcionam mesmo antes da 1ª compra; cartões inativos não recebem.
  assertActive(s, now);

  const markPurchase = (amount: number) => {
    if (!s.firstPurchaseAt) { s.firstPurchaseAt = now.toISOString(); events.push({ type: "first_purchase" }); }
    s.totalSpent += amount;
  };

  const tierUpdate = (tiers: Tier[]) => {
    // com janela (ex.: 12 meses) usa o gasto da janela + a compra atual
    const base = settings.tierWindowDays != null && ctx.spendInWindow != null
      ? ctx.spendInWindow + (s.totalSpent - current.totalSpent)
      : s.totalSpent;
    const next = tierFor(tiers, base);
    if (next !== s.tierIndex) {
      if (next > s.tierIndex) events.push({ type: "tier_up", from: s.tierIndex, to: next, tierName: tiers[next].name });
      txs.push({ kind: "tier_change", meta: { from: s.tierIndex, to: next, tier: tiers[next].name } });
      s.tierIndex = next;
    }
  };

  const requireAmount = (amount: number) => {
    if (!Number.isInteger(amount) || amount < 0) throw new EngineError("amount", "Valor inválido.");
    if (settings.requirePurchaseAmount && amount <= 0)
      throw new EngineError("amount_required", "Informe o valor da compra.");
  };

  if (op.op === "bonus") {
    if (op.amount <= 0) throw new EngineError("amount", "Bônus deve ser positivo.");
    const kind = op.reason;
    if (type === "stamps") {
      const st = settings as StampsSettings;
      s.stamps += op.amount;
      const ready = Math.floor(s.stamps / st.stampsRequired);
      if (ready > 0) { s.stamps -= ready * st.stampsRequired; s.rewardsAvailable += ready; events.push({ type: "reward_ready", count: s.rewardsAvailable }); }
      txs.push({ kind, stamps_delta: op.amount });
      message = `+${op.amount} selo(s)`;
    } else if (type === "multipass") {
      s.visitsLeft += op.amount;
      txs.push({ kind, visits_delta: op.amount });
      message = `+${op.amount} visita(s)`;
    } else if (type === "cashback" || type === "rewards" || type === "gift") {
      s.balance += op.amount;
      newLots.push({ amount: op.amount, expires_at: type === "gift" ? null : lotExpiry(settings, now) });
      txs.push({ kind, balance_delta: op.amount });
      message = `+${balanceLabel(type, op.amount)}`;
      if (type === "rewards") events.push({ type: "points_reached", balance: s.balance });
    } else {
      throw new EngineError("unsupported", "Este tipo de cartão não acumula bônus.");
    }
    return { state: s, txs, newLots, consume, discountToApply, message, events };
  }

  switch (type) {
    // ---------------------------------------------------------- SELOS
    case "stamps": {
      const st = settings as StampsSettings;
      if (op.op === "purchase") {
        requireAmount(op.amount);
        if (st.minPurchase && op.amount < st.minPurchase)
          throw new EngineError("min_purchase", `Compra mínima de ${brl(st.minPurchase)} para ganhar selo.`);
        const mult = happyHourMultiplier(st.happyHours, now);
        const gained = st.stampsPerVisit * mult;
        markPurchase(op.amount);
        s.stamps += gained;
        const ready = Math.floor(s.stamps / st.stampsRequired);
        if (ready > 0) {
          s.stamps -= ready * st.stampsRequired;
          s.rewardsAvailable += ready;
          events.push({ type: "reward_ready", count: s.rewardsAvailable });
        }
        txs.push({ kind: "purchase", purchase_amount: op.amount, stamps_delta: gained, meta: { multiplier: mult } });
        message = `+${gained} selo(s)${mult > 1 ? " (happy hour)" : ""}. ${s.stamps}/${st.stampsRequired}` +
          (s.rewardsAvailable ? ` · ${s.rewardsAvailable} prêmio(s) disponível(is)` : "");
      } else if (op.op === "reward_redeem") {
        if (s.rewardsAvailable < 1) throw new EngineError("no_reward", "Nenhum prêmio disponível.");
        s.rewardsAvailable -= 1;
        txs.push({ kind: "reward_redeem", meta: { reward: st.rewardName } });
        message = `Prêmio entregue: ${st.rewardName}`;
      } else throw unsupported(type, op.op);
      break;
    }

    // ------------------------------------------------------- CASHBACK
    case "cashback": {
      const st = settings as CashbackSettings;
      if (op.op === "purchase" || op.op === "redeem") {
        const amount = op.op === "purchase" ? op.amount : 0;
        const redeem = op.op === "purchase" ? (op.redeem ?? 0) : op.amount;
        if (op.op === "purchase") requireAmount(amount);
        if (redeem < 0 || !Number.isInteger(redeem)) throw new EngineError("amount", "Valor de resgate inválido.");
        if (redeem > s.balance) throw new EngineError("insufficient_balance", `Saldo insuficiente (${brl(s.balance)}).`);
        if (op.op === "purchase" && redeem > 0) {
          const max = Math.floor((amount * st.maxRedeemPercent) / 100);
          if (redeem > max) throw new EngineError("redeem_limit", `Resgate máximo nesta compra: ${brl(max)}.`);
        }
        if (redeem > 0) {
          s.balance -= redeem;
          consume = redeem;
          discountToApply = redeem;
          txs.push({ kind: "redeem", balance_delta: -redeem, meta: { purchase: amount || null } });
        }
        if (op.op === "purchase") {
          // cashback não gera cashback: calcula sobre o que foi pago de fato
          const paid = Math.max(amount - redeem, 0);
          const tier = st.tiers[s.tierIndex] ?? st.tiers[0];
          const mult = happyHourMultiplier(st.happyHours, now);
          const earned = Math.floor((paid * tier.percent * mult) / 100);
          markPurchase(paid);
          txs.push({ kind: "purchase", purchase_amount: amount, meta: { paid, redeemed: redeem } });
          if (earned > 0) {
            s.balance += earned;
            newLots.push({ amount: earned, expires_at: lotExpiry(st, now) });
            txs.push({ kind: "earn", balance_delta: earned, meta: { percent: tier.percent, multiplier: mult, tier: tier.name } });
          }
          // novo nível vale a partir da PRÓXIMA compra
          tierUpdate(st.tiers);
          message = `Cashback +${brl(earned)} (${tier.percent}%${mult > 1 ? ` x${mult}` : ""})` +
            (redeem ? ` · resgatado ${brl(redeem)}` : "") + ` · saldo ${brl(s.balance)}`;
        } else {
          message = `Resgatado ${brl(redeem)} · saldo ${brl(s.balance)}`;
        }
      } else throw unsupported(type, op.op);
      break;
    }

    // ------------------------------------------------------- DESCONTO
    case "discount": {
      const st = settings as DiscountSettings;
      if (op.op !== "purchase") throw unsupported(type, op.op);
      requireAmount(op.amount);
      const tier = st.tiers[s.tierIndex] ?? st.tiers[0];
      discountToApply = Math.floor((op.amount * tier.percent) / 100);
      markPurchase(op.amount - discountToApply);
      txs.push({ kind: "purchase", purchase_amount: op.amount, meta: { discount: discountToApply, percent: tier.percent } });
      txs.push({ kind: "discount_apply", meta: { amount: discountToApply, percent: tier.percent, tier: tier.name } });
      tierUpdate(st.tiers);
      message = `Aplicar desconto de ${tier.percent}%: ${brl(discountToApply)} · total ${brl(op.amount - discountToApply)}`;
      break;
    }

    // --------------------------------------------------------- CUPOM
    case "coupon": {
      const st = settings as CouponSettings;
      if (op.op !== "coupon_redeem" && op.op !== "purchase") throw unsupported(type, op.op);
      const amount = op.op === "purchase" ? op.amount : 0;
      if (st.discountKind === "percent") discountToApply = Math.floor((amount * st.value) / 100);
      else if (st.discountKind === "amount") discountToApply = Math.min(st.value, amount || st.value);
      if (amount) markPurchase(amount - discountToApply);
      if (amount) txs.push({ kind: "purchase", purchase_amount: amount });
      txs.push({ kind: "coupon_redeem", meta: { offer: st.offer, discount: discountToApply } });
      s.status = "used";
      message = `Cupom usado: ${st.offer}` + (discountToApply ? ` · desconto ${brl(discountToApply)}` : "");
      break;
    }

    // --------------------------------------------------- RECOMPENSAS
    case "rewards": {
      const st = settings as RewardsSettings;
      if (op.op === "purchase") {
        requireAmount(op.amount);
        const mult = happyHourMultiplier(st.happyHours, now);
        let pts = st.earnMode === "visit" ? st.pointsPerVisit : Math.floor(op.amount / Math.max(st.spendPerPoint, 1));
        const first = !s.firstPurchaseAt && st.firstVisitBonus > 0 ? st.firstVisitBonus : 0;
        pts = pts * mult + first;
        markPurchase(op.amount);
        txs.push({ kind: "purchase", purchase_amount: op.amount });
        if (pts > 0) {
          s.balance += pts;
          newLots.push({ amount: pts, expires_at: lotExpiry(st, now) });
          txs.push({ kind: "earn", balance_delta: pts, meta: { multiplier: mult, firstVisitBonus: first } });
          events.push({ type: "points_reached", balance: s.balance });
        }
        message = `+${pts} ponto(s) · saldo ${s.balance}`;
      } else if (op.op === "reward_redeem") {
        const item = st.catalog.find((c) => c.id === op.itemId);
        if (!item) throw new EngineError("no_item", "Escolha um prêmio do catálogo.");
        if (s.balance < item.cost) throw new EngineError("insufficient_balance", `Faltam ${item.cost - s.balance} ponto(s).`);
        s.balance -= item.cost;
        consume = item.cost;
        txs.push({ kind: "reward_redeem", balance_delta: -item.cost, meta: { item: item.name, itemId: item.id } });
        message = `Prêmio entregue: ${item.name} · saldo ${s.balance}`;
      } else throw unsupported(type, op.op);
      break;
    }

    // ---------------------------------------------------- ASSINATURA
    case "membership": {
      const st = settings as MembershipSettings;
      if (op.op === "membership_renew") {
        const plan = st.plans.find((p) => p.id === op.planId);
        if (!plan) throw new EngineError("no_plan", "Plano não encontrado.");
        const base = s.membershipUntil && new Date(s.membershipUntil) > now ? new Date(s.membershipUntil) : now;
        s.membershipPlan = plan.id;
        s.membershipUntil = addDays(base, plan.periodDays).toISOString();
        txs.push({ kind: "membership_renew", purchase_amount: plan.price, meta: { plan: plan.name, until: s.membershipUntil } });
        markPurchase(plan.price);
        message = `${plan.name} ativo até ${new Date(s.membershipUntil).toLocaleDateString("pt-BR", { timeZone: TZ })}`;
      } else if (op.op === "membership_use") {
        const plan = st.plans.find((p) => p.id === s.membershipPlan);
        if (!plan || !s.membershipUntil || new Date(s.membershipUntil) <= now)
          throw new EngineError("membership_inactive", "Assinatura inativa ou vencida.");
        const used = ctx.usesInPeriod ?? 0;
        if (plan.usageLimit > 0 && used >= plan.usageLimit)
          throw new EngineError("usage_limit", `Limite de ${plan.usageLimit} uso(s) por ${periodLabel(plan.usagePeriod)} atingido.`);
        txs.push({ kind: "membership_use", meta: { plan: plan.name } });
        message = `Uso registrado (${used + 1}/${plan.usageLimit || "∞"} no ${periodLabel(plan.usagePeriod)})`;
      } else throw unsupported(type, op.op);
      break;
    }

    // ------------------------------------------------------ GIFT CARD
    case "gift": {
      const st = settings as GiftSettings;
      if (op.op === "gift_load") {
        if (op.amount <= 0) throw new EngineError("amount", "Valor inválido.");
        s.balance += op.amount;
        newLots.push({ amount: op.amount, expires_at: null });
        txs.push({ kind: "gift_load", balance_delta: op.amount });
        message = `Carregado ${brl(op.amount)} · saldo ${brl(s.balance)}`;
      } else if (op.op === "gift_spend" || op.op === "purchase") {
        const amount = op.op === "gift_spend" ? op.amount : (op.redeem ?? op.amount);
        if (amount <= 0) throw new EngineError("amount", "Valor inválido.");
        if (amount > s.balance) throw new EngineError("insufficient_balance", `Saldo insuficiente (${brl(s.balance)}).`);
        if (!st.allowPartial && amount !== s.balance)
          throw new EngineError("partial_not_allowed", "Este gift card deve ser usado de uma vez.");
        s.balance -= amount;
        consume = amount;
        discountToApply = amount;
        txs.push({ kind: "gift_spend", balance_delta: -amount });
        if (s.balance === 0 && !st.allowPartial) s.status = "used";
        message = `Usado ${brl(amount)} · saldo ${brl(s.balance)}`;
      } else throw unsupported(type, op.op);
      break;
    }

    // ------------------------------------------------------ MULTIPASS
    case "multipass": {
      const st = settings as MultipassSettings;
      if (op.op === "visit_load") {
        const pkg = st.packages.find((p) => p.id === op.packageId);
        if (!pkg) throw new EngineError("no_package", "Pacote não encontrado.");
        s.visitsLeft += pkg.visits;
        markPurchase(pkg.price);
        txs.push({ kind: "visit_load", purchase_amount: pkg.price, visits_delta: pkg.visits, meta: { package: pkg.name } });
        message = `+${pkg.visits} ${st.serviceName.toLowerCase()}(s) · restam ${s.visitsLeft}`;
      } else if (op.op === "visit_use") {
        const n = op.visits ?? 1;
        if (n < 1) throw new EngineError("amount", "Quantidade inválida.");
        if (s.visitsLeft < n) throw new EngineError("no_visits", `Restam apenas ${s.visitsLeft}.`);
        s.visitsLeft -= n;
        txs.push({ kind: "visit_use", visits_delta: -n });
        message = `Usado ${n} · restam ${s.visitsLeft}`;
      } else throw unsupported(type, op.op);
      break;
    }
  }

  return { state: s, txs, newLots, consume, discountToApply, message, events };
}

function periodLabel(p: "day" | "week" | "month") {
  return p === "day" ? "dia" : p === "week" ? "semana" : "mês";
}

function unsupported(type: CardType, op: string) {
  return new EngineError("unsupported", `Operação "${op}" não se aplica a cartões do tipo ${type}.`);
}

/** Início do período corrente para limite de uso da assinatura. */
export function periodStart(period: "day" | "week" | "month", now: Date): Date {
  const local = new Date(now.toLocaleString("en-US", { timeZone: TZ }));
  const offset = now.getTime() - local.getTime();
  const d = new Date(local);
  d.setHours(0, 0, 0, 0);
  if (period === "week") d.setDate(d.getDate() - d.getDay());
  if (period === "month") d.setDate(1);
  return new Date(d.getTime() + offset);
}

/** Validade do cartão na emissão. */
export function cardExpiry(settings: TemplateSettings, now: Date): string | null {
  const e = settings.expiration;
  if (e.mode === "fixed" && e.date) return new Date(e.date).toISOString();
  if (e.mode === "after_issue" && e.days) return addDays(now, e.days).toISOString();
  if ((settings as CouponSettings).validDays && "offer" in settings)
    return addDays(now, (settings as CouponSettings).validDays!).toISOString();
  return null;
}

/** Operações disponíveis no scanner para cada tipo. */
export function scannerActions(type: CardType): { op: Operation["op"]; label: string }[] {
  switch (type) {
    case "stamps": return [{ op: "purchase", label: "Dar selo" }, { op: "reward_redeem", label: "Entregar prêmio" }];
    case "cashback": return [{ op: "purchase", label: "Registrar compra" }, { op: "redeem", label: "Usar saldo" }];
    case "discount": return [{ op: "purchase", label: "Aplicar desconto" }];
    case "coupon": return [{ op: "coupon_redeem", label: "Usar cupom" }];
    case "rewards": return [{ op: "purchase", label: "Dar pontos" }, { op: "reward_redeem", label: "Trocar prêmio" }];
    case "membership": return [{ op: "membership_use", label: "Registrar uso" }, { op: "membership_renew", label: "Renovar plano" }];
    case "gift": return [{ op: "gift_spend", label: "Usar saldo" }, { op: "gift_load", label: "Carregar" }];
    case "multipass": return [{ op: "visit_use", label: "Usar visita" }, { op: "visit_load", label: "Vender pacote" }];
  }
}
