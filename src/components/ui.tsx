"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";

/** Carrega dados de uma rota GET com recarga manual. */
export function useData<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    try { setData(await api<T>(url)); setError(""); } catch (e) { setError((e as Error).message); }
    setLoading(false);
  }, [url]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function Tabs({ tabs, value, onChange }: { tabs: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={value === k} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  );
}

export function Notice({ msg }: { msg: { type: "error" | "success"; text: string } | null }) {
  if (!msg) return null;
  return <div className={`alert ${msg.type}`} role={msg.type === "error" ? "alert" : "status"} style={{ marginBottom: 14 }}>{msg.text}</div>;
}

export function useNotice() {
  const [msg, setMsg] = useState<{ type: "error" | "success"; text: string } | null>(null);
  useEffect(() => { if (msg?.type === "success") { const t = setTimeout(() => setMsg(null), 3500); return () => clearTimeout(t); } }, [msg]);
  return {
    msg,
    ok: (text: string) => setMsg({ type: "success", text }),
    err: (e: unknown) => setMsg({ type: "error", text: e instanceof Error ? e.message : String(e) }),
    clear: () => setMsg(null),
  };
}

/** Barras simples em SVG (sem biblioteca). */
export function Bars({ data, format, label }: { data: { x: string; y: number }[]; format: (n: number) => string; label: string }) {
  const max = Math.max(1, ...data.map((d) => d.y));
  const w = 100 / Math.max(data.length, 1);
  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" style={{ width: "100%", height: 160, display: "block" }} role="img" aria-label={label}>
        {data.map((d, i) => {
          const h = (d.y / max) * 38;
          return <rect key={d.x} x={i * w + w * 0.15} y={40 - h} width={w * 0.7} height={h} rx={0.6} fill="var(--accent)"><title>{`${d.x}: ${format(d.y)}`}</title></rect>;
        })}
      </svg>
      <figcaption className="row small mute" style={{ justifyContent: "space-between", marginTop: 6 }}>
        <span>{data[0]?.x}</span><span>máx. {format(max)}</span><span>{data[data.length - 1]?.x}</span>
      </figcaption>
    </figure>
  );
}
