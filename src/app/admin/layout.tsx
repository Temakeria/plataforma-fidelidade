import { redirect } from "next/navigation";
import { currentSession, can, PERMISSIONS, type Permission } from "@/lib/auth";
import { brandVars, PLATFORM } from "@/lib/brand";
import Sidebar from "./Sidebar";

export const dynamic = "force-dynamic";
export const metadata = { title: `Painel · ${PLATFORM.name}` };

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <main style={{ padding: 40, maxWidth: 620 }}>
      <h1>{title}</h1>
      <p className="mute" style={{ marginTop: 8 }}>{text}</p>
      <p style={{ marginTop: 16 }}><a href="/login">Entrar com outra conta</a></p>
    </main>
  );
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const s = await currentSession();
  if (!s) redirect("/login?next=/admin");
  const m = s.manager;
  if (!m && s.platformAdmin) redirect("/plataforma");
  if (!m) return <Notice title="Acesso não liberado" text="Seu login existe, mas não está ligado a nenhuma empresa. Peça ao administrador da sua empresa para adicionar você." />;
  if (m.company.status !== "active") return <Notice title="Acesso suspenso" text={`O acesso de ${m.company.name} está suspenso no momento. Fale com o suporte da plataforma para regularizar.`} />;

  const perms = Object.fromEntries((Object.keys(PERMISSIONS) as Permission[]).map((p) => [p, can(m, p)])) as Record<Permission, boolean>;
  return (
    <div className="admin branded" style={brandVars(m.company.brand) as React.CSSProperties}>
      <Sidebar name={m.full_name} role={m.role} perms={perms} company={{ name: m.company.name, logo: m.company.brand?.logoUrl || "" }} platformAdmin={s.platformAdmin} />
      <main className="main">{children}</main>
    </div>
  );
}
