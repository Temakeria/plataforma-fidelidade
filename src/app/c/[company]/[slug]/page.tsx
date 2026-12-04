import { notFound } from "next/navigation";
import { loadPublicTemplate } from "@/lib/cards";
import { buildPassView } from "@/lib/view";
import { brandVars } from "@/lib/brand";
import IssueForm from "./IssueForm";

export const dynamic = "force-dynamic";

type Params = { company: string; slug: string };

export async function generateMetadata({ params }: { params: Params }) {
  const r = await loadPublicTemplate(params.company, params.slug);
  return { title: r ? `${r.template.name} · ${r.template.info?.companyName || r.company.name}` : "Programa de fidelidade" };
}

export default async function IssuePage({ params, searchParams }: { params: Params; searchParams: { utm_source?: string; utm?: string; ref?: string } }) {
  const r = await loadPublicTemplate(params.company, params.slug);
  if (!r || r.template.status === "archived") notFound();
  const { company, template: t } = r;
  if (company.status !== "active") return (
    <main className="client"><div className="client-inner"><div className="sheet"><h1 style={{ fontSize: 20 }}>Programa indisponível</h1>
      <p className="mute" style={{ marginTop: 6 }}>Este programa de fidelidade está temporariamente fora do ar.</p></div></div></main>
  );

  const preview = buildPassView({
    company, type: t.type, name: t.name, settings: t.settings, design: t.design, info: t.info, holder: "Você",
    code: "", status: "active", balance: 0, stamps: 0, rewards_available: 0, visits_left: 0, total_spent: 0,
    tier_index: 0, membership_plan: null, membership_until: null, expires_at: null,
  });

  return (
    <main className="client branded" style={{ ...brandVars(company.brand), ...(t.design?.showBgOnForm ? { background: preview.design.background, color: preview.design.text } : {}) } as React.CSSProperties}>
      <div className="client-inner">
        <IssueForm
          company={company.slug}
          slug={t.slug}
          active={t.status === "active"}
          preview={preview}
          fields={t.form_fields}
          info={t.info}
          showLogo={t.design?.showLogoOnForm !== false}
          utm={searchParams.utm_source || searchParams.utm || null}
          refCode={searchParams.ref || null}
          referralActive={!!t.settings?.referral?.active}
        />
      </div>
    </main>
  );
}
