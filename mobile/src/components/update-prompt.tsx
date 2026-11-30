import * as Application from "expo-application";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Modal, Platform, StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui";
import { api, type AppVersionInfo } from "@/lib/api";
import { storage } from "@/lib/storage";
import { colors, fonts, radius } from "@/lib/theme";
import { tr } from "@/lib/i18n";

const KEY_DISMISSED = "wst.update.dismissed";
/** « Plus tard » : le popup revient au bout de 24 h (comme WhatsApp), ou plus tôt si une version plus récente sort. */
const SNOOZE_MS = 24 * 60 * 60 * 1000;
/** Au plus une vérification toutes les 15 minutes, même si l'appli passe souvent au premier plan. */
const CHECK_EVERY_MS = 15 * 60 * 1000;

type Dismissed = { build: number; at: number };

/**
 * Popup « Une nouvelle version est disponible ». L'équipe publie le numéro de build du store dans l'espace
 * équipe ; l'appli le compare à son propre numéro à l'ouverture et à chaque retour au premier plan.
 * - optionnelle : « Mettre à jour » / « Plus tard » ;
 * - obligatoire (en dessous de la version minimale) : « Mettre à jour » seulement.
 */
export function UpdatePrompt() {
  const [info, setInfo] = useState<AppVersionInfo | null>(null);
  const lastCheck = useRef(0);
  const build = Number(Application.nativeBuildVersion);

  const check = useCallback(async () => {
    if (Platform.OS !== "ios" && Platform.OS !== "android") return;
    if (!Number.isFinite(build) || build <= 0) return;
    if (Date.now() - lastCheck.current < CHECK_EVERY_MS) return;
    lastCheck.current = Date.now();
    try {
      const r = await api.appVersion(Platform.OS, build);
      if (r.update === "none") return setInfo(null);
      if (r.update === "optional") {
        const d = await storage.get<Dismissed>(KEY_DISMISSED);
        // Déjà reporté pour cette version il y a moins de 24 h : on ne redemande pas encore.
        if (d && d.build === build && Date.now() - d.at < SNOOZE_MS) return;
      }
      setInfo(r);
    } catch {
      /* hors ligne ou serveur indisponible : pas de popup */
    }
  }, [build]);

  useEffect(() => {
    // Première vérification juste après l'affichage (hors du corps de l'effet), puis à chaque retour au premier plan.
    const first = setTimeout(() => void check(), 0);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void check();
    });
    return () => {
      clearTimeout(first);
      sub.remove();
    };
  }, [check]);

  if (!info) return null;
  const required = info.update === "required";

  function later() {
    void storage.set(KEY_DISMISSED, { build, at: Date.now() } satisfies Dismissed);
    setInfo(null);
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={required ? undefined : later} statusBarTranslucent>
      <View style={s.backdrop}>
        <View style={s.card} accessibilityViewIsModal>
          <Text style={s.title}>{required ? tr("Mise à jour obligatoire") : tr("Mise à jour disponible")}</Text>
          <Text style={s.body}>
            {info.message ||
              (required
                ? tr("Cette version n'est plus prise en charge. Mettez à jour WorldSoft Transfer pour continuer à envoyer de l'argent.")
                : tr("Une nouvelle version de WorldSoft Transfer est disponible, avec des améliorations et des corrections de sécurité."))}
          </Text>
          {info.latestVersion ? <Text style={s.version}>{tr("Version {0}", info.latestVersion)}</Text> : null}
          <View style={{ gap: 8, marginTop: 18 }}>
            <Button title={tr("Mettre à jour")} onPress={() => void Linking.openURL(info.storeUrl).catch(() => undefined)} />
            {required ? null : <Button title={tr("Plus tard")} variant="ghost" onPress={later} />}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(13,13,13,0.45)", alignItems: "center", justifyContent: "center", padding: 24 },
  card: { width: "100%", maxWidth: 420, backgroundColor: colors.white, borderRadius: radius.xl, padding: 22 },
  title: { fontFamily: fonts.display, fontSize: 20, letterSpacing: -0.3, color: colors.ink },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: colors.ink, marginTop: 10 },
  version: { fontFamily: fonts.medium, fontSize: 13, color: colors.muted, marginTop: 10 },
});
