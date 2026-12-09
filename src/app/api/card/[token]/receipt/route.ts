import { loadCard } from "@/lib/cards";
import { claimReceipt } from "@/lib/receipts";
import { fail, json } from "@/lib/util";

export const dynamic = "force-dynamic";

/** Cliente envia o conteúdo do QR do cupom fiscal (ou a chave digitada). */
export async function POST(req: Request, { params }: { params: { token: string } }) {
  const card = await loadCard({ token: params.token });
  if (!card || card.company.status !== "active") return fail("Cartão não encontrado", 404);
  const b = await req.json().catch(() => ({}));
  const code = typeof b?.code === "string" ? b.code.slice(0, 1000) : "";
  if (!code) return fail("Escaneie o QR do cupom fiscal.");
  try {
    return json(await claimReceipt(card, code));
  } catch (e) {
    console.error("receipt claim", e);
    return fail("Não consegui registrar o cupom agora. Tente de novo.", 500);
  }
}
