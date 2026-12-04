// Eventos do sistema -> webhooks externos da EMPRESA. Assinatura HMAC-SHA256 no
// header X-Loyalty-Signature para o receptor validar.
import { createHmac } from "crypto";
import { lookup } from "dns/promises";
import { isIP } from "net";
import { db } from "./supabase";

export const WEBHOOK_EVENTS = {
  "card.issued": "Cartão emitido",
  "transaction.created": "Transação registrada",
  "reward.ready": "Prêmio disponível",
  "tier.up": "Cliente subiu de nível",
  "referral.completed": "Indicação concluída",
  "feedback.created": "Avaliação recebida",
  "customer.updated": "Cliente atualizado",
} as const;
export type EventName = keyof typeof WEBHOOK_EVENTS;

function isPrivateIp(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    const m = v.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return m ? isPrivateIp(m[1]) : false;
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** Só aceita https para um endereço público (bloqueia rede interna, localhost e metadados de nuvem). */
export async function assertPublicHttpsUrl(raw: string): Promise<URL> {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("URL inválida"); }
  if (url.protocol !== "https:") throw new Error("Use uma URL https://");
  if (url.username || url.password) throw new Error("URL não pode ter usuário/senha");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("Endereço não permitido");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error("Não foi possível encontrar este endereço");
  if (addrs.some((a) => isPrivateIp(a.address))) throw new Error("Endereço não permitido");
  return url;
}

export async function dispatchWebhooks(companyId: string, event: EventName, payload: Record<string, unknown>) {
  const { data: hooks } = await db().from("webhooks").select("*")
    .eq("company_id", companyId).eq("active", true).contains("events", [event]);
  if (!hooks?.length) return;
  const body = JSON.stringify({ event, created_at: new Date().toISOString(), data: payload });
  await Promise.all(hooks.map(async (h) => {
    let status: number | null = null, error: string | null = null;
    try {
      await assertPublicHttpsUrl(h.url);
      const sig = createHmac("sha256", h.secret).update(body).digest("hex");
      const res = await fetch(h.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Loyalty-Event": event, "X-Loyalty-Signature": sig },
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      });
      status = res.status;
    } catch (e) { error = (e as Error).message; }
    await db().from("webhook_deliveries").insert({ webhook_id: h.id, event, payload: JSON.parse(body), status_code: status, error });
    await db().from("webhooks").update({ event_count: (h.event_count ?? 0) + 1 }).eq("id", h.id);
  }));
}
