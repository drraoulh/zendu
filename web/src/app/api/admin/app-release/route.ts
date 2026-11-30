import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminIdentity } from "@/lib/admin-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    platform: z.enum(["ios", "android"]),
    latestBuild: z.coerce.number().int().min(0).max(1_000_000),
    latestVersion: z.string().trim().max(20).default(""),
    minBuild: z.coerce.number().int().min(0).max(1_000_000),
    message: z.string().trim().max(400).optional().nullable(),
    storeUrl: z.string().trim().max(300).optional().nullable(),
  })
  .refine((v) => v.minBuild <= v.latestBuild, { message: "La version obligatoire ne peut pas dépasser la dernière version publiée." })
  .refine((v) => !v.storeUrl || /^https:\/\//.test(v.storeUrl), { message: "L'adresse du store doit commencer par https://" });

/** Espace équipe : les deux lignes (ios, android). */
export async function GET(request: Request) {
  const me = await requireAdminIdentity(request);
  if (me instanceof NextResponse) return me;
  return NextResponse.json({ releases: await prisma.appRelease.findMany() });
}

/** Espace équipe : publie une version (la modification est inscrite au journal d'audit par le contrôle d'accès). */
export async function PUT(request: Request) {
  const me = await requireAdminIdentity(request);
  if (me instanceof NextResponse) return me;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Données invalides" }, { status: 400 });
  const { platform, ...data } = parsed.data;
  const values = { ...data, message: data.message || null, storeUrl: data.storeUrl || null, updatedBy: me.displayName };
  try {
    const row = await prisma.appRelease.upsert({ where: { platform }, create: { platform, ...values }, update: values });
    return NextResponse.json({ ok: true, release: row });
  } catch (error) {
    console.error("[admin:app-release]", error);
    return NextResponse.json({ error: "Enregistrement impossible. La migration de la base est-elle appliquée ?" }, { status: 500 });
  }
}
