import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { Flag } from "@/components/flag";
import { Checkbox, SelectField } from "@/components/form";
import { Button, Field, H1, Header, Notice, P, Screen, Small } from "@/components/ui";
import { COUNTRIES, COUNTRY_CODES, type CountryCode } from "@/lib/corridors";
import { openSite } from "@/lib/links";
import { useSession } from "@/lib/session";
import { colors, fonts } from "@/lib/theme";
import { tr } from "@/lib/i18n";

/**
 * Dernière étape pour un nouveau client arrivé par Google ou Apple : le courriel est déjà confirmé par le
 * fournisseur ; il manque le téléphone et le pays (le profil et l'identité se terminent ensuite depuis l'accueil).
 */
export default function SocialProfile() {
  const params = useLocalSearchParams<{ token?: string; email?: string; firstName?: string; lastName?: string }>();
  const { completeSocialSignup } = useSession();
  const [country, setCountry] = useState<CountryCode>("CA");
  const [firstName, setFirstName] = useState(typeof params.firstName === "string" ? params.firstName : "");
  const [lastName, setLastName] = useState(typeof params.lastName === "string" ? params.lastName : "");
  const [phone, setPhone] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const c = COUNTRIES[country];

  /** Numéro sans indicatif ni zéro de tête (même règle que l'inscription par courriel). */
  function localPhone(): string {
    let d = phone.replace(/\D/g, "");
    if (phone.trim().startsWith("+") || d.length > 10) {
      if (d.startsWith(c.dialCode)) d = d.slice(c.dialCode.length);
    } else if (c.dialCode === "1" && d.length === 11 && d.startsWith("1")) d = d.slice(1);
    return d.replace(/^0+/, "");
  }

  async function submit() {
    if (busy) return;
    const e: Record<string, string> = {};
    if (firstName.trim().length < 1) e.firstName = tr("Prénom requis");
    if (lastName.trim().length < 1) e.lastName = tr("Nom requis");
    if (localPhone().length < (country === "CA" ? 10 : 8)) e.phone = tr("Numéro de téléphone invalide");
    if (!accepted) e.accepted = tr("Vous devez accepter les conditions");
    setErrors(e);
    if (Object.keys(e).length) return;
    if (typeof params.token !== "string") return router.replace("/auth/login");
    setBusy(true);
    const r = await completeSocialSignup({
      signupToken: params.token,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      phone: `+${c.dialCode} ${localPhone()}`,
      country,
      marketing,
    });
    setBusy(false);
    if (r.ok) return router.replace("/(tabs)");
    if (r.code === "email_taken" || r.code === "signup_expired") return router.replace("/auth/login");
    setErrors({ submit: r.error });
  }

  return (
    <Screen
      footer={
        <View style={{ gap: 10 }}>
          {errors.submit ? <Notice tone="danger" icon="alert" text={errors.submit} /> : null}
          <Button title={tr("Créer mon compte")} onPress={submit} loading={busy} />
        </View>
      }
    >
      <Header title={tr("Créer un compte")} onBack={() => (router.canGoBack() ? router.back() : router.replace("/auth/login"))} />
      <H1>{tr("Presque terminé")}</H1>
      <P style={{ marginTop: 6, marginBottom: 18 }}>{tr("Votre courriel {0} est confirmé. Il manque votre pays et votre téléphone.", params.email ?? "")}</P>
      <SelectField
        label={tr("Pays de résidence")}
        value={country}
        options={COUNTRY_CODES.map((code) => ({ value: code, label: COUNTRIES[code].name }))}
        onChange={(v) => setCountry(v as CountryCode)}
      />
      <Field label={tr("Prénom")} value={firstName} onChangeText={setFirstName} autoComplete="given-name" textContentType="givenName" error={errors.firstName} />
      <Field label={tr("Nom")} value={lastName} onChangeText={setLastName} autoComplete="family-name" textContentType="familyName" error={errors.lastName} />
      <Field
        label={tr("Numéro de téléphone")}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        autoComplete="tel"
        placeholder={c.phonePlaceholder}
        error={errors.phone}
        left={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Flag code={country} size={20} />
            <Text style={{ fontFamily: fonts.semibold, color: colors.ink }}>+{c.dialCode}</Text>
          </View>
        }
      />
      <Checkbox checked={accepted} onChange={setAccepted}>
        <Small style={{ color: colors.ink }}>
          {tr("J'accepte les")}{" "}
          <Text style={{ color: colors.brand }} onPress={() => openSite("/conditions")}>
            {tr("conditions d'utilisation")}
          </Text>{" "}{tr("et la")}{" "}
          <Text style={{ color: colors.brand }} onPress={() => openSite("/confidentialite")}>
            {tr("politique de confidentialité")}
          </Text>{" "}{tr("de PWFINTECH.")}
        </Small>
      </Checkbox>
      {errors.accepted ? <Text style={{ fontFamily: fonts.regular, color: colors.danger, fontSize: 13, marginTop: -6, marginBottom: 10 }}>{errors.accepted}</Text> : null}
      <Checkbox checked={marketing} onChange={setMarketing}>
        <Small style={{ color: colors.ink }}>{tr("Recevoir les offres et nouveautés par courriel (facultatif)")}</Small>
      </Checkbox>
    </Screen>
  );
}
