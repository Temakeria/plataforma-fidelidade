import { redirect } from "next/navigation";
import { currentSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Para onde cada login vai: dono da plataforma sem empresa -> /plataforma; equipe -> painel ou scanner. */
export default async function Home() {
  const s = await currentSession();
  if (!s) redirect("/login");
  if (!s.manager && s.platformAdmin) redirect("/plataforma");
  if (s.manager?.role === "cashier") redirect("/scanner");
  redirect("/admin");
}
