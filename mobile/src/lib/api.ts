import { getLang, intlLocale, tr } from "./i18n";
/**
 * Client de l'API PWFINTECH (Next.js, dossier web/).
 * L'URL se règle avec EXPO_PUBLIC_API_URL (ex. https://worldsofttransfer.com).
 */
/** Adresse normalisée : guillemets et espaces retirés, https:// ajouté si absent, sans « / » ni « /api » final. */
export function normalizeApiUrl(raw: string | undefined) {
  let url = (raw ?? "").trim().replace(/^["']|["']$/g, "").trim();
  // Sans variable (ex. construction cloud sans EXPO_PUBLIC_API_URL) : serveur de production dans l'appli
  // installée, localhost seulement en développement. Évite « Connexion impossible » chez tous les clients.
  if (!url) return __DEV__ ? "http://localhost:3000" : "https://worldsofttransfer.com";
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  // Appli installée : jamais de http en clair (le jeton de session et les mots de passe y transitent).
  if (!__DEV__) url = url.replace(/^http:/i, "https:");
  return url.replace(/\/+$/, "").replace(/\/api$/i, "");
}

export const API_URL = normalizeApiUrl(process.env.EXPO_PUBLIC_API_URL);

export type Network = { id: string; label: string; type: "mobile_money" | "bank" | "cash" };

export type CorridorMeta = {
  id: string;
  source: string;
  destination: string;
  active: boolean;
  minSend: number;
  maxSend: number;
  deliveryEstimate: string;
  sourceName: string;
  destName: string;
  sendCurrency: string;
  receiveCurrency: string;
  networks: Network[];
  /** Moyens de paiement ouverts maintenant (vide = envoi impossible depuis ce pays). Absent sur un ancien serveur. */
  payMethods?: PayMethod[];
};

export type Quote = {
  corridorId: string;
  sourceCountry: string;
  destCountry: string;
  sendCurrency: string;
  receiveCurrency: string;
  sendAmount: number;
  receiveAmount: number;
  rate: number;
  fee: number;
  total: number;
  deliveryEstimate: string;
  expiresAt: string;
  /** Heure de relevé du taux de marché (affichage « mis à jour il y a … »). */
  fx?: { fetchedAt: string };
};

export type TransferEvent = { id: string; type: string; message: string; createdAt: string };

export type Transfer = {
  id: string;
  reference: string;
  status: string;
  corridorId: string;
  sourceCountry: string;
  destCountry: string;
  sendCurrency: string;
  receiveCurrency: string;
  senderName: string;
  senderEmail: string;
  sendAmountCad: number;
  receiveAmountXaf: number;
  rate: number;
  feeCad: number;
  totalCad: number;
  payInProvider: string;
  createdAt: string;
  /** Virement Interac en attente : où et comment envoyer l'argent. */
  interac?: InteracInstructions;
  /** Paiement manuel en attente (envois depuis le Cameroun ou la Chine). */
  manual?: ManualPayInInstructions;
  beneficiary: {
    id?: string;
    fullName: string;
    phone: string;
    network: string;
    country: string;
    bankName?: string | null;
    accountMasked?: string | null;
    bankCode?: string | null;
  };
  events?: TransferEvent[];
};

export type InteracInstructions = {
  /** Adresse de dépôt PWFINTECH (null tant qu'elle n'est pas configurée sur le serveur). */
  email: string | null;
  /** Nom du titulaire que la banque du client affichera (absent sur un ancien serveur). */
  name?: string | null;
  amount: number;
  currency: "CAD";
  /** Référence à mettre en message du virement. */
  message: string;
  expiresAt: string;
  /** Mode démo : la réception peut être simulée depuis l'appli. */
  simulate: boolean;
};

/** Encaissement manuel depuis le Cameroun ou la Chine : le client envoie l'argent, l'équipe confirme. */
export type ManualPayInInstructions = {
  country: string;
  /** Moyen à utiliser : « MTN MoMo », « WeChat Pay »… */
  method: string;
  /** Numéro, identifiant et nom du compte qui reçoit. */
  lines: string[];
  amount: number;
  currency: string;
  /** Référence à mettre en message du paiement. */
  message: string;
  expiresAt: string;
  simulate: boolean;
};

export type PayMethod = "interac" | "card" | "manual";

export type PayInSession = { provider: "stripe" | "mock" | "interac" | "manual"; checkoutUrl?: string; sessionId: string; interac?: InteracInstructions; manual?: ManualPayInInstructions };

export type BeneficiaryInput = {
  fullName: string;
  phone?: string;
  network: string;
  bankName?: string;
  accountNumber?: string;
  bankCode?: string;
  /** Compte bancaire déjà utilisé (restauré depuis le serveur) : le numéro complet n'est jamais renvoyé à l'appli. */
  savedId?: string;
};

export type ServiceKind = "contact" | "shipping_quote" | "finance_appointment" | "tech_project";

export type Shipment = {
  number: string;
  origin: string;
  destination: string;
  mode: "air" | "sea";
  status: string;
  weightKg: number | null;
  estimatedDelivery: string | null;
  events: { status: string; label: string; location: string | null; at: string }[];
};

export type Address = { line1: string; line2?: string; city: string; region: string; postalCode?: string };

/** Compte client tel que renvoyé par /api/me. */
export type Customer = {
  id: string;
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
  country: string;
  region?: string | null;
  birthDate?: string | null;
  occupation?: string | null;
  jobTitle?: string | null;
  address?: Address | null;
  marketing?: boolean;
  kyc: "none" | "pending" | "verified" | "rejected";
  kycDocument?: string | null;
  /** "didit" quand l'identité est vérifiée par Didit. */
  kycProvider?: string | null;
  kycNote?: string | null;
  kycVerifiedAt?: string | null;
  mustChangePassword: boolean;
  passwordChangedAt?: string | null;
  createdAt: string;
};

export type SignupInput = Omit<Customer, "id" | "kyc" | "kycDocument" | "kycNote" | "kycVerifiedAt" | "mustChangePassword" | "passwordChangedAt" | "createdAt"> & {
  password: string;
  device?: string;
  /** Identifiant du défi de vérification du courriel réussi (voir api.emailCode / api.emailVerify). */
  emailProof?: string;
};

export type AppVersionInfo = {
  /** none : à jour · optional : popup avec « Plus tard » · required : popup bloquant. */
  update: "none" | "optional" | "required";
  latestVersion: string;
  message: string | null;
  storeUrl: string;
};

export type SocialProvider = "google" | "apple";

/** Réponse de « Continuer avec Google / Apple » : session active, ou profil à compléter (nouveau client). */
export type SocialResponse = {
  ok: true;
  token?: string;
  customer?: Customer;
  needsProfile?: boolean;
  signupToken?: string;
  profile?: { email: string; firstName: string; lastName: string };
};

export type DeviceSession = { id: string; device: string | null; createdAt: string; lastUsedAt: string; current: boolean };

export class ApiError extends Error {
  status: number;
  /** Code d'erreur du serveur (ex. "invalid_code", "challenge_expired"), s'il y en a un. */
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Étape 1 de la connexion (mot de passe correct) : code à 6 chiffres envoyé, à vérifier par verify2fa. */
export type LoginChallenge = {
  challengeId: string;
  channel: "sms" | "email";
  /** Destination masquée (« +1 •••• 42 », « d•••@exemple.com »). */
  destination: string;
  expiresAt: string;
  /** Secondes avant de pouvoir redemander un code. */
  resendAfter: number;
  attemptsLeft: number;
  /** Mode démo du serveur uniquement (aucun fournisseur SMS / courriel) : le code à saisir. */
  demoCode?: string;
};

function errorMessage(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const { code, limit, currency } = data as { code?: unknown; limit?: unknown; currency?: unknown };
  if ((code === "amount_too_low" || code === "amount_too_high") && typeof limit === "number" && typeof currency === "string") {
    const unit = currency === "XAF" ? "FCFA" : currency;
    return tr(code === "amount_too_low" ? "Montant minimum : {0} {1}." : "Montant maximum : {0} {1}.", limit.toLocaleString(intlLocale()), unit);
  }
  const err = (data as { error?: unknown }).error;
  if (typeof err === "string") return err;
  if (err && typeof err === "object") {
    const flat = err as { formErrors?: string[]; fieldErrors?: Record<string, string[] | undefined> };
    const first = flat.formErrors?.[0] ?? Object.values(flat.fieldErrors ?? {}).flat()[0];
    if (first) return first;
  }
  return null;
}

/** Jeton de session du client connecté (ajouté en Authorization: Bearer). */
let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

/** En-tête d'authentification du client connecté (téléchargements hors fetch JSON). */
export function authHeaders(): Record<string, string> {
  return authToken ? { Authorization: `Bearer ${authToken}` } : {};
}

export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Dernier échange avec le serveur : « hors ligne » après un échec réseau, rétabli dès qu'une réponse arrive.
 * Alimente le bandeau « Pas de connexion » (aucun module natif nécessaire).
 */
let offline = false;
const offlineListeners = new Set<() => void>();
function setOffline(value: boolean) {
  if (offline === value) return;
  offline = value;
  offlineListeners.forEach((l) => l());
}
export const networkState = {
  subscribe(listener: () => void) {
    offlineListeners.add(listener);
    return () => {
      offlineListeners.delete(listener);
    };
  },
  isOffline: () => offline,
};

async function request<T>(path: string, init?: RequestInit & { token?: string | null }): Promise<T> {
  let res: Response;
  let data: unknown = null;
  const token = init?.token !== undefined ? init.token : authToken;
  // Délai maximal : sans lui, un réseau mobile qui ne répond pas laisse l'écran bloqué sur le chargement.
  const controller = new AbortController();
  // Pas de délai pour la création d'un transfert : couper une requête que le serveur a déjà traitée
  // pourrait pousser à la renvoyer et créer un doublon.
  const noTimeout = init?.method === "POST" && /^\/api\/transfers\/?$/.test(path);
  const timer = noTimeout ? null : setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init?.headers,
      },
    });
    // Le délai court jusqu'à la fin de la lecture : une connexion qui s'arrête après les en-têtes ne bloque plus l'écran.
    data = await res.json().catch(() => null);
    if (controller.signal.aborted) throw new Error("timeout");
    setOffline(false);
  } catch {
    setOffline(true);
    throw new ApiError(
      __DEV__ ? `Serveur injoignable (${API_URL}). Vérifiez EXPO_PUBLIC_API_URL et votre réseau.` : tr("Connexion impossible. Vérifiez votre réseau."),
      0,
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
  // Session révoquée ou expirée : toute route authentifiée (pas seulement /api/me) ramène à la connexion.
  if (res.status === 401 && token && !path.startsWith("/api/auth/")) onUnauthorized?.();
  if (!res.ok) {
    const code = data && typeof data === "object" && typeof (data as { code?: unknown }).code === "string" ? (data as { code: string }).code : undefined;
    // Messages du serveur (en français) : traduits quand la phrase est connue du dictionnaire.
    throw new ApiError(tr(errorMessage(data) ?? "Une erreur est survenue."), res.status, code);
  }
  // Réponse « réussie » sans contenu exploitable (hors 204) : mieux vaut une erreur claire qu'un plantage plus loin.
  if (data === null && res.status !== 204) throw new ApiError(tr("Réponse inattendue du serveur. Réessayez."), res.status);
  return data as T;
}

export const api = {
  /** Envoie (ou renvoie, avec challengeId) un code à 6 chiffres au courriel de l'inscription. */
  emailCode: (email: string, firstName: string, challengeId?: string) =>
    request<{ ok: true; challengeId: string; resendAfter: number; required: boolean }>("/api/auth/signup/email-code", {
      method: "POST",
      body: JSON.stringify({ email, firstName, challengeId }),
      token: null,
    }),
  emailVerify: (challengeId: string, code: string) =>
    request<{ ok: true }>("/api/auth/signup/email-verify", { method: "POST", body: JSON.stringify({ challengeId, code }), token: null }),
  /** Connexion avec Google / Apple : on envoie le jeton d'identité, le serveur le vérifie. */
  social: (input: { provider: SocialProvider; idToken: string; nonce?: string; device?: string; givenName?: string; familyName?: string }) =>
    request<SocialResponse>("/api/auth/social", { method: "POST", body: JSON.stringify(input), token: null }),
  socialComplete: (input: { signupToken: string; firstName: string; lastName: string; phone: string; country: string; marketing?: boolean; acceptedTerms: true; device?: string }) =>
    request<{ token: string; customer: Customer }>("/api/auth/social/complete", { method: "POST", body: JSON.stringify(input), token: null }),
  signup: (input: SignupInput) => request<{ token: string; customer: Customer }>("/api/auth/signup", { method: "POST", body: JSON.stringify(input) }),
  // Code de connexion par courriel d'abord (Brevo) ; le SMS reste au choix sur l'écran de vérification.
  login: (email: string, password: string, device?: string) =>
    request<LoginChallenge>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password, device, channel: "email" }), token: null }),
  verify2fa: (challengeId: string, code: string) =>
    request<{ token: string; customer: Customer }>("/api/auth/verify-2fa", { method: "POST", body: JSON.stringify({ challengeId, code }), token: null }),
  resend2fa: (challengeId: string, channel?: "sms" | "email") =>
    request<LoginChallenge>("/api/auth/resend-2fa", { method: "POST", body: JSON.stringify({ challengeId, channel }), token: null }),
  logout: (token: string) => request<{ ok: true }>("/api/auth/logout", { method: "POST", token }),
  /** Cet appareil reçoit les notifications push du compte. */
  registerPush: (pushToken: string, platform: "ios" | "android", lang: string) =>
    request<{ ok: true }>("/api/me/push-token", { method: "POST", body: JSON.stringify({ token: pushToken, platform, lang }) }),
  unregisterPush: (pushToken: string, token?: string) =>
    request<{ ok: true }>("/api/me/push-token", { method: "DELETE", body: JSON.stringify({ token: pushToken }), ...(token ? { token } : {}) }),
  passwordReset: (email: string) => request<{ ok: true }>("/api/auth/password-reset", { method: "POST", body: JSON.stringify({ email }) }),
  me: (token?: string) => request<{ customer: Customer }>("/api/me", token ? { token } : undefined),
  updateMe: (patch: Partial<Customer> & { currentPassword?: string }) => request<{ customer: Customer }>("/api/me", { method: "PATCH", body: JSON.stringify(patch) }),
  deleteMe: (password: string) => request<{ ok: true }>("/api/me", { method: "DELETE", body: JSON.stringify({ password }) }),
  changePassword: (current: string, next: string, token?: string) =>
    request<{ customer: Customer }>("/api/me/password", { method: "POST", body: JSON.stringify({ current, next }), ...(token ? { token } : {}) }),
  /** Vérification Didit : ouvre une session (pièce + selfie) et renvoie la page à ouvrir. */
  startDidit: () => request<{ url: string; sessionToken?: string | null; customer: Customer }>("/api/me/kyc/didit", { method: "POST" }),
  /** Relit la décision Didit ; `available` = Didit branché sur le serveur. */
  kycStatus: () => request<{ customer: Customer; available?: boolean }>("/api/me/kyc/didit"),
  submitKyc: (document: string) => request<{ customer: Customer }>("/api/me/kyc", { method: "POST", body: JSON.stringify({ document }) }),
  myTransfers: () => request<Transfer[]>("/api/me/transfers"),
  sessions: () => request<DeviceSession[]>("/api/me/sessions"),
  revokeSession: (id: string) => request<{ ok: true }>(`/api/me/sessions/${encodeURIComponent(id)}`, { method: "DELETE" }),
  revokeOtherSessions: () => request<{ ok: true; revoked: number }>("/api/me/sessions", { method: "DELETE" }),
  corridors: () => request<CorridorMeta[]>("/api/quotes?meta=corridors"),
  /** Mise à jour disponible ? (aucune donnée personnelle : sans jeton). */
  appVersion: (platform: "ios" | "android", build: number) =>
    request<AppVersionInfo>(`/api/app-version?platform=${platform}&build=${build}`, { token: null }),
  /** `network` : mode de réception, transmis pour un éventuel prix par mode (sans effet aujourd'hui). */
  quote: (corridorId: string, amount: number, mode: "send" | "receive" = "send", network?: string) =>
    request<Quote>("/api/quotes", {
      method: "POST",
      body: JSON.stringify({ corridorId, network, ...(mode === "send" ? { sendAmount: amount } : { receiveAmount: amount }) }),
    }),
  createTransfer: (
    input: {
      corridorId: string;
      sendAmount?: number;
      /** Montant exact à recevoir : le serveur calcule alors le montant envoyé. */
      receiveAmount?: number;
      senderName: string;
      senderEmail: string;
      beneficiary: BeneficiaryInput;
      payMethod: PayMethod;
      /** Total et montant reçu affichés au client : le serveur refuse (409) si le taux a changé entre-temps. */
      expectedTotal?: number;
      expectedReceive?: number;
    },
    idempotencyKey?: string,
  ) =>
    request<{ transfer: Transfer; payIn: PayInSession }>("/api/transfers", {
      method: "POST",
      body: JSON.stringify(input),
      ...(idempotencyKey ? { headers: { "Idempotency-Key": idempotencyKey } } : {}),
    }),
  transfer: (id: string) => request<Transfer>(`/api/transfers/${encodeURIComponent(id)}`),
  submitRequest: (input: { kind: ServiceKind; name: string; email: string; phone?: string; payload: Record<string, unknown> }) =>
    request<{ ok: true; reference: string }>("/api/requests", { method: "POST", body: JSON.stringify({ ...input, locale: getLang() }) }),
  slots: (date: string) => request<{ date: string; slots: string[]; timezone: string }>(`/api/appointments/slots?date=${date}`),
  trackShipment: (number: string) => request<{ shipment: Shipment }>(`/api/shipments/track?number=${encodeURIComponent(number)}`),
  interacDeclare: (id: string) =>
    request<{ ok: true; status: string }>(`/api/transfers/${encodeURIComponent(id)}/interac`, { method: "POST", body: JSON.stringify({ action: "declare" }) }),
  simulatePay: (id: string) => request<Transfer>(`/api/transfers/${encodeURIComponent(id)}/simulate-pay`, { method: "POST" }),
};
