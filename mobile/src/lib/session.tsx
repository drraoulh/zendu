import * as Crypto from "expo-crypto";
import * as Device from "expo-device";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, Platform } from "react-native";
import { api, ApiError, setAuthToken, setUnauthorizedHandler, type Customer, type LoginChallenge, type SignupInput, type SocialProvider } from "./api";
import { getLang, setLang, tr } from "./i18n";
import { registerPush, unregisterPush } from "./push";
import { storage } from "./storage";

/**
 * Compte client — stocké sur le serveur PWFINTECH (/api/auth, /api/me).
 * L'appareil ne garde que le jeton de session (Keychain / Keystore), une copie du profil pour
 * l'affichage hors ligne, les réglages et le code PIN (haché) propres à cet appareil.
 */
/** Durée en arrière-plan après laquelle l'appli se verrouille de nouveau (2 minutes). */
export const AUTO_LOCK_MS = 2 * 60_000;

export type Profile = Customer;
export type KycStatus = Customer["kyc"];

export type NotificationPrefs = {
  transfers: boolean;
  rates: boolean;
  shipping: boolean;
  finance: boolean;
  offers: boolean;
  push: boolean;
  email: boolean;
  sms: boolean;
};

export type Settings = {
  twoFactor: boolean;
  biometric: boolean;
  pin: boolean;
  language: "fr" | "en" | "es" | "zh";
  notifications: NotificationPrefs;
};

export const DEFAULT_SETTINGS: Settings = {
  twoFactor: true,
  biometric: false,
  pin: false,
  // Langue du téléphone (ou réglage déjà enregistré), lue au démarrage par lib/i18n.
  language: getLang(),
  notifications: { transfers: true, rates: true, shipping: true, finance: true, offers: false, push: true, email: true, sms: false },
};

/** Connexion en cours : mot de passe validé par le serveur, code à 6 chiffres à saisir. */
type Pending = { challenge: LoginChallenge; email: string; password: string };

type Result = { ok: true } | { ok: false; error: string; code?: string };

type SessionValue = {
  ready: boolean;
  profile: Profile | null;
  settings: Settings;
  onboarded: boolean;
  /** Vrai quand un PIN ou la biométrie protège l'appli et qu'elle n'a pas encore été déverrouillée. */
  locked: boolean;
  /** Connexion en cours (après le mot de passe, avant le code de vérification). */
  pending: (LoginChallenge & { email: string }) | null;
  signUp: (p: Omit<SignupInput, "device" | "password">, password: string) => Promise<Result>;
  /** Connexion avec Google / Apple (jeton d'identité vérifié par le serveur). needsProfile : nouveau client, téléphone et pays à saisir. */
  signInSocial: (input: { provider: SocialProvider; idToken: string; nonce?: string; givenName?: string; familyName?: string }) => Promise<
    Result & { needsProfile?: boolean; signupToken?: string; profile?: { email: string; firstName: string; lastName: string } }
  >;
  completeSocialSignup: (input: { signupToken: string; firstName: string; lastName: string; phone: string; country: string; marketing?: boolean }) => Promise<Result>;
  /** Étape 1 : mot de passe. Le serveur envoie alors un code (vérification en deux étapes obligatoire). */
  startSignIn: (email: string, password: string) => Promise<Result & { needsCode?: boolean; mustChangePassword?: boolean }>;
  /** Étape 2 : code vérifié par le serveur → session active. restart = défi expiré, revenir à la connexion. */
  completeSignIn: (code: string) => Promise<({ ok: true; mustChangePassword: boolean } | { ok: false; error: string; restart?: boolean })>;
  /** Nouveau code, éventuellement sur l'autre canal (SMS / courriel). */
  resendCode: (channel?: "sms" | "email") => Promise<Result & { demoCode?: string; channel?: "sms" | "email"; resendAfter?: number; restart?: boolean }>;
  cancelSignIn: () => void;
  signOut: () => Promise<void>;
  deleteAccount: (password: string) => Promise<Result>;
  refresh: () => Promise<void>;
  /** `currentPassword` : exigé par le serveur pour changer le courriel ou le téléphone. */
  update: (patch: Partial<Profile> & { currentPassword?: string }) => Promise<Result>;
  submitKyc: (document: string) => Promise<Result & { code?: string }>;
  /** Vérification Didit : URL de la page à ouvrir, ou erreur (code "didit_unavailable" si non branché). */
  startDidit: () => Promise<{ ok: true; url: string; sessionToken: string | null } | { ok: false; error: string; code?: string }>;
  /** Relit le statut d'identité ; `available` = vérification Didit branchée. */
  /** `available` : Didit branché ? null = serveur injoignable (on ne sait pas : ne pas choisir de parcours). */
  /** `available` : Didit branché (null = serveur injoignable) ; `status` : statut d'identité à jour. */
  refreshKyc: () => Promise<{ available: boolean | null; status: Customer["kyc"] | null }>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  changePassword: (current: string, next: string) => Promise<Result>;
  /** Mot de passe temporaire donné par l'équipe : à remplacer juste après la connexion. */
  replaceTemporaryPassword: (next: string, current?: string) => Promise<Result>;
  /** Vrai si l'appli connaît encore le mot de passe temporaire saisi (perdu après un redémarrage). */
  knowsTemporaryPassword: () => boolean;
  setPin: (pin: string | null) => Promise<void>;
  /** Vérifie le PIN. `left` = essais restants ; à 0 l'appli doit repasser par le mot de passe. */
  checkPin: (pin: string) => Promise<{ ok: boolean; left: number }>;
  unlock: () => void;
  finishOnboarding: () => Promise<void>;
};

const KEY_TOKEN = "wst.token";
const KEY_PROFILE = "wst.profile";
const KEY_SETTINGS = "wst.settings";
const KEY_ONBOARDED = "wst.onboarded";
const KEY_PIN = "wst.pin";
const KEY_PIN_FAILS = "wst.pin.fails";
/** Essais faux de suite avant de repasser par le mot de passe (compteur gardé même si l'appli est fermée). */
export const PIN_MAX_FAILS = 5;
const PIN_ROUNDS = 500;

const SessionContext = createContext<SessionValue | null>(null);

function hash(value: string) {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `wst:${value}`);
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Empreinte du PIN : sel aléatoire propre à l'appareil + 500 tours de SHA-256 (format "v2$sel$empreinte"). */
async function pinDigest(pin: string, salt: string) {
  let h = `${salt}:${pin}`;
  for (let i = 0; i < PIN_ROUNDS; i++) h = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, h);
  return h;
}

async function makePinRecord(pin: string) {
  const salt = toHex(Crypto.getRandomBytes(16));
  return `v2$${salt}$${await pinDigest(pin, salt)}`;
}

/** Comparaison sans arrêt au premier caractère différent. */
function sameText(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function deviceName() {
  const model = Device.modelName ?? (Platform.OS === "web" ? tr("Navigateur web") : tr("Téléphone"));
  return [model, Device.osName, Device.osVersion].filter(Boolean).join(" · ");
}

function message(e: unknown) {
  return e instanceof Error ? e.message : tr("Une erreur est survenue.");
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [onboarded, setOnboarded] = useState(false);
  const [pinHash, setPinHash] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const backgroundAt = useRef<number | null>(null);
  const tempPassword = useRef<string | null>(null);

  const clearSession = useCallback(async () => {
    setToken(null);
    setProfile(null);
    setAuthToken(null);
    setUnlocked(false);
    await storage.remove(KEY_TOKEN);
    await storage.remove(KEY_PROFILE);
    // Nouvelle connexion par mot de passe : les essais de PIN repartent de zéro.
    await storage.remove(KEY_PIN_FAILS);
    // Le code PIN et la biométrie appartiennent au compte qui s'en va : un autre compte ouvert sur le même
    // téléphone ne doit pas en hériter (ni, après une suppression de compte, en garder la trace).
    await storage.remove(KEY_PIN);
    setPinHash(null);
    const saved = await storage.get<Settings>(KEY_SETTINGS);
    if (saved) {
      const cleared = { ...saved, pin: false, biometric: false };
      await storage.set(KEY_SETTINGS, cleared);
      setSettings(cleared);
    }
  }, []);

  const saveProfile = useCallback(async (c: Customer) => {
    setProfile(c);
    await storage.set(KEY_PROFILE, c);
  }, []);

  useEffect(() => {
    void (async () => {
      const [t, p, st, o, pin] = await Promise.all([
        storage.get<string>(KEY_TOKEN),
        storage.get<Customer>(KEY_PROFILE),
        storage.get<Settings>(KEY_SETTINGS),
        storage.get<boolean>(KEY_ONBOARDED),
        storage.get<string>(KEY_PIN),
      ]);
      if (st) {
        const merged = { ...DEFAULT_SETTINGS, ...st, notifications: { ...DEFAULT_SETTINGS.notifications, ...st.notifications } };
        setLang(merged.language);
        setSettings(merged);
      }
      setOnboarded(Boolean(o));
      setPinHash(pin);
      if (t && p) {
        setAuthToken(t);
        setToken(t);
        setProfile(p);
      }
      setReady(true);
      // Profil à jour en arrière-plan (statut KYC validé par l'équipe, etc.).
      if (t) {
        api
          .me(t)
          .then((r) => saveProfile(r.customer))
          .catch(() => undefined);
      }
    })();
  }, [saveProfile]);

  // Session révoquée côté serveur (autre appareil, équipe, suspension) : retour à la connexion.
  useEffect(() => {
    setUnauthorizedHandler(() => void clearSession());
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  // Notifications push : appareil enregistré sur le compte connecté (langue de l'appli comprise).
  const pushOn = Boolean(token && profile?.id) && settings.notifications.push;
  const pushLang = settings.language;
  useEffect(() => {
    if (pushOn) void registerPush(pushLang);
  }, [pushOn, pushLang]);

  // Identité en cours de vérification : on interroge le serveur régulièrement.
  const kycPending = profile?.kyc === "pending";
  useEffect(() => {
    if (!kycPending) return;
    let inFlight = false;
    const t = setInterval(() => {
      // Pas de requête en arrière-plan (batterie, données) ni de requêtes qui se chevauchent.
      if (inFlight || AppState.currentState !== "active") return;
      inFlight = true;
      api
        .me()
        .then((r) => saveProfile(r.customer))
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
        });
    }, 15000);
    return () => clearInterval(t);
  }, [kycPending, saveProfile]);

  // Retour au premier plan : tant que l'identité n'est pas vérifiée, on relit le statut (la décision a pu
  // arriver pendant que l'appli était fermée ou que la vérification Didit était ouverte).
  const kycStatus = profile?.kyc ?? null;
  const signedIn = Boolean(token);
  useEffect(() => {
    if (!signedIn || kycStatus === null || kycStatus === "verified") return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      api
        .me()
        .then((r) => saveProfile(r.customer))
        .catch(() => undefined);
    });
    return () => sub.remove();
  }, [signedIn, kycStatus, saveProfile]);

  // Verrouillage automatique : de retour au premier plan après AUTO_LOCK_MS en arrière-plan,
  // l'appli redemande le code PIN ou la biométrie (seulement si l'un des deux est activé).
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        backgroundAt.current ??= Date.now();
      } else if (state === "active") {
        const at = backgroundAt.current;
        backgroundAt.current = null;
        if (at !== null && Date.now() - at >= AUTO_LOCK_MS) setUnlocked(false);
      }
    });
    return () => sub.remove();
  }, []);

  const commit = useCallback(
    async (t: string, c: Customer) => {
      setAuthToken(t);
      setToken(t);
      setUnlocked(true);
      await storage.set(KEY_TOKEN, t);
      await saveProfile(c);
    },
    [saveProfile],
  );

  const value = useMemo<SessionValue>(
    () => ({
      ready,
      profile: token ? profile : null,
      settings,
      onboarded,
      locked: Boolean(token && profile && !unlocked && ((settings.pin && pinHash) || settings.biometric) && Platform.OS !== "web"),
      pending: pending ? { ...pending.challenge, email: pending.email } : null,
      signUp: async (p, password) => {
        try {
          const r = await api.signup({ ...p, password, device: deviceName() });
          await commit(r.token, r.customer);
          return { ok: true };
        } catch (e) {
          return { ok: false, error: message(e), code: e instanceof ApiError ? e.code : undefined };
        }
      },
      signInSocial: async (input) => {
        try {
          const r = await api.social({ ...input, device: deviceName() });
          if (r.needsProfile && r.signupToken && r.profile) return { ok: true, needsProfile: true, signupToken: r.signupToken, profile: r.profile };
          if (!r.token || !r.customer) return { ok: false, error: tr("Connexion impossible.") };
          await commit(r.token, r.customer);
          return { ok: true };
        } catch (e) {
          return { ok: false, error: message(e), code: e instanceof ApiError ? e.code : undefined };
        }
      },
      completeSocialSignup: async (input) => {
        try {
          const r = await api.socialComplete({ ...input, acceptedTerms: true, device: deviceName() });
          await commit(r.token, r.customer);
          return { ok: true };
        } catch (e) {
          return { ok: false, error: message(e), code: e instanceof ApiError ? e.code : undefined };
        }
      },
      startSignIn: async (email, password) => {
        try {
          const normalized = email.trim().toLowerCase();
          const challenge = await api.login(normalized, password, deviceName());
          setPending({ challenge, email: normalized, password });
          return { ok: true, needsCode: true };
        } catch (e) {
          return { ok: false, error: message(e) };
        }
      },
      completeSignIn: async (code) => {
        if (!pending) return { ok: false, error: tr("Connexion expirée. Reconnectez-vous."), restart: true };
        try {
          const r = await api.verify2fa(pending.challenge.challengeId, code);
          tempPassword.current = r.customer.mustChangePassword ? pending.password : null;
          await commit(r.token, r.customer);
          setPending(null);
          return { ok: true, mustChangePassword: r.customer.mustChangePassword };
        } catch (e) {
          const restart = e instanceof ApiError && (e.status === 410 || e.status === 403);
          if (restart) setPending(null);
          return { ok: false, error: message(e), restart };
        }
      },
      resendCode: async (channel) => {
        if (!pending) return { ok: false, error: tr("Connexion expirée. Reconnectez-vous.") };
        try {
          const challenge = await api.resend2fa(pending.challenge.challengeId, channel);
          setPending({ ...pending, challenge });
          return { ok: true, demoCode: challenge.demoCode, channel: challenge.channel, resendAfter: challenge.resendAfter };
        } catch (e) {
          // Code expiré (410) ou nombre d'envois atteint : cet écran ne peut plus aboutir, il faut se reconnecter.
          const restart = e instanceof ApiError && (e.status === 410 || (e.status === 429 && e.code !== "resend_too_soon"));
          if (restart) setPending(null);
          return { ok: false, error: message(e), restart };
        }
      },
      cancelSignIn: () => setPending(null),
      signOut: async () => {
        // L'appareil cesse de recevoir les notifications de ce compte avant la fin de la session.
        await unregisterPush(token);
        if (token) await api.logout(token).catch(() => undefined);
        await clearSession();
      },
      deleteAccount: async (password) => {
        try {
          await api.deleteMe(password);
          await clearSession();
          return { ok: true };
        } catch (e) {
          return { ok: false, error: message(e) };
        }
      },
      refresh: async () => {
        if (!token) return;
        const r = await api.me().catch(() => null);
        if (r) await saveProfile(r.customer);
      },
      update: async (patch) => {
        try {
          const r = await api.updateMe(patch);
          await saveProfile(r.customer);
          return { ok: true };
        } catch (e) {
          return { ok: false, error: message(e) };
        }
      },
      startDidit: async () => {
        try {
          const r = await api.startDidit();
          await saveProfile(r.customer);
          // Le serveur ne renvoie pas d'adresse quand l'identité est déjà vérifiée : rien à relancer.
          if (!r.url) return { ok: false, error: "", code: "already_verified" };
          return { ok: true, url: r.url, sessionToken: r.sessionToken ?? null };
        } catch (e) {
          return { ok: false, error: message(e), code: e instanceof ApiError ? e.code : undefined };
        }
      },
      refreshKyc: async () => {
        try {
          const r = await api.kycStatus();
          await saveProfile(r.customer);
          return { available: r.available === true, status: r.customer.kyc };
        } catch {
          return { available: null, status: null };
        }
      },
      submitKyc: async (document) => {
        try {
          const r = await api.submitKyc(document);
          await saveProfile(r.customer);
          return { ok: true };
        } catch (e) {
          return { ok: false, error: message(e), code: e instanceof ApiError ? e.code : undefined };
        }
      },
      updateSettings: async (patch) => {
        const next = { ...settings, ...patch, notifications: { ...settings.notifications, ...patch.notifications } };
        if (patch.language) setLang(patch.language);
        setSettings(next);
        await storage.set(KEY_SETTINGS, next);
      },
      changePassword: async (current, next) => {
        try {
          const r = await api.changePassword(current, next);
          await saveProfile(r.customer);
          return { ok: true };
        } catch (e) {
          return { ok: false, error: message(e) };
        }
      },
      replaceTemporaryPassword: async (next, current) => {
        const temp = current ?? tempPassword.current;
        if (!temp) return { ok: false, error: tr("Saisissez le mot de passe temporaire reçu par courriel.") };
        try {
          const r = await api.changePassword(temp, next);
          tempPassword.current = null;
          await saveProfile(r.customer);
          return { ok: true };
        } catch (e) {
          return { ok: false, error: message(e) };
        }
      },
      knowsTemporaryPassword: () => Boolean(tempPassword.current),
      setPin: async (pin) => {
        const h = pin ? await makePinRecord(pin) : null;
        setPinHash(h);
        await storage.remove(KEY_PIN_FAILS);
        if (h) await storage.set(KEY_PIN, h);
        else await storage.remove(KEY_PIN);
        const next = { ...settings, pin: Boolean(pin) };
        setSettings(next);
        await storage.set(KEY_SETTINGS, next);
      },
      checkPin: async (pin) => {
        const fails = (await storage.get<number>(KEY_PIN_FAILS)) ?? 0;
        if (!pinHash || fails >= PIN_MAX_FAILS) return { ok: false, left: 0 };
        let ok: boolean;
        if (pinHash.startsWith("v2$")) {
          const [, salt = "", expected = ""] = pinHash.split("$");
          ok = sameText(await pinDigest(pin, salt), expected);
        } else {
          // Ancien format (sans sel) : vérifié une dernière fois puis remplacé par le nouveau.
          ok = sameText(await hash(`pin:${pin}`), pinHash);
          if (ok) {
            const upgraded = await makePinRecord(pin);
            setPinHash(upgraded);
            await storage.set(KEY_PIN, upgraded);
          }
        }
        if (ok) {
          await storage.remove(KEY_PIN_FAILS);
          return { ok: true, left: PIN_MAX_FAILS };
        }
        const next = fails + 1;
        await storage.set(KEY_PIN_FAILS, next);
        return { ok: false, left: Math.max(0, PIN_MAX_FAILS - next) };
      },
      unlock: () => setUnlocked(true),
      finishOnboarding: async () => {
        setOnboarded(true);
        await storage.set(KEY_ONBOARDED, true);
      },
    }),
    [ready, token, profile, settings, onboarded, unlocked, pinHash, pending, commit, clearSession, saveProfile],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}

/** Règles de mot de passe communes (identiques au serveur). */
export const PASSWORD_RULES: { label: string; test: (v: string) => boolean }[] = [
  { label: tr("Au moins 8 caractères"), test: (v) => v.length >= 8 },
  { label: tr("Une majuscule et une minuscule"), test: (v) => /[a-z]/.test(v) && /[A-Z]/.test(v) },
  { label: tr("Au moins un chiffre"), test: (v) => /\d/.test(v) },
  { label: tr("Un caractère spécial (! ? @ # …)"), test: (v) => /[^A-Za-z0-9]/.test(v) },
];

export function passwordScore(v: string) {
  return PASSWORD_RULES.filter((r) => r.test(v)).length;
}

export function referralCode(p: Profile) {
  const base = p.firstName.normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 6) || "AMI";
  return `WST-${base}`;
}
