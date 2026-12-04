import { requireManager, route, can } from "@/lib/auth";
import { db } from "@/lib/supabase";
import { fail, json, shortCode } from "@/lib/util";

const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg" };

/** Upload de logo, ícone e banners para o bucket público "assets". */
export const POST = route(async (req: Request) => {
  const m = await requireManager();
  if (!can(m, "manage_cards") && !can(m, "manage_settings") && !can(m, "manage_promotions")) return fail("Sem permissão para esta ação.", 403);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return fail("Envie um arquivo.");
  const ext = TYPES[file.type];
  if (!ext || ext === "svg") return fail("Use PNG, JPG ou WEBP.");
  if (file.size > 3 * 1024 * 1024) return fail("Máximo de 3 MB.");
  const path = `${m.company_id}/${Date.now()}-${shortCode(6)}.${ext}`;
  const { error } = await db().storage.from("assets").upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
  if (error) return fail(error.message);
  return json({ url: db().storage.from("assets").getPublicUrl(path).data.publicUrl });
});
