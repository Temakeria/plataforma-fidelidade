// Canais de mensagem: Web Push (grátis), WhatsApp (Z-API ou Meta Cloud API),
// SMS (Twilio), e-mail (SMTP) e Telegram (alertas internos).
// Cada EMPRESA usa as próprias credenciais (tabela settings por company_id).
import webpush from "web-push";
import nodemailer from "nodemailer";
import { db } from "./supabase";
import { onlyDigits } from "./util";

export type Channel = "push" | "whatsapp" | "sms" | "email";

export async function getSetting<T = Record<string, string>>(companyId: string, key: string): Promise<T | null> {
  const { data } = await db().from("settings").select("value").eq("company_id", companyId).eq("key", key).maybeSingle();
  return (data?.value as T) ?? null;
}

let vapidReady = false;
function initVapid() {
  if (vapidReady) return true;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:suporte@example.com", pub, priv);
  vapidReady = true;
  return true;
}

async function log(companyId: string, cardId: string | null, channel: Channel, origin: string, status: string, error?: string, campaignId?: string) {
  await db().from("message_log").insert({ company_id: companyId, card_id: cardId, channel, origin, status, error: error?.slice(0, 500), campaign_id: campaignId ?? null });
}

export interface Msg { title?: string; body: string; url?: string; subject?: string }

async function sendPush(companyId: string, cardId: string, msg: Msg, origin: string, campaignId?: string): Promise<boolean> {
  if (!initVapid()) { await log(companyId, cardId, "push", origin, "failed", "VAPID não configurado", campaignId); return false; }
  const { data: subs } = await db().from("push_subscriptions").select("*").eq("card_id", cardId);
  if (!subs?.length) { await log(companyId, cardId, "push", origin, "no_subscription", undefined, campaignId); return false; }
  let ok = false;
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: msg.title || "Seu cartão", body: msg.body, url: msg.url }),
        { TTL: 60 * 60 * 24 },
      );
      ok = true;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db().from("push_subscriptions").delete().eq("id", s.id);
    }
  }
  await log(companyId, cardId, "push", origin, ok ? "sent" : "failed", ok ? undefined : "entrega recusada", campaignId);
  return ok;
}

interface WhatsAppCfg { provider: "zapi" | "meta"; instance?: string; token?: string; clientToken?: string; phoneNumberId?: string; accessToken?: string }
async function sendWhatsApp(companyId: string, phone: string, text: string): Promise<void> {
  const cfg = await getSetting<WhatsAppCfg>(companyId, "whatsapp");
  if (!cfg) throw new Error("WhatsApp não configurado");
  const to = onlyDigits(phone);
  let res: Response;
  if (cfg.provider === "meta") {
    res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.phoneNumberId ?? "")}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: text } }),
    });
  } else {
    res = await fetch(`https://api.z-api.io/instances/${encodeURIComponent(cfg.instance ?? "")}/token/${encodeURIComponent(cfg.token ?? "")}/send-text`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(cfg.clientToken ? { "Client-Token": cfg.clientToken } : {}) },
      body: JSON.stringify({ phone: to, message: text }),
    });
  }
  if (!res.ok) throw new Error(`WhatsApp ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

async function sendSms(companyId: string, phone: string, text: string): Promise<void> {
  const cfg = await getSetting<{ accountSid: string; authToken: string; from: string }>(companyId, "twilio");
  if (!cfg) throw new Error("Twilio não configurado");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.accountSid)}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: "+" + onlyDigits(phone), From: cfg.from, Body: text }),
  });
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

export async function sendEmail(companyId: string, to: string, subject: string, text: string): Promise<void> {
  const cfg = await getSetting<{ host: string; port: string; user: string; pass: string; from: string }>(companyId, "smtp");
  if (!cfg) throw new Error("SMTP não configurado");
  const t = nodemailer.createTransport({
    host: cfg.host, port: Number(cfg.port || 587), secure: Number(cfg.port) === 465,
    auth: { user: cfg.user, pass: cfg.pass },
  });
  await t.sendMail({ from: cfg.from, to, subject, text });
}

export async function sendTelegram(companyId: string, text: string): Promise<void> {
  const cfg = await getSetting<{ botToken: string; chatId: string }>(companyId, "telegram");
  if (!cfg?.botToken) return;
  await fetch(`https://api.telegram.org/bot${encodeURIComponent(cfg.botToken)}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: cfg.chatId, text }),
  });
}

export interface Target { companyId: string; cardId: string; phone?: string | null; email?: string | null }
/** Envia por um canal e registra no histórico da empresa. Retorna true se entregou. */
export async function deliver(t: Target, channel: Channel, msg: Msg, origin: string, campaignId?: string): Promise<boolean> {
  if (channel === "push") return sendPush(t.companyId, t.cardId, msg, origin, campaignId);
  try {
    if (channel === "whatsapp") { if (!t.phone) throw new Error("sem telefone"); await sendWhatsApp(t.companyId, t.phone, msg.body); }
    if (channel === "sms") { if (!t.phone) throw new Error("sem telefone"); await sendSms(t.companyId, t.phone, msg.body); }
    if (channel === "email") { if (!t.email) throw new Error("sem e-mail"); await sendEmail(t.companyId, t.email, msg.subject || msg.title || "Seu cartão", msg.body); }
    await log(t.companyId, t.cardId, channel, origin, "sent", undefined, campaignId);
    return true;
  } catch (e) {
    await log(t.companyId, t.cardId, channel, origin, "failed", (e as Error).message, campaignId);
    return false;
  }
}
