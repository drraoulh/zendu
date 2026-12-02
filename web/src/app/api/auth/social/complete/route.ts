import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createSession, hashPassword, publicCustomer } from "@/lib/customer-auth";
import { profileErrorMessage, profileFields } from "@/lib/customer-input";
import { prisma } from "@/lib/prisma";
import { clientIp, isDbUnavailable, isUniqueViolation, zodIssues } from "@/lib/requests";
import { rateLimit } from "@/lib/rate-limit";
import { readSocialSignup } from "@/lib/social-auth";

export const dynamic = "force-dynamic";

const schema = z.object({
  signupToken: z.string().min(20).max(1000),
  firstName: profileFields.firstName,
  lastName: profileFields.lastName,
  phone: profileFields.phone,
  country: profileFields.country,
  marketing: z.boolean().optional(),
  acceptedTerms: z.literal(true),
  device: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().trim().max(120).optional()),
});

/**
 * POST /api/auth/social/complete — dernière étape pour un nouveau client Google / Apple :
 * { signupToken, firstName, lastName, phone, country, acceptedTerms: true, marketing?, device? } → 201 { token, customer }.
 * Le courriel vient du jeton signé (confirmé par le fournisseur), jamais du formulaire.
 */
export async function POST(request: Request) {
  if (!(await rateLimit(`social-complete:${clientIp(request)}`, 15))) {
    return NextResponse.json({ ok: false, code: "rate_limited", error: "Trop de tentatives. Réessayez plus tard." }, { status: 429 });
  }
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return NextResponse.json({ ok: false, error: "Données invalides" }, { status: 400 });
    const data = schema.parse(body);
    const claims = readSocialSignup(data.signupToken);
    if (!claims) {
      return NextResponse.json({ ok: false, code: "signup_expired", error: "La connexion a expiré. Recommencez avec Google ou Apple." }, { status: 410 });
    }
    const { signupToken: _t, acceptedTerms: _a, device, ...profile } = data;
    void _t;
    void _a;
    const customer = await prisma.customer.create({
      data: {
        ...profile,
        email: claims.e,
        emailVerifiedAt: new Date(),
        // Mot de passe inutilisable : le client se connecte avec Google / Apple (ou définit un mot de passe via « Mot de passe oublié »).
        passwordHash: await hashPassword(randomBytes(32).toString("base64url")),
        passwordChangedAt: new Date(),
        identities: { create: { provider: claims.p, subject: claims.s, email: claims.e } },
      },
    });
    const { token } = await createSession(customer.id, device);
    return NextResponse.json({ ok: true, token, customer: publicCustomer(customer) }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ ok: false, error: profileErrorMessage(error), issues: zodIssues(error) }, { status: 400 });
    if (isUniqueViolation(error, "email") || isUniqueViolation(error, "subject")) {
      return NextResponse.json({ ok: false, code: "email_taken", error: "Un compte existe déjà. Connectez-vous avec Google ou Apple." }, { status: 409 });
    }
    if (isDbUnavailable(error)) return NextResponse.json({ ok: false, error: "Service momentanément indisponible." }, { status: 503 });
    console.error("[auth:social-complete]", error);
    return NextResponse.json({ ok: false, error: "Création du compte impossible." }, { status: 500 });
  }
}
