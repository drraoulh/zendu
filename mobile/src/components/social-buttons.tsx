import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Notice } from "@/components/ui";
import { useSession } from "@/lib/session";
import { appleAvailable, googleAvailable, signInWithApple, signInWithGoogle, type SocialOutcome } from "@/lib/social";
import { colors, fonts, radius } from "@/lib/theme";
import { tr } from "@/lib/i18n";

/** Logo « G » de Google aux couleurs officielles (obligatoire dans le bouton de connexion Google). */
function GoogleG({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden>
      <Path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <Path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <Path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <Path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z" />
    </Svg>
  );
}

/** Logo Apple (pomme) en blanc, pour le bouton noir « Continuer avec Apple ». */
function AppleMark({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden>
      <Path
        fill="#fff"
        d="M16.37 12.62c-.02-2.2 1.8-3.26 1.88-3.31-1.02-1.5-2.61-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.1 8.79.74 1.06 1.61 2.25 2.75 2.21 1.1-.04 1.52-.71 2.85-.71 1.33 0 1.7.71 2.87.69 1.18-.02 1.94-1.08 2.66-2.15.84-1.23 1.18-2.42 1.2-2.48-.03-.01-2.3-.88-2.31-3.54zM14.2 6.13c.61-.74 1.02-1.77.91-2.79-.88.04-1.94.59-2.57 1.32-.56.65-1.06 1.7-.93 2.7.98.08 1.98-.5 2.59-1.23z"
      />
    </Svg>
  );
}

/**
 * « Continuer avec Apple » (iPhone) et « Continuer avec Google ». Un client déjà connu entre directement ;
 * un nouveau client passe par un court écran (téléphone, pays) puis arrive à l'accueil.
 * Rien ne s'affiche si le fournisseur n'est pas disponible sur cet appareil ou dans cette version.
 */
export function SocialButtons({ label = "ou" }: { label?: string }) {
  const { signInSocial } = useSession();
  const [apple, setApple] = useState(false);
  const [busy, setBusy] = useState<"apple" | "google" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const google = googleAvailable();

  useEffect(() => {
    let alive = true;
    void appleAvailable().then((ok) => alive && setApple(ok));
    return () => {
      alive = false;
    };
  }, []);

  if (!apple && !google) return null;

  async function run(which: "apple" | "google") {
    if (busy) return;
    setError(null);
    setBusy(which);
    const o: SocialOutcome = which === "apple" ? await signInWithApple() : await signInWithGoogle();
    if (!o.ok) {
      setBusy(null);
      if (!o.cancelled) setError(tr("Connexion impossible. Réessayez ou utilisez votre courriel."));
      return;
    }
    const r = await signInSocial(o.token);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    if (r.needsProfile && r.signupToken && r.profile) {
      return router.push({
        pathname: "/auth/social-profile",
        params: { token: r.signupToken, email: r.profile.email, firstName: r.profile.firstName, lastName: r.profile.lastName },
      });
    }
    router.replace("/");
  }

  return (
    <View style={{ gap: 10, marginTop: 8 }}>
      <View style={s.divider}>
        <View style={s.line} />
        <Text style={s.or}>{tr(label)}</Text>
        <View style={s.line} />
      </View>
      {apple ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("Continuer avec Apple")}
          onPress={() => void run("apple")}
          style={({ pressed }) => [s.btn, { backgroundColor: "#000", borderColor: "#000", opacity: busy ? 0.6 : pressed ? 0.85 : 1 }]}
        >
          <AppleMark />
          <Text style={[s.text, { color: "#fff" }]}>{tr("Continuer avec Apple")}</Text>
        </Pressable>
      ) : null}
      {google ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("Continuer avec Google")}
          onPress={() => void run("google")}
          style={({ pressed }) => [s.btn, { backgroundColor: colors.white, borderColor: "rgba(27,27,27,0.2)", opacity: busy ? 0.6 : pressed ? 0.85 : 1 }]}
        >
          <GoogleG />
          <Text style={[s.text, { color: colors.ink }]}>{tr("Continuer avec Google")}</Text>
        </Pressable>
      ) : null}
      {error ? <Notice tone="danger" icon="alert" text={error} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  divider: { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 6 },
  line: { flex: 1, height: 1, backgroundColor: colors.line },
  or: { fontFamily: fonts.medium, fontSize: 13, color: colors.muted },
  btn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 52, borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: 18 },
  text: { fontFamily: fonts.semibold, fontSize: 16 },
});
