import * as Crypto from "expo-crypto";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";
import { API_URL, type SocialProvider } from "@/lib/api";

/**
 * Connexion avec Apple (iPhone) et Google (iPhone et Android). Les modules natifs sont chargés à la demande :
 * une version de l'appli sans eux, ou le web, n'affiche simplement pas les boutons et ne plante pas.
 *
 * Google : EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID (+ EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID sur iPhone) viennent de la console Google Cloud.
 * Ce sont des identifiants publics, pas des secrets. Sans eux, le bouton Google est masqué.
 */
export type SocialToken = { provider: SocialProvider; idToken: string; nonce?: string; givenName?: string; familyName?: string };
export type SocialOutcome = { ok: true; token: SocialToken } | { ok: false; cancelled: boolean; error?: string };

const WEB_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
const IOS_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();

export function googleAvailable(): boolean {
  if (Platform.OS === "web") return false;
  return Boolean(WEB_ID) && (Platform.OS !== "ios" || Boolean(IOS_ID));
}

export async function appleAvailable(): Promise<boolean> {
  // Android : « Se connecter avec Apple » passe par la page web d'Apple (voir signInWithAppleWeb).
  if (Platform.OS === "android") return true;
  if (Platform.OS !== "ios") return false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const A = require("expo-apple-authentication") as typeof import("expo-apple-authentication");
    return await A.isAvailableAsync();
  } catch {
    return false;
  }
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** Identifiant de service Apple (« Services ID ») utilisé par le flux web, créé sur developer.apple.com. */
const APPLE_SERVICES_ID = process.env.EXPO_PUBLIC_APPLE_SERVICES_ID?.trim() || "com.pwfintech.worldsoft.signin";
const APPLE_RETURN = "worldsofttransfer://auth/apple";

/** Android : page de connexion d'Apple dans le navigateur ; Apple renvoie le jeton à notre serveur, qui rouvre l'appli. */
async function signInWithAppleWeb(): Promise<SocialOutcome> {
  try {
    const raw = hex(await Crypto.getRandomBytesAsync(16));
    const state = hex(await Crypto.getRandomBytesAsync(12));
    const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw);
    const query = new URLSearchParams({
      client_id: APPLE_SERVICES_ID,
      redirect_uri: `${API_URL}/api/auth/apple/callback`,
      response_type: "id_token",
      response_mode: "form_post",
      scope: "name email",
      state,
      nonce: hashed,
    });
    const r = await WebBrowser.openAuthSessionAsync(`https://appleid.apple.com/auth/authorize?${query.toString()}`, APPLE_RETURN);
    if (r.type !== "success") return { ok: false, cancelled: true };
    const p = Linking.parse(r.url).queryParams ?? {};
    const get = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : undefined);
    if (get("state") !== state) return { ok: false, cancelled: false, error: "state" };
    const idToken = get("id_token");
    if (!idToken) return { ok: false, cancelled: get("error") === "user_cancelled_authorize", error: get("error") };
    let givenName: string | undefined;
    let familyName: string | undefined;
    try {
      const u = JSON.parse(get("user") ?? "{}") as { name?: { firstName?: string; lastName?: string } };
      givenName = u.name?.firstName || undefined;
      familyName = u.name?.lastName || undefined;
    } catch {
      /* nom absent : on le demandera dans le formulaire */
    }
    return { ok: true, token: { provider: "apple", idToken, nonce: raw, givenName, familyName } };
  } catch {
    return { ok: false, cancelled: false, error: "web" };
  }
}

export async function signInWithApple(): Promise<SocialOutcome> {
  if (Platform.OS === "android") return signInWithAppleWeb();
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const A = require("expo-apple-authentication") as typeof import("expo-apple-authentication");
    // Nonce : valeur aléatoire gardée ici ; Apple reçoit son empreinte, le serveur vérifie la correspondance.
    const raw = hex(await Crypto.getRandomBytesAsync(16));
    const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw);
    const c = await A.signInAsync({
      requestedScopes: [A.AppleAuthenticationScope.FULL_NAME, A.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
    if (!c.identityToken) return { ok: false, cancelled: false, error: "no_token" };
    return {
      ok: true,
      token: { provider: "apple", idToken: c.identityToken, nonce: raw, givenName: c.fullName?.givenName ?? undefined, familyName: c.fullName?.familyName ?? undefined },
    };
  } catch (e) {
    const code = (e as { code?: string }).code;
    return { ok: false, cancelled: code === "ERR_REQUEST_CANCELED", error: code };
  }
}

let configured = false;

export async function signInWithGoogle(): Promise<SocialOutcome> {
  if (!googleAvailable()) return { ok: false, cancelled: false, error: "not_configured" };
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const G = require("@react-native-google-signin/google-signin") as typeof import("@react-native-google-signin/google-signin");
    if (!configured) {
      G.GoogleSignin.configure({ webClientId: WEB_ID, ...(IOS_ID ? { iosClientId: IOS_ID } : {}) });
      configured = true;
    }
    const r = await G.GoogleSignin.signIn();
    if (r.type !== "success") return { ok: false, cancelled: true };
    const idToken = r.data.idToken;
    if (!idToken) return { ok: false, cancelled: false, error: "no_token" };
    return { ok: true, token: { provider: "google", idToken, givenName: r.data.user.givenName ?? undefined, familyName: r.data.user.familyName ?? undefined } };
  } catch (e) {
    const code = String((e as { code?: unknown }).code ?? "");
    return { ok: false, cancelled: code === "SIGN_IN_CANCELLED" || code === "-5", error: code || undefined };
  }
}
