import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/money";
import { momoIsSandbox } from "@/lib/providers/payout";
import { orangeIsSandbox } from "@/lib/providers/orange";
import { pushTransfer } from "@/lib/push";
import { getReceiptByTransferId } from "@/lib/receipt";
import { renderReceiptPdf } from "@/lib/receipt-pdf";

/**
 * Courriels envoyés au client quand son transfert avance (Brevo, mêmes variables que les codes de
 * connexion : BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME). Sans Brevo : rien n'est envoyé.
 * Les mêmes étapes partent aussi en notification push sur l'appli (voir lib/push.ts).
 * Un échec d'envoi n'empêche jamais le transfert d'avancer (seulement journalisé, sans donnée perso).
 *
 * Un seul courriel par transfert réussi : à la livraison, avec le reçu PDF en pièce jointe. Le « paiement reçu »
 * reste visible dans l'appli (suivi + notification push) ; son courriel ne repart que si NOTIFY_EMAIL_PAYMENT_RECEIVED=1.
 * Les incidents (échec, paiement non conforme, annulation, expiration) sont toujours envoyés par courriel.
 */
export type NotifyKind = "payment_detected" | "delivered" | "payout_failed" | "payment_mismatch" | "expired" | "cancelled";

export const NOTIFY_KINDS: readonly string[] = ["payment_detected", "delivered", "payout_failed", "payment_mismatch", "expired", "cancelled"];

const esc = (s: string) => s.replace(/[<>&"]/g, "");

function content(kind: NotifyKind, t: { sandbox?: boolean; reference: string; receiveAmountXaf: number; receiveCurrency: string; totalCad: number; sendCurrency: string; failureReason: string | null }, who: string) {
  const received = formatMoney(t.receiveAmountXaf, t.receiveCurrency, "fr-CA");
  const paid = formatMoney(t.totalCad, t.sendCurrency, "fr-CA");
  switch (kind) {
    case "payment_detected":
      return { subject: `Paiement reçu : transfert ${t.reference}`, text: `Nous avons bien reçu votre paiement de ${paid}. L'envoi de ${received} à ${who} est en cours.` };
    case "delivered":
      if (t.sandbox) {
        return {
          subject: `Versement de TEST : transfert ${t.reference}`,
          text: `Phase de test : le versement de ${received} à ${who} a été simulé chez MTN (sandbox). AUCUN argent réel n'a été versé. Si vous avez payé, contactez-nous avec la référence ${t.reference} pour être remboursé.`,
        };
      }
      return { subject: `Argent livré : transfert ${t.reference}`, text: `Bonne nouvelle : ${who} a reçu ${received}. Vous aviez payé ${paid}. Votre reçu est joint à ce courriel (PDF).` };
    case "payout_failed":
      return { subject: `Problème de versement : transfert ${t.reference}`, text: `Le versement à ${who} n'a pas abouti${t.failureReason ? ` (${t.failureReason})` : ""}. Notre équipe vous contacte pour le relancer ou vous rembourser.` };
    case "payment_mismatch":
      return { subject: `Paiement à vérifier : transfert ${t.reference}`, text: `Le paiement reçu ne correspond pas au transfert (montant ou message). Notre équipe vous contacte.` };
    case "cancelled":
      return { subject: `Transfert annulé : ${t.reference}`, text: `Votre transfert a été annulé${t.failureReason ? ` (${t.failureReason})` : ""}. Si vous l'aviez payé, le remboursement vous est envoyé par virement Interac. Une question ? Répondez à ce courriel avec la référence ${t.reference}.` };
    case "expired":
      return { subject: `Transfert expiré : ${t.reference}`, text: `Nous n'avons pas reçu votre paiement dans le délai prévu : le transfert a été annulé. Si vous avez déjà payé, contactez-nous avec la référence ${t.reference}.` };
  }
}

/** Prévient le client : notification push sur ses appareils (appli) et courriel (Brevo). */
export async function notifyCustomer(transferId: string, kind: NotifyKind): Promise<void> {
  const key = process.env.BREVO_API_KEY?.trim();
  const senderEmail = process.env.BREVO_SENDER_EMAIL?.trim();
  try {
    const t = await prisma.transfer.findUnique({ where: { id: transferId }, include: { beneficiary: true } });
    if (!t) return;
    const sandbox = (t.payoutProvider === "momo" && momoIsSandbox()) || (t.payoutProvider === "orange" && orangeIsSandbox());
    await pushTransfer(t, kind, sandbox);
    // « Paiement reçu » : appli seulement (un seul courriel par transfert réussi, à la livraison).
    if (kind === "payment_detected" && process.env.NOTIFY_EMAIL_PAYMENT_RECEIVED !== "1") return;
    if (!key || !senderEmail || !t.senderEmail) return;
    const who = t.beneficiary.fullName.split(" ")[0] || t.beneficiary.fullName;
    const c = content(kind, { ...t, sandbox }, who);
    const name = t.senderName.split(" ")[0] || t.senderName;
    const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#f5f8ff;font-family:Arial,Helvetica,sans-serif;color:#0a1838">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;padding:32px">
<tr><td style="font-size:20px;font-weight:bold;color:#061a52">WorldSoft <span style="color:#0b4dff">Transfer</span></td></tr>
<tr><td style="padding-top:24px;font-size:16px">Bonjour ${esc(name)},</td></tr>
<tr><td style="padding-top:8px;font-size:15px;color:#4a5878;line-height:1.5">${esc(c.text)}</td></tr>
<tr><td style="padding-top:16px;font-size:13px;color:#8090ad">Référence : ${esc(t.reference)}. Suivez votre transfert dans l'application.</td></tr>
</table></td></tr></table></body></html>`;
    const base = (process.env.BREVO_API_URL?.trim() || "https://api.brevo.com/v3").replace(/\/$/, "");
    // Livraison : le reçu PDF part avec le courriel (jamais pour un versement simulé). Si le PDF échoue, le courriel part sans.
    let attachment: { name: string; content: string }[] | undefined;
    if (kind === "delivered" && !sandbox) {
      try {
        const receipt = await getReceiptByTransferId(transferId);
        if (receipt) {
          const pdf = await renderReceiptPdf(receipt, { lang: "fr" });
          attachment = [{ name: `recu-${t.reference}.pdf`.replace(/[^\w.-]/g, ""), content: Buffer.from(pdf).toString("base64") }];
        }
      } catch (error) {
        console.error("[notify] reçu PDF non joint", error instanceof Error ? error.message : "erreur");
      }
    }
    const res = await fetch(`${base}/smtp/email`, {
      method: "POST",
      headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: { email: senderEmail, name: process.env.BREVO_SENDER_NAME?.trim() || "WorldSoft Transfer" },
        to: [{ email: t.senderEmail, name: t.senderName }],
        subject: c.subject,
        htmlContent: html,
        textContent: `Bonjour ${name},\n\n${c.text}\n\nRéférence : ${t.reference}`,
        tags: [`transfer-${kind}`],
        ...(attachment ? { attachment } : {}),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error("[notify] Brevo a refusé l'envoi", kind, res.status);
  } catch (error) {
    console.error("[notify] envoi impossible", kind, error instanceof Error ? error.message : "erreur");
  }
}
