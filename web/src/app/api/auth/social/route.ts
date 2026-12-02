import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createSession, hashPassword, publicCustomer } from "@/lib/customer-auth";
import { prisma } from "@/lib/prisma";
import { clientIp, isDbUnavailable, isUniqueViolation } from "@/lib/requests";
import { rateLimit } from "@/lib/rate-limit";
import { SocialAuthError, signSocialSignup, verifyIdToken } from "@/lib/social-auth";

export const dynamic = "force-dynamic";

const optional = (max: number) => z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().trim().max(max).optional());
const schema = z.object({
  provider: z.enum(["google", "apple"]),
  idToken: z.string().min(20).max(6000),
  nonce: optional(200),
  device: optional(120),
  /** Apple ne donne le nom qu'à la toute première autorisation, et seulement à l'appli. */
  givenName: optional(60),
  familyName: optional(60),
});

const SUSPENDED = { ok: false, code: "suspended", error: "Ce compte est suspendu. Contactez le support." };

/**
 * POST /api/auth/social { provider: "google"|"apple", idToken, nonce?, device?, givenName?, familyName? }
 * - identité déjà connue, ou courriel d'un compte existant (rattachement) → 200 { token, customer }
 * - nouveau client → 200 { needsProfile: true, signupToken, profile } : l'appli demande téléphone et pays,
 *   puis appelle POST /api/auth/social/complete.
 * Le fournisseur (Google, Apple) sert de première étape de connexion : pas de code supplémentaire par courriel.
 */
export async function POST(request: Request) {
  if (!(await rateLimit(`social:${clientIp(request)}`, 30))) {
    return NextResponse.json({ ok: false, code: "rate_limited", error: "Trop de tentatives. Réessayez plus tard." }, { status: 429 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Données invalides" }, { status: 400 });
  const { provider, idToken, nonce, device, givenName, familyName } = parsed.data;

  try {
    const id = await verifyIdToken(provider, idToken, { nonce });

    // 1. Identité déjà rattachée à un compte.
    const known = await prisma.customerIdentity.findUnique({ where: { provider_subject: { provider, subject: id.subject } }, include: { customer: true } });
    if (known) {
      if (known.customer.status !== "active") return NextResponse.json(SUSPENDED, { status: 403 });
      const { token } = await createSession(known.customer.id, device);
      return NextResponse.json({ ok: true, token, customer: publicCustomer(known.customer) });
    }

    if (!id.email) {
      return NextResponse.json({ ok: false, code: "email_missing", error: "Ce compte ne partage pas son adresse courriel. Autorisez-la ou créez un compte avec votre courriel." }, { status: 400 });
    }

    // 2. Compte existant avec le même courriel (confirmé par le fournisseur) : on le rattache.
    const existing = await prisma.customer.findUnique({ where: { email: id.email } });
    if (existing) {
      if (existing.status !== "active") return NextResponse.json(SUSPENDED, { status: 403 });
      let customer = existing;
      if (!existing.emailVerifiedAt) {
        // Courriel jamais confirmé : quelqu'un d'autre a pu créer ce compte avec un mot de passe qu'il connaît.
        // On le rend inutilisable et on coupe les sessions ; seul le titulaire de l'adresse (via le fournisseur) y accède.
        await prisma.customerSession.updateMany({ where: { customerId: existing.id, revokedAt: null }, data: { revokedAt: new Date() } });
        customer = await prisma.customer.update({
          where: { id: existing.id },
          data: { emailVerifiedAt: new Date(), passwordHash: await hashPassword(randomBytes(32).toString("base64url")), passwordChangedAt: new Date() },
        });
      }
      await prisma.customerIdentity.create({ data: { customerId: customer.id, provider, subject: id.subject, email: id.email } });
      const { token } = await createSession(customer.id, device);
      return NextResponse.json({ ok: true, token, customer: publicCustomer(customer) });
    }

    // 3. Nouveau client : il reste à saisir téléphone et pays.
    return NextResponse.json({
      ok: true,
      needsProfile: true,
      signupToken: signSocialSignup({ provider, subject: id.subject, email: id.email }),
      profile: { email: id.email, firstName: id.givenName ?? givenName ?? "", lastName: id.familyName ?? familyName ?? "" },
    });
  } catch (error) {
    if (error instanceof SocialAuthError) {
      const status = error.code === "provider_unavailable" ? 503 : error.code === "not_configured" ? 501 : error.code === "invalid_token" ? 401 : 400;
      return NextResponse.json({ ok: false, code: error.code, error: error.message }, { status });
    }
    // Deux demandes simultanées rattachant la même identité : la seconde peut réessayer.
    if (isUniqueViolation(error, "subject") || isUniqueViolation(error, "provider")) {
      return NextResponse.json({ ok: false, code: "retry", error: "Réessayez dans un instant." }, { status: 409 });
    }
    if (isDbUnavailable(error)) return NextResponse.json({ ok: false, error: "Service momentanément indisponible." }, { status: 503 });
    console.error("[auth:social]", error);
    return NextResponse.json({ ok: false, error: "Connexion impossible." }, { status: 500 });
  }
}
