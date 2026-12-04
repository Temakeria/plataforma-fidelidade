"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { browserClient } from "@/lib/supabase-browser";

const ROLE: Record<string, string> = { owner: "Dono", admin: "Administrador", manager: "Gerente", cashier: "Caixa" };

export default function Sidebar({ name, role, perms, company, platformAdmin }: {
  name: string; role: string; perms: Record<string, boolean>; company: { name: string; logo: string }; platformAdmin: boolean;
}) {
  const path = usePathname();
  const items: [string, string, boolean][] = [
    ["/admin", "Visão geral", perms.view_reports],
    ["/admin/cards", "Cartões", perms.manage_cards],
    ["/admin/customers", "Clientes", perms.view_customers],
    ["/admin/messages", "Mensagens", perms.send_push],
    ["/admin/promotions", "Promoções", perms.manage_promotions],
    ["/admin/automations", "Automações", perms.manage_automations],
    ["/admin/feedback", "Avaliações", perms.view_reports],
    ["/admin/team", "Lojas e equipe", perms.manage_team],
    ["/admin/reports", "Relatórios", perms.export_data],
    ["/admin/settings", "Integrações", perms.manage_settings],
    ["/admin/company", "Minha empresa", perms.manage_settings],
    ["/scanner", "Abrir scanner", perms.scan],
    ["/plataforma", "Plataforma", platformAdmin],
  ];
  return (
    <aside className="side">
      <div className="brand">{company.logo ? <img src={company.logo} alt={company.name} /> : <b>{company.name}</b>}</div>
      <nav>
        {items.filter(([, , ok]) => ok).map(([href, label]) => {
          const active = href === "/admin" ? path === "/admin" : path.startsWith(href);
          return <Link key={href} href={href} aria-current={active ? "page" : undefined}>{label}</Link>;
        })}
      </nav>
      <div className="who">
        <div style={{ color: "var(--light)" }}>{name}</div>
        <div>{ROLE[role] ?? role}</div>
        <button className="btn ghost small" style={{ padding: "6px 0", color: "var(--on-dark-mute)" }} onClick={async () => { await browserClient().auth.signOut(); location.href = "/login"; }}>Sair</button>
      </div>
    </aside>
  );
}
