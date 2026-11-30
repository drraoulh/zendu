import { NextResponse } from "next/server";
import { z } from "zod";
import { APP_PLATFORMS, appVersionFor } from "@/lib/app-release";
import { clientIp } from "@/lib/requests";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const query = z.object({ platform: z.enum(["ios", "android"]), build: z.coerce.number().int().min(0).max(1_000_000) });

/**
 * GET /api/app-version?platform=ios|android&build=<numéro de build installé>
 * → { update: "none" | "optional" | "required", latestVersion, message, storeUrl }.
 * Public (aucune donnée personnelle) : l'appli l'interroge à l'ouverture et au retour au premier plan.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = query.safeParse({ platform: url.searchParams.get("platform"), build: url.searchParams.get("build") });
  if (!parsed.success) return NextResponse.json({ error: `platform (${APP_PLATFORMS.join("|")}) et build requis` }, { status: 400 });
  if (!(await rateLimit(`app-version:${clientIp(request)}`, 120))) {
    return NextResponse.json({ update: "none", latestVersion: "", message: null, storeUrl: "" }, { status: 429 });
  }
  return NextResponse.json(await appVersionFor(parsed.data.platform, parsed.data.build), { headers: { "Cache-Control": "no-store" } });
}
