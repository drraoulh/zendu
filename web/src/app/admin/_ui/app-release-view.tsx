"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { adminFetch, DbError, Field, inputClass, Message, PageTitle, Panel, useAdminT } from "./kit";

export type ReleaseRow = {
  platform: "ios" | "android";
  latestBuild: number;
  latestVersion: string;
  minBuild: number;
  message: string;
  storeUrl: string;
  updatedAt: string | null;
  updatedBy: string | null;
};

const LABEL = { ios: "iPhone (App Store)", android: "Android (Google Play)" } as const;
const HINT = {
  ios: "Numéro de build d'Expo/EAS (1, 2, 3…), visible dans App Store Connect ou TestFlight.",
  android: "Code de version (versionCode) de l'AAB envoyé à Google Play (ex. 9).",
} as const;

function ReleaseForm({ row }: { row: ReleaseRow }) {
  const { dateTime } = useAdminT();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ at: string | null; by: string | null } | null>(row.updatedAt ? { at: row.updatedAt, by: row.updatedBy } : null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setFeedback(null);
    try {
      const res = await adminFetch<{ release: { updatedAt: string; updatedBy: string | null } }>("/api/admin/app-release", "PUT", {
        platform: row.platform,
        latestBuild: Number(f.get("latestBuild")),
        latestVersion: String(f.get("latestVersion") ?? ""),
        minBuild: Number(f.get("minBuild")),
        message: String(f.get("message") ?? ""),
        storeUrl: String(f.get("storeUrl") ?? ""),
      });
      setSaved({ at: res.release.updatedAt, by: res.release.updatedBy });
      setFeedback({ ok: true, text: "Enregistré. Les clients dont l'appli est plus ancienne verront le popup à leur prochaine ouverture." });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : "Enregistrement impossible." });
    } finally {
      setBusy(false);
    }
  }

  const id = `rel-${row.platform}`;
  return (
    <Panel title={LABEL[row.platform]} id={`${id}-title`}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-latest`} label="Dernière version publiée (numéro de build)" hint={HINT[row.platform]}>
          <input id={`${id}-latest`} name="latestBuild" type="number" min={0} required defaultValue={row.latestBuild} className={inputClass} />
        </Field>
        <Field id={`${id}-label`} label="Nom de la version (affiché au client)" hint="Ex. 1.1.0">
          <input id={`${id}-label`} name="latestVersion" maxLength={20} defaultValue={row.latestVersion} className={inputClass} />
        </Field>
        <Field
          id={`${id}-min`}
          label="Version obligatoire (numéro de build)"
          hint="Les clients en dessous de ce numéro ne peuvent plus utiliser l'appli sans mettre à jour. Laissez 0 pour ne jamais bloquer."
        >
          <input id={`${id}-min`} name="minBuild" type="number" min={0} required defaultValue={row.minBuild} className={inputClass} />
        </Field>
        <Field id={`${id}-url`} label="Adresse du store (facultatif)" hint="Laissez vide : la page de l'appli sur le store est utilisée.">
          <input id={`${id}-url`} name="storeUrl" type="url" maxLength={300} defaultValue={row.storeUrl} placeholder="https://" className={inputClass} />
        </Field>
        <Field id={`${id}-msg`} label="Message du popup (nouveautés)" hint="400 caractères au plus. Vide : message standard." className="sm:col-span-2">
          <textarea id={`${id}-msg`} name="message" rows={3} maxLength={400} defaultValue={row.message} className={inputClass} />
        </Field>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={busy}>
            Publier la mise à jour
          </Button>
          {saved?.at && (
            <span className="text-xs text-muted">
              Dernière modification : {dateTime(saved.at)}
              {saved.by ? ` par ${saved.by}` : ""}
            </span>
          )}
        </div>
        {feedback && (
          <div className="sm:col-span-2">
            <Message ok={feedback.ok}>{feedback.text}</Message>
          </div>
        )}
      </form>
    </Panel>
  );
}

/** Page « Mises à jour » : publier une nouvelle version de l'appli et déclencher le popup chez les clients. */
export function AppReleaseView({ rows, dbError }: { rows: ReleaseRow[]; dbError: boolean }) {
  return (
    <div className="space-y-6">
      <PageTitle
        title="Mises à jour de l'appli"
        subtitle="Quand une nouvelle version est disponible sur le store, publiez son numéro de build ici : à l'ouverture suivante, un popup propose la mise à jour aux clients dont l'appli est plus ancienne."
      />
      {dbError ? (
        <DbError />
      ) : (
        <>
          <Panel>
            <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-ink">
              <li>Envoyez la nouvelle version sur le store (App Store / Google Play).</li>
              <li>Attendez qu&apos;elle soit disponible au public.</li>
              <li>Indiquez ici son numéro de build et enregistrez : le popup apparaît chez les clients.</li>
            </ol>
          </Panel>
          {rows.map((row) => (
            <ReleaseForm key={row.platform} row={row} />
          ))}
        </>
      )}
    </div>
  );
}
