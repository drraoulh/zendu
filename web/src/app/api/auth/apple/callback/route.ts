
export const dynamic = "force-dynamic";

/** Schéma d'ouverture de l'appli (app.json : "scheme"). Seule destination possible : jamais une adresse reçue en paramètre. */
const APP_RETURN = "worldsofttransfer://auth/apple";

const field = (form: FormData | null, name: string, max: number): string => {
  const v = form?.get(name);
  return typeof v === "string" && v.length <= max ? v : "";
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * POST /api/auth/apple/callback — retour de « Se connecter avec Apple » sur Android (page web d'Apple).
 * Apple envoie ici { id_token, state, user? } en formulaire ; on renvoie le tout vers l'appli par son schéma
 * (worldsofttransfer://auth/apple?...). Rien n'est vérifié ni enregistré ici : l'appli transmet ensuite le jeton à
 * POST /api/auth/social, qui contrôle signature, destinataire, expiration et nonce.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const params = new URLSearchParams();
  const idToken = field(form, "id_token", 6000);
  const error = field(form, "error", 80);
  if (idToken) params.set("id_token", idToken);
  else params.set("error", error || "no_token");
  const state = field(form, "state", 200);
  if (state) params.set("state", state);
  // Apple n'envoie le nom (user) qu'à la toute première autorisation.
  const user = field(form, "user", 1000);
  if (user) params.set("user", user);

  const url = `${APP_RETURN}?${params.toString()}`;
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WorldSoft Transfer</title></head>
<body style="font-family:Arial,sans-serif;text-align:center;padding:48px 24px;color:#0d0d0d">
<p style="font-size:16px">Retour vers WorldSoft Transfer…</p>
<p><a href="${esc(url)}" style="display:inline-block;background:#0b4dff;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:15px">Ouvrir l'appli</a></p>
</body></html>`;
  return new Response(html, {
    status: 303,
    headers: { Location: url, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
