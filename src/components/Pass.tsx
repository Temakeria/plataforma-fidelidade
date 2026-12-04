"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { PassView } from "@/lib/view";

export default function Pass({ view, newStamps = 0, showQr = true }: { view: PassView; newStamps?: number; showQr?: boolean }) {
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (showQr && view.code) QRCode.toDataURL(view.code, { margin: 0, width: 360, errorCorrectionLevel: "M" }).then(setQr);
  }, [view.code, showQr]);

  const style = {
    "--bg": view.design.background,
    "--fg": view.design.text,
    "--ac": view.design.accent,
  } as React.CSSProperties;
  const banner = view.promotion?.bannerUrl || view.design.bannerUrl;
  const inactive = view.status !== "active";

  return (
    <article className="pass" style={style} aria-label={`Cartão ${view.name}`}>
      <div className="pass-top">
        {view.logo ? <img src={view.logo} alt={view.companyName} /> : <span className="pass-logo-text">{view.companyName}</span>}
        {view.tier ? <span className="pass-tier">{view.tier}</span> : <span className="small" style={{ opacity: 0.7 }}>{view.name}</span>}
      </div>
      {banner && <img className="pass-banner" src={banner} alt="" />}
      <div className="pass-hero">
        <div className="pass-label">{view.primary.label}</div>
        <div className="pass-big">{view.primary.value}</div>
        {view.progress && (
          <>
            <div className="progress" role="progressbar" aria-valuenow={Math.round(view.progress.pct)} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ width: `${view.progress.pct}%` }} />
            </div>
            <div className="small" style={{ marginTop: 6, opacity: 0.8 }}>{view.progress.caption}</div>
          </>
        )}
        {inactive && <div className="small" style={{ marginTop: 8, color: "var(--ac)", fontWeight: 600 }}>{view.status === "used" ? "Cartão utilizado" : view.status === "expired" ? "Cartão vencido" : "Cartão bloqueado"}</div>}
      </div>
      {view.stamps && (
        <div className="seals" aria-label={`${view.stamps.filled} de ${view.stamps.required} selos`}>
          {Array.from({ length: view.stamps.required }, (_, i) => {
            const on = i < view.stamps!.filled;
            const fresh = on && i >= view.stamps!.filled - newStamps;
            return <span key={i} className={`seal${on ? " on" : ""}${fresh ? " new" : ""}`}>{on ? "" : i + 1}</span>;
          })}
        </div>
      )}
      {view.promotion && (
        <div style={{ padding: "0 18px 14px" }}>
          <div className="pass-label">Promoção</div>
          <b>{view.promotion.name}</b>
          {view.promotion.description && <div className="small" style={{ opacity: 0.85 }}>{view.promotion.description}</div>}
        </div>
      )}
      <div className="pass-fields">
        {view.fields.slice(0, 4).map((f) => (
          <div key={f.label}><span className="pass-label">{f.label}</span><b>{f.value}</b></div>
        ))}
      </div>
      {showQr && (
        <div className="pass-qr">
          {qr ? <img src={qr} alt={`QR do cartão ${view.code}`} /> : <div style={{ width: 180, height: 180 }} />}
          <code>{view.code}</code>
        </div>
      )}
    </article>
  );
}
