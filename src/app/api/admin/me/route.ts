import { requireManager, route, can, PERMISSIONS, type Permission } from "@/lib/auth";
import { json } from "@/lib/util";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const m = await requireManager();
  const perms = Object.fromEntries((Object.keys(PERMISSIONS) as Permission[]).map((p) => [p, can(m, p)]));
  return json({ manager: { id: m.id, name: m.full_name, role: m.role, storeId: m.store_id }, perms });
});
