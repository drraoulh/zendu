import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated, View, useWindowDimensions } from "react-native";
import { WstWordmark } from "@/components/brand";
import { Icon } from "@/components/icons";
import { Button, Card, H1, P, Screen, Small, SummaryRow } from "@/components/ui";
import { api, type Transfer } from "@/lib/api";
import { findCorridor, useCorridors } from "@/lib/corridors";
import { deliveryEstimate, etaLabel, money, networkLabel } from "@/lib/format";
import { useStore } from "@/lib/store";
import { colors, fonts, tabular } from "@/lib/theme";
import { PaymentLogo } from "@/components/payment-logo";
import { tr } from "@/lib/i18n";

export default function Success() {
  const { id, card } = useLocalSearchParams<{ id: string; card?: string }>();
  const { resetDraft } = useStore();
  const [t, setT] = useState<Transfer | null>(null);
  const [failed, setFailed] = useState(false);
  const corridors = useCorridors();
  // Écran court (568 px) : trois rangées de boutons masquaient la moitié du récapitulatif ;
  // « Retour à l'accueil » passe alors sous le contenu.
  const short = useWindowDimensions().height < 640;

  // Un seul mouvement dans toute l'appli : à la confirmation, la coche puis le montant se posent une fois.
  const [pop] = useState(() => new Animated.Value(0));
  const shown = Boolean(t);
  useEffect(() => {
    if (!shown) return;
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!alive) return;
      if (reduce) pop.setValue(1);
      else Animated.spring(pop, { toValue: 1, friction: 7, tension: 70, useNativeDriver: true }).start();
    });
    return () => {
      alive = false;
    };
  }, [shown, pop]);

  useEffect(() => {
    resetDraft();
    void api
      .transfer(id)
      .then(setT)
      .catch(() => setFailed(true));
  }, [id, resetDraft]);

  if (!t) {
    // Paiement déjà accepté : si le détail ne se charge pas, on n'affiche pas un chargement sans fin.
    return (
      <Screen
        footer={
          failed ? (
            <View style={{ gap: 8 }}>
              <Button title={tr("Suivre le transfert")} onPress={() => router.replace({ pathname: "/transfer/[id]", params: { id } })} />
              <Button title={tr("Retour à l'accueil")} variant="ghost" onPress={() => router.dismissTo("/(tabs)")} />
            </View>
          ) : undefined
        }
      >
        {failed ? (
          <View style={{ alignItems: "center", paddingTop: 60, gap: 10 }}>
            <Icon name="check" color={colors.success} size={42} strokeWidth={2.4} />
            <H1 style={{ textAlign: "center" }}>{tr("Paiement réussi")}</H1>
            <P style={{ textAlign: "center" }}>{tr("Le détail du transfert n'a pas pu être chargé. Vous le retrouverez dans votre historique.")}</P>
          </View>
        ) : (
          <ActivityIndicator style={{ marginTop: 120 }} color={colors.brand} size="large" />
        )}
      </Screen>
    );
  }

  const eta = deliveryEstimate(findCorridor(corridors, t.corridorId).deliveryEstimate, t.beneficiary.network);

  const first = t.beneficiary.fullName.split(" ")[0];

  return (
    <Screen
      footer={
        <View style={{ gap: 8 }}>
          <Button title={tr("Suivre le transfert")} onPress={() => router.replace({ pathname: "/transfer/[id]", params: { id: t.id } })} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button title={tr("Voir le reçu")} variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => router.push({ pathname: "/receipt/[id]", params: { id: t.id, card: card ?? "" } })} />
            <Button
              title={tr("Prévenir {0}", first)}
              variant="secondary"
              size="sm"
              style={{ flex: 1 }}
              onPress={() => router.push({ pathname: "/receipt/[id]", params: { id: t.id, card: card ?? "", mode: "recipient" } })}
            />
          </View>
          {short ? null : <Button title={tr("Retour à l'accueil")} variant="ghost" onPress={() => router.dismissTo("/(tabs)")} />}
        </View>
      }
    >
      <View style={{ alignItems: "center", paddingTop: short ? 4 : 12, gap: 8 }}>
        <View style={{ marginBottom: short ? 4 : 14 }}>
          <WstWordmark size={short ? 22 : 26} />
        </View>
        <Animated.View
          style={{
            width: 84,
            height: 84,
            borderRadius: 28,
            backgroundColor: colors.successSoft,
            alignItems: "center",
            justifyContent: "center",
            opacity: pop,
            transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
          }}
        >
          <Icon name="check" color={colors.success} size={42} strokeWidth={2.4} />
        </Animated.View>
        <H1 style={{ textAlign: "center" }}>{tr("Paiement réussi")}</H1>
        <P style={{ textAlign: "center" }}>{tr("{0} recevra", t.beneficiary.fullName)}</P>
        <Animated.Text
          style={[
            { fontFamily: fonts.display, fontSize: 40, letterSpacing: -0.8, color: colors.brand, ...tabular },
            { opacity: pop, transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] },
          ]}
        >
          {money(t.receiveAmountXaf, t.receiveCurrency)}
        </Animated.Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <PaymentLogo id={t.beneficiary.network} size={22} />
          <Small>{tr("via {0}", networkLabel(t.beneficiary.network))}</Small>
        </View>
      </View>
      <Card style={{ marginTop: 20 }}>
        <SummaryRow label={tr("Référence")} value={t.reference} strong />
        <SummaryRow label={tr("Montant payé")} value={money(t.totalCad, t.sendCurrency)} />
        <SummaryRow label={tr("Délai estimé")} value={etaLabel(eta)} />
        {card ? <SummaryRow label={tr("Payé avec")} value={card} /> : null}
      </Card>
      <Small style={{ textAlign: "center", marginTop: 12 }}>{tr("Un courriel avec votre reçu PDF sera envoyé à {0} quand l'argent sera livré.", t.senderEmail)}</Small>
      {short ? <Button title={tr("Retour à l'accueil")} variant="ghost" style={{ marginTop: 8 }} onPress={() => router.dismissTo("/(tabs)")} /> : null}
    </Screen>
  );
}
