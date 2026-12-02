import { Link, router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { WstWordmark } from "@/components/brand";
import { SocialButtons } from "@/components/social-buttons";
import { Button, Field, H1, Notice, P, Screen, Small } from "@/components/ui";
import { API_URL } from "@/lib/api";
import { useSession } from "@/lib/session";
import { colors, fonts } from "@/lib/theme";
import { tr } from "@/lib/i18n";

export default function Login() {
  const { startSignIn } = useSession();
  // Arrivée depuis « Un compte existe déjà » à l'inscription : le courriel est déjà rempli.
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(typeof params.email === "string" ? params.email : "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<TextInput>(null);

  async function submit() {
    if (busy) return;
    setError(null);
    if (!email.trim() || !password) return setError(tr("Saisissez votre courriel et votre mot de passe."));
    setBusy(true);
    const r = await startSignIn(email, password);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (r.needsCode) return router.push("/auth/two-factor");
    router.replace(r.mustChangePassword ? "/auth/reset" : "/");
  }

  return (
    <Screen
      footer={
        <Text style={{ fontFamily: fonts.regular, textAlign: "center", color: colors.muted, fontSize: 14, paddingBottom: 4 }}>
          {tr("Pas encore de compte ?")}{" "}
          <Link href="/auth/signup" replace style={{ color: colors.brand, fontFamily: fonts.semibold }}>
            {tr("Créer un compte")}
          </Link>
        </Text>
      }
    >
      <View style={{ paddingTop: 24, marginBottom: 24 }}>
        <WstWordmark size={34} />
      </View>
      <H1>{tr("Connexion")}</H1>
      <P style={{ marginTop: 6, marginBottom: 22 }}>{tr("Connectez-vous à WorldSoft Transfer pour envoyer et suivre vos transferts.")}</P>
      <Field
        label={tr("Courriel")}
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <Field
        ref={passwordRef}
        label={tr("Mot de passe")}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Link href="/auth/forgot" style={{ color: colors.brand, fontFamily: fonts.semibold, fontSize: 14, marginBottom: 18 }}>
        {tr("Mot de passe oublié ?")}
      </Link>
      {error ? (
        <View style={{ marginBottom: 12 }}>
          <Notice tone="danger" icon="alert" text={error} />
        </View>
      ) : null}
      <Button title={tr("Se connecter")} onPress={submit} loading={busy} />
      <SocialButtons />
      {__DEV__ ? <Small style={{ textAlign: "center", marginTop: 12 }}>{tr("Serveur : {0}", tr(API_URL))}</Small> : null}
    </Screen>
  );
}
