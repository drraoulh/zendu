import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { adminPageAccess } from "../../_server/session";
import { AppReleaseView, type ReleaseRow } from "../../_ui/app-release-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Mises à jour de l'appli" };

export default async function AdminAppUpdatesPage() {
  await adminPageAccess();
  const rows = await prisma.appRelease.findMany().catch((err: unknown) => {
    console.error("[admin] mises à jour indisponibles", err);
    return null;
  });
  const by = new Map((rows ?? []).map((r) => [r.platform, r]));
  const pick = (platform: "ios" | "android"): ReleaseRow => {
    const r = by.get(platform);
    return {
      platform,
      latestBuild: r?.latestBuild ?? 0,
      latestVersion: r?.latestVersion ?? "",
      minBuild: r?.minBuild ?? 0,
      message: r?.message ?? "",
      storeUrl: r?.storeUrl ?? "",
      updatedAt: r?.updatedAt.toISOString() ?? null,
      updatedBy: r?.updatedBy ?? null,
    };
  };
  return <AppReleaseView rows={[pick("ios"), pick("android")]} dbError={rows === null} />;
}
