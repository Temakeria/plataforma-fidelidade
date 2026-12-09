import { notFound } from "next/navigation";
import { loadCard, issueUrl, senderName } from "@/lib/cards";
import { passViewOf } from "@/lib/view";
import { activePromotion } from "@/lib/promotions";
import { brandVars } from "@/lib/brand";
import { db } from "@/lib/supabase";
import { receiptConfig } from "@/lib/receipts";
import CardClient from "./CardClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: { token: string } }) {
  const card = await loadCard({ token: params.token });
  const name = card ? senderName(card) : "Meu cartão";
  // O iPhone ignora o manifest e usa o apple-touch-icon para o ícone da tela inicial.
  const icon = card?.template.design?.iconUrl || card?.company.brand?.iconUrl;
  return {
    title: card ? `${card.template.name} · ${name}` : "Meu cartão",
    manifest: `/card/${params.token}/manifest.webmanifest`,
    ...(icon ? { icons: { icon, apple: icon } } : {}),
    appleWebApp: { capable: true, title: name, statusBarStyle: "black-translucent" as const },
    robots: { index: false, follow: false },
  };
}

export default async function CardPage({ params, searchParams }: { params: { token: string }; searchParams: { novo?: string } }) {
  const card = await loadCard({ token: params.token });
  if (!card) notFound();
  if (card.company.status !== "active") return (
    <main className="client"><div className="client-inner"><div className="sheet"><h1 style={{ fontSize: 20 }}>Programa indisponível</h1>
      <p className="mute" style={{ marginTop: 6 }}>Seu cartão continua guardado, mas o programa está temporariamente fora do ar.</p></div></div></main>
  );
  const t = card.template;
  const promo = await activePromotion(card.company_id, t.id);
  const view = passViewOf(card, promo ? { name: promo.name, description: promo.description, bannerUrl: promo.banner_url } : null);

  const { data: history } = await db().from("transactions")
    .select("kind, balance_delta, stamps_delta, visits_delta, purchase_amount, created_at, meta")
    .eq("card_id", card.id).neq("kind", "tier_change").order("created_at", { ascending: false }).limit(15);
  const { data: stores } = await db().from("stores").select("id, name").eq("company_id", card.company_id).eq("active", true).order("name");
  const rc = await receiptConfig(card.company_id);
  const receiptScan = rc.enabled && rc.templateSlug === t.slug && card.status === "active";
  const { data: pendingReceipts } = receiptScan
    ? await db().from("receipt_claims").select("created_at").eq("card_id", card.id).eq("status", "pending")
    : { data: [] };

  return (
    <main className="client branded" style={brandVars(card.company.brand) as React.CSSProperties}>
      <div className="client-inner">
        <CardClient
          token={card.access_token}
          companyName={senderName(card)}
          view={view}
          type={t.type}
          isNew={searchParams.novo === "1"}
          history={history ?? []}
          links={t.info?.links ?? []}
          feedbackLinks={t.info?.feedbackLinks ?? []}
          terms={t.info?.terms ?? ""}
          issuer={t.info?.issuer?.name ? t.info.issuer : null}
          referral={t.settings.referral?.active ? {
            url: `${issueUrl(card.company.slug, t.slug)}?ref=${card.referral_code}`,
            referrerBonus: t.settings.referral.referrerBonus, refereeBonus: t.settings.referral.refereeBonus,
          } : null}
          stores={stores ?? []}
          receiptScan={receiptScan ? { days: rc.days, pending: pendingReceipts?.length ?? 0 } : null}
          vapidKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""}
        />
      </div>
    </main>
  );
}
