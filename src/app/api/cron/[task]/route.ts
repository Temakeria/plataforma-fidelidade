import { runFrequent, runDaily, runSaipos } from "@/lib/cron";
import { fail, json } from "@/lib/util";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Protegido por CRON_SECRET: header "Authorization: Bearer <segredo>" (padrão Vercel Cron) ou ?key=
export async function GET(req: Request, { params }: { params: { task: string } }) {
  const secret = process.env.CRON_SECRET;
  const url = new URL(req.url);
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? url.searchParams.get("key");
  if (!secret || given !== secret) return fail("Não autorizado", 401);
  try {
    if (params.task === "frequent") return json(await runFrequent());
    if (params.task === "daily") return json(await runDaily());
    if (params.task === "saipos") return json(await runSaipos());
    return fail("Tarefa desconhecida", 404);
  } catch (e) {
    console.error("cron", params.task, e);
    return fail((e as Error).message, 500);
  }
}
