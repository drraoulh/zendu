import * as Crypto from "expo-crypto";
import { Platform } from "react-native";
import type { SocialProvider } from "@/lib/api";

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

export async function signInWithApple(): Promise<SocialOutcome> {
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
