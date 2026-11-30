-- Mises à jour de l'appli mobile : une ligne par plateforme (ios, android), modifiable depuis l'espace équipe.
-- Additif seulement (table nouvelle). Sans cette table, l'API répond « aucune mise à jour » : rien ne casse.
CREATE TABLE IF NOT EXISTS "AppRelease" (
  "platform" TEXT PRIMARY KEY,
  "latestBuild" INTEGER NOT NULL DEFAULT 0,
  "latestVersion" TEXT NOT NULL DEFAULT '',
  "minBuild" INTEGER NOT NULL DEFAULT 0,
  "message" TEXT,
  "storeUrl" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedBy" TEXT
);
ALTER TABLE "AppRelease" ENABLE ROW LEVEL SECURITY;
