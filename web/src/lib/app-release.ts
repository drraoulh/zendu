import { prisma } from "@/lib/prisma";

export type AppPlatform = "ios" | "android";
export const APP_PLATFORMS: AppPlatform[] = ["ios", "android"];

/** Pages des stores si l'équipe n'a pas indiqué d'adresse précise. */
const DEFAULT_STORE_URL: Record<AppPlatform, string> = {
  ios: "https://apps.apple.com/app/id6840129643",
  android: "https://play.google.com/store/apps/details?id=com.pwfintech.worldsoft",
};

export type AppVersionAnswer = {
  /** none : à jour · optional : popup avec « Plus tard » · required : popup bloquant. */
  update: "none" | "optional" | "required";
  latestVersion: string;
  message: string | null;
  storeUrl: string;
};

export function storeUrlFor(platform: AppPlatform, custom?: string | null): string {
  const fromEnv = platform === "ios" ? process.env.NEXT_PUBLIC_APP_STORE_URL : process.env.NEXT_PUBLIC_PLAY_STORE_URL;
  return custom?.trim() || fromEnv?.trim() || DEFAULT_STORE_URL[platform];
}

/** Réponse pour une appli installée au numéro de build donné. En cas d'erreur de base : « aucune mise à jour ». */
export async function appVersionFor(platform: AppPlatform, build: number): Promise<AppVersionAnswer> {
  const none: AppVersionAnswer = { update: "none", latestVersion: "", message: null, storeUrl: storeUrlFor(platform) };
  try {
    const row = await prisma.appRelease.findUnique({ where: { platform } });
    if (!row) return none;
    const update = build < row.minBuild ? "required" : build < row.latestBuild ? "optional" : "none";
    return { update, latestVersion: row.latestVersion, message: row.message, storeUrl: storeUrlFor(platform, row.storeUrl) };
  } catch {
    return none;
  }
}
