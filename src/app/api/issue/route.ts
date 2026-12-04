import { issueCard } from "@/lib/cards";
import { route } from "@/lib/auth";
import { fail, json } from "@/lib/util";

const hits = new Map<string, { n: number; t: number }>();
/** Limite simples por IP para evitar cadastro em massa (por instância). */
function limited(ip: string) {
  const now = Date.now(), h = hits.get(ip);
  if (!h || now - h.t > 60_000) { hits.set(ip, { n: 1, t: now }); return false; }
  h.n++;
  return h.n > 30; // clientes no Wi-Fi da loja compartilham o mesmo IP
}

export const POST = route(async (req: Request) => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  if (limited(ip)) return fail("Muitas tentativas. Aguarde um minuto.", 429);
  const b = await req.json();
  if (typeof b?.company !== "string" || typeof b?.slug !== "string" || typeof b?.values !== "object") return fail("Dados inválidos.");
  const values: Record<string, string> = {};
  for (const [k, v] of Object.entries(b.values ?? {})) if (typeof v === "string") values[k.slice(0, 40)] = v.slice(0, 300);
  const card = await issueCard({ slug: b.company }, b.slug, {
    values, consentLgpd: !!b.consentLgpd, consentMarketing: !!b.consentMarketing,
    utm: typeof b.utm === "string" ? b.utm : null, ref: typeof b.ref === "string" ? b.ref : null,
  });
  return json({ token: card.access_token });
});
