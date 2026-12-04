import { loadCard, senderName } from "@/lib/cards";
import { passViewOf } from "@/lib/view";
import { PLATFORM } from "@/lib/brand";

export async function GET(_: Request, { params }: { params: { token: string } }) {
  const card = await loadCard({ token: params.token });
  const view = card ? passViewOf(card) : null;
  const icon = card?.template.design?.iconUrl || card?.company.brand?.iconUrl;
  const bg = view?.design.background || PLATFORM.dark;
  return Response.json({
    name: card ? card.template.name : PLATFORM.name,
    short_name: card ? senderName(card) : PLATFORM.name,
    start_url: `/card/${params.token}`,
    scope: `/card/${params.token}`,
    display: "standalone",
    background_color: bg,
    theme_color: bg,
    icons: [
      ...(icon
        ? [{ src: icon, sizes: "any", purpose: "any" }]
        : [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png" }]),
    ],
  }, { headers: { "Content-Type": "application/manifest+json" } });
}
