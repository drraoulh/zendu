import { createHash, createHmac, createPublicKey, timingSafeEqual, verify as verifySignature, type JsonWebKey } from "node:crypto";

/**
 * Connexion avec Google ou Apple : vérification du jeton d'identité (JWT RS256) côté serveur.
 * On contrôle la signature (clés publiques du fournisseur), l'émetteur, le destinataire (nos identifiants
 * d'appli), l'expiration, l'adresse vérifiée et, si fourni, le nonce. Aucune bibliothèque externe.
 */
export type SocialProvider = "google" | "apple";
export const SOCIAL_PROVIDERS: SocialProvider[] = ["google", "apple"];

export class SocialAuthError extends Error {
  constructor(
    public code: "not_configured" | "invalid_token" | "email_missing" | "email_unverified" | "provider_unavailable",
    message: string,
  ) {
    super(message);
  }
}

const CONFIG = {
  google: { jwks: "https://www.googleapis.com/oauth2/v3/certs", issuers: ["https://accounts.google.com", "accounts.google.com"] },
  apple: { jwks: "https://appleid.apple.com/auth/keys", issuers: ["https://appleid.apple.com"] },
} as const;

const list = (v: string | undefined) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/**
 * Identifiants d'appli acceptés comme destinataire du jeton.
 * Apple : l'identifiant de l'appli iPhone (bundle id) et l'identifiant de service « Services ID » utilisé sur Android
 * (page web d'Apple), tous deux par défaut ; APPLE_CLIENT_IDS les remplace.
 */
export const APPLE_APP_ID = "com.pwfintech.worldsoft";
export const APPLE_SERVICES_ID = "com.pwfintech.worldsoft.web";

export function allowedAudiences(provider: SocialProvider): string[] {
  if (provider === "google") return list(process.env.GOOGLE_CLIENT_IDS);
  const ids = list(process.env.APPLE_CLIENT_IDS);
  return ids.length ? ids : [APPLE_APP_ID, APPLE_SERVICES_ID, "com.pwfintech.worldsoft.signin"];
}

/** Fournisseurs utilisables (Google demande ses identifiants dans GOOGLE_CLIENT_IDS). */
export function enabledProviders(): SocialProvider[] {
  return SOCIAL_PROVIDERS.filter((p) => allowedAudiences(p).length > 0);
}

type Jwk = JsonWebKey & { kid?: string };
const jwksCache = new Map<SocialProvider, { at: number; keys: Jwk[] }>();

async function jwks(provider: SocialProvider, force = false): Promise<Jwk[]> {
  const hit = jwksCache.get(provider);
  if (hit && !force && Date.now() - hit.at < 3_600_000) return hit.keys;
  try {
    const res = await fetch(CONFIG[provider].jwks, { signal: AbortSignal.timeout(6000), cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { keys?: Jwk[] };
    const keys = Array.isArray(body.keys) ? body.keys : [];
    jwksCache.set(provider, { at: Date.now(), keys });
    return keys;
  } catch {
    if (hit) return hit.keys;
    throw new SocialAuthError("provider_unavailable", "Le service de connexion est momentanément indisponible.");
  }
}

export type SocialIdentity = {
  provider: SocialProvider;
  subject: string;
  email: string | null;
  givenName: string | null;
  familyName: string | null;
};

const invalid = () => new SocialAuthError("invalid_token", "Connexion refusée. Réessayez.");
const asBool = (v: unknown) => v === true || v === "true";

export async function verifyIdToken(provider: SocialProvider, idToken: string, opts: { nonce?: string; now?: number } = {}): Promise<SocialIdentity> {
  const audiences = allowedAudiences(provider);
  if (!audiences.length) throw new SocialAuthError("not_configured", "Cette connexion n'est pas encore activée.");
  const parts = idToken.split(".");
  if (parts.length !== 3 || idToken.length > 6000) throw invalid();
  let header: { alg?: string; kid?: string };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    throw invalid();
  }
  // Seul RS256 est accepté (jamais « none » ni un algorithme symétrique).
  if (header.alg !== "RS256" || !header.kid) throw invalid();

  let key = (await jwks(provider)).find((k) => k.kid === header.kid);
  if (!key) key = (await jwks(provider, true)).find((k) => k.kid === header.kid);
  if (!key) throw invalid();
  let ok = false;
  try {
    ok = verifySignature("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key, format: "jwk" }), Buffer.from(parts[2], "base64url"));
  } catch {
    ok = false;
  }
  if (!ok) throw invalid();

  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const exp = Number(claims.exp);
  const iat = Number(claims.iat);
  if (typeof claims.iss !== "string" || !(CONFIG[provider].issuers as readonly string[]).includes(claims.iss)) throw invalid();
  if (!aud.some((a) => typeof a === "string" && audiences.includes(a))) throw invalid();
  if (!Number.isFinite(exp) || exp < now - 60) throw invalid();
  if (Number.isFinite(iat) && iat > now + 300) throw invalid();
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 255) throw invalid();

  if (opts.nonce) {
    // Apple renvoie souvent l'empreinte SHA-256 du nonce ; Google, le nonce tel quel.
    const sha = createHash("sha256").update(opts.nonce).digest("hex");
    if (claims.nonce !== opts.nonce && claims.nonce !== sha) throw invalid();
  }

  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : null;
  if (email && !asBool(claims.email_verified)) throw new SocialAuthError("email_unverified", "L'adresse de ce compte n'est pas vérifiée.");
  return {
    provider,
    subject: claims.sub,
    email,
    givenName: typeof claims.given_name === "string" ? claims.given_name : null,
    familyName: typeof claims.family_name === "string" ? claims.family_name : null,
  };
}

/* ---------- Jeton d'inscription (nouveau client : il reste à saisir téléphone et pays) ---------- */

function secret(): string {
  const base = process.env.ADMIN_SESSION_SECRET?.trim() || process.env.OTP_PEPPER?.trim();
  if (base) return createHmac("sha256", base).update("social-signup").digest("hex");
  if (process.env.NODE_ENV === "production") throw new Error("ADMIN_SESSION_SECRET (ou OTP_PEPPER) manquant");
  return "pwfintech-social-dev";
}

export type SocialSignupClaims = { p: SocialProvider; s: string; e: string; exp: number };
const SIGNUP_TTL_MS = 15 * 60_000;

export function signSocialSignup(identity: { provider: SocialProvider; subject: string; email: string }, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ p: identity.provider, s: identity.subject, e: identity.email, exp: now + SIGNUP_TTL_MS } satisfies SocialSignupClaims)).toString("base64url");
  return `${body}.${createHmac("sha256", secret()).update(body).digest("base64url")}`;
}

export function readSocialSignup(token: string, now = Date.now()): SocialSignupClaims | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret()).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SocialSignupClaims;
    return c.exp > now && SOCIAL_PROVIDERS.includes(c.p) && c.s && c.e ? c : null;
  } catch {
    return null;
  }
}
