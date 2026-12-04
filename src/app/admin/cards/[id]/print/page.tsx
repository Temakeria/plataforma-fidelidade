"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useData } from "@/components/ui";
import { buildPassView } from "@/lib/view";

/** Cartaz A5 para o balcão. Use "Imprimir > Salvar como PDF". */
export default function PrintPoster({ params }: { params: { id: string } }) {
  const { data } = useData<{ rows: any[] }>(`/api/admin/crud/card_templates?id=${params.id}`);
  const t = data?.rows[0];
  const { data: co } = useData<{ company: { name: string; slug: string; brand: any } }>("/api/admin/company");
  const company = co?.company;
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (t && company) QRCode.toDataURL(`${location.origin}/c/${company.slug}/${t.slug}?utm_source=balcao`, { margin: 1, width: 800, errorCorrectionLevel: "M" }).then(setQr);
  }, [t, company]);
  if (!t || !company) return null;
  // mesmas cores e logo do cartão (herdados da empresa quando o cartão não define)
  const v = buildPassView({ company, type: t.type, name: t.name, settings: t.settings, design: t.design, info: t.info, holder: "", code: "", status: "active", balance: 0, stamps: 0, rewards_available: 0, visits_left: 0, total_spent: 0, tier_index: 0, membership_plan: null, membership_until: null, expires_at: null });
  const bg = v.design.background, fg = v.design.text, ac = v.design.accent;
  return (
    <>
      <style>{`@page { size: A5; margin: 0 } .main{padding:0!important;max-width:none!important} .side{display:none!important} .admin{display:block!important}`}</style>
      <div className="no-print row" style={{ padding: 16 }}>
        <button className="btn primary" onClick={() => window.print()}>Imprimir ou salvar PDF</button>
        <a className="btn" href={`/admin/cards/${t.id}`}>Voltar</a>
      </div>
      <div style={{ width: "148mm", height: "210mm", margin: "0 auto", background: bg, color: fg, display: "grid", gridTemplateRows: "auto 1fr auto", padding: "14mm 12mm", gap: "8mm", WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>
        <div>
          {v.logo ? <img src={v.logo} alt={v.companyName} style={{ height: "18mm" }} /> : <div style={{ fontWeight: 700, fontSize: "11mm", color: ac, lineHeight: 1 }}>{v.companyName}</div>}
          <div style={{ fontSize: "9mm", fontWeight: 700, lineHeight: 1.1, marginTop: "6mm" }}>{t.name}</div>
          {t.info?.description && <div style={{ fontSize: "4.2mm", marginTop: "3mm", opacity: 0.85 }}>{t.info.description}</div>}
        </div>
        <div style={{ display: "grid", placeItems: "center" }}>
          {qr && <img src={qr} alt="QR" style={{ width: "78mm", height: "78mm", background: "#fff", padding: "4mm", borderRadius: "4mm" }} />}
        </div>
        <ol style={{ margin: 0, paddingLeft: "6mm", fontSize: "4.4mm", lineHeight: 1.5 }}>
          <li>Aponte a câmera do celular para o QR</li>
          <li>Preencha o cadastro em 30 segundos</li>
          <li>Mostre seu cartão no caixa a cada visita</li>
        </ol>
      </div>
    </>
  );
}
