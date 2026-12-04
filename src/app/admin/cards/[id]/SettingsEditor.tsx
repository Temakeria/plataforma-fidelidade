"use client";
import { Field } from "@/components/ui";
import { toCents, centsToInput } from "@/lib/client";

type Upd = (patch: Record<string, unknown>) => void;
const uid = () => Math.random().toString(36).slice(2, 8);

function Money({ value, onChange }: { value: number; onChange: (c: number) => void }) {
  return <input className="input" inputMode="decimal" defaultValue={centsToInput(value ?? 0)} onBlur={(e) => onChange(toCents(e.target.value) || 0)} />;
}

function Rows<T extends Record<string, any>>({ items, onChange, empty, render, max, addLabel }: {
  items: T[]; onChange: (v: T[]) => void; empty: () => T; render: (it: T, set: (p: Partial<T>) => void) => React.ReactNode; max?: number; addLabel: string;
}) {
  return (
    <div className="stack">
      <div className="listedit">
        {items.map((it, i) => (
          <div className="item" key={it.id ?? i}>
            {render(it, (p) => { const c = [...items]; c[i] = { ...it, ...p }; onChange(c); })}
            <button className="btn ghost" disabled={items.length <= 1} onClick={() => onChange(items.filter((_, j) => j !== i))}>Remover</button>
          </div>
        ))}
      </div>
      {(!max || items.length < max) && <div><button className="btn" onClick={() => onChange([...items, empty()])}>{addLabel}</button></div>}
    </div>
  );
}

function Tiers({ s, onChange, label }: { s: any; onChange: Upd; label: string }) {
  return (
    <section className="panel stack">
      <h3>Níveis</h3>
      <p className="small mute">O cliente sobe de nível pelo gasto acumulado. O novo {label} vale a partir da compra seguinte.</p>
      <Rows items={s.tiers} max={6} addLabel="Adicionar nível" onChange={(tiers) => onChange({ tiers })}
        empty={() => ({ name: "Novo nível", spendToAchieve: (s.tiers.at(-1)?.spendToAchieve ?? 0) + 100000, percent: (s.tiers.at(-1)?.percent ?? 0) + 1 })}
        render={(t, set) => (<>
          <Field label="Nome"><input className="input" value={t.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Gasto para chegar (R$)"><Money value={t.spendToAchieve} onChange={(v) => set({ spendToAchieve: v })} /></Field>
          <Field label={`${label} (%)`}><input className="input" type="number" min={0} max={100} step={0.5} value={t.percent} onChange={(e) => set({ percent: Number(e.target.value) })} /></Field>
        </>)} />
      {s.tierWindowDays !== undefined && (
        <Field label="Contar gasto dos últimos (dias)" hint="Vazio = gasto de sempre. 365 = cliente precisa manter o gasto no último ano.">
          <input className="input" type="number" min={30} value={s.tierWindowDays ?? ""} onChange={(e) => onChange({ tierWindowDays: e.target.value ? Number(e.target.value) : null })} />
        </Field>
      )}
    </section>
  );
}

export default function SettingsEditor({ type, s, onChange }: { type: string; s: any; onChange: Upd }) {
  switch (type) {
    case "stamps":
      return (
        <div className="grid2">
          <Field label="Selos para o prêmio (1 a 30)"><input className="input" type="number" min={1} max={30} value={s.stampsRequired} onChange={(e) => onChange({ stampsRequired: Math.min(30, Math.max(1, Number(e.target.value))) })} /></Field>
          <Field label="Selos por visita"><input className="input" type="number" min={1} max={10} value={s.stampsPerVisit} onChange={(e) => onChange({ stampsPerVisit: Math.max(1, Number(e.target.value)) })} /></Field>
          <Field label="Prêmio"><input className="input" value={s.rewardName} onChange={(e) => onChange({ rewardName: e.target.value })} /></Field>
          <Field label="Compra mínima para ganhar selo (R$)" hint="0 = qualquer valor"><Money value={s.minPurchase} onChange={(v) => onChange({ minPurchase: v })} /></Field>
        </div>
      );
    case "cashback":
      return (
        <div className="stack">
          <Tiers s={s} onChange={onChange} label="Cashback" />
          <Field label="Quanto da conta pode ser pago com cashback (%)" hint="100 = o cliente pode usar todo o saldo"><input className="input" type="number" min={1} max={100} value={s.maxRedeemPercent} onChange={(e) => onChange({ maxRedeemPercent: Number(e.target.value) })} /></Field>
        </div>
      );
    case "discount":
      return <Tiers s={s} onChange={onChange} label="Desconto" />;
    case "coupon":
      return (
        <div className="grid2">
          <Field label="Oferta (aparece no cartão)"><input className="input" value={s.offer} onChange={(e) => onChange({ offer: e.target.value })} /></Field>
          <Field label="Tipo de benefício">
            <select className="input" value={s.discountKind} onChange={(e) => onChange({ discountKind: e.target.value })}>
              <option value="percent">Porcentagem</option><option value="amount">Valor fixo</option><option value="item">Item grátis</option>
            </select>
          </Field>
          {s.discountKind === "percent" && <Field label="Desconto (%)"><input className="input" type="number" min={1} max={100} value={s.value} onChange={(e) => onChange({ value: Number(e.target.value) })} /></Field>}
          {s.discountKind === "amount" && <Field label="Desconto (R$)"><Money value={s.value} onChange={(v) => onChange({ value: v })} /></Field>}
          <Field label="Vale por (dias após o cadastro)"><input className="input" type="number" min={1} value={s.validDays ?? ""} onChange={(e) => onChange({ validDays: e.target.value ? Number(e.target.value) : null })} /></Field>
        </div>
      );
    case "rewards":
      return (
        <div className="stack">
          <div className="grid2">
            <Field label="Como o cliente ganha pontos">
              <select className="input" value={s.earnMode} onChange={(e) => onChange({ earnMode: e.target.value })}>
                <option value="visit">Por visita</option><option value="spend">Por valor gasto</option>
              </select>
            </Field>
            {s.earnMode === "visit"
              ? <Field label="Pontos por visita"><input className="input" type="number" min={1} value={s.pointsPerVisit} onChange={(e) => onChange({ pointsPerVisit: Number(e.target.value) })} /></Field>
              : <Field label="1 ponto a cada (R$)"><Money value={s.spendPerPoint} onChange={(v) => onChange({ spendPerPoint: Math.max(v, 1) })} /></Field>}
            <Field label="Bônus na primeira visita (pontos)"><input className="input" type="number" min={0} value={s.firstVisitBonus} onChange={(e) => onChange({ firstVisitBonus: Number(e.target.value) })} /></Field>
          </div>
          <section className="panel stack">
            <h3>Catálogo de prêmios</h3>
            <Rows items={s.catalog} addLabel="Adicionar prêmio" onChange={(catalog) => onChange({ catalog })} empty={() => ({ id: uid(), name: "", cost: 10 })}
              render={(c, set) => (<>
                <Field label="Prêmio"><input className="input" value={c.name} onChange={(e) => set({ name: e.target.value })} /></Field>
                <Field label="Pontos"><input className="input" type="number" min={1} value={c.cost} onChange={(e) => set({ cost: Number(e.target.value) })} /></Field>
              </>)} />
          </section>
        </div>
      );
    case "membership":
      return (
        <section className="panel stack">
          <h3>Planos</h3>
          <p className="small mute">A cobrança é feita no caixa; o scanner registra a renovação. Pagamento online entra numa próxima fase.</p>
          <Rows items={s.plans} addLabel="Adicionar plano" onChange={(plans) => onChange({ plans })}
            empty={() => ({ id: uid(), name: "Novo plano", price: 4990, periodDays: 30, usageLimit: 4, usagePeriod: "month", benefits: "" })}
            render={(p, set) => (<>
              <Field label="Nome"><input className="input" value={p.name} onChange={(e) => set({ name: e.target.value })} /></Field>
              <Field label="Preço (R$)"><Money value={p.price} onChange={(v) => set({ price: v })} /></Field>
              <Field label="Duração (dias)"><input className="input" type="number" min={1} value={p.periodDays} onChange={(e) => set({ periodDays: Number(e.target.value) })} /></Field>
              <Field label="Usos permitidos" hint="0 = ilimitado"><input className="input" type="number" min={0} value={p.usageLimit} onChange={(e) => set({ usageLimit: Number(e.target.value) })} /></Field>
              <Field label="Por"><select className="input" value={p.usagePeriod} onChange={(e) => set({ usagePeriod: e.target.value })}><option value="day">dia</option><option value="week">semana</option><option value="month">mês</option></select></Field>
              <Field label="Benefícios"><input className="input" value={p.benefits} onChange={(e) => set({ benefits: e.target.value })} /></Field>
            </>)} />
        </section>
      );
    case "gift":
      return (
        <div className="stack">
          <Field label="Valores sugeridos (R$, separados por vírgula ou ponto e vírgula)">
            <input className="input" defaultValue={s.presetValues.map(centsToInput).join("; ")} onBlur={(e) => onChange({ presetValues: e.target.value.split(";").map((v) => toCents(v)).filter((v) => v > 0) })} />
          </Field>
          <label className="check"><input type="checkbox" checked={s.allowPartial} onChange={(e) => onChange({ allowPartial: e.target.checked })} />Permitir usar o saldo aos poucos</label>
        </div>
      );
    case "multipass":
      return (
        <div className="stack">
          <Field label="Nome do serviço (ex.: Rodízio, Combo)"><input className="input" value={s.serviceName} onChange={(e) => onChange({ serviceName: e.target.value })} /></Field>
          <section className="panel stack">
            <h3>Pacotes</h3>
            <Rows items={s.packages} addLabel="Adicionar pacote" onChange={(packages) => onChange({ packages })} empty={() => ({ id: uid(), name: "", visits: 5, price: 0 })}
              render={(p, set) => (<>
                <Field label="Nome"><input className="input" value={p.name} onChange={(e) => set({ name: e.target.value })} /></Field>
                <Field label="Visitas"><input className="input" type="number" min={1} value={p.visits} onChange={(e) => set({ visits: Number(e.target.value) })} /></Field>
                <Field label="Preço (R$)"><Money value={p.price} onChange={(v) => set({ price: v })} /></Field>
              </>)} />
          </section>
        </div>
      );
  }
  return null;
}
