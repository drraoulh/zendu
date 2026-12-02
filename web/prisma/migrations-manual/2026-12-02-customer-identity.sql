-- Connexion avec Google / Apple : identité externe (provider + sujet) rattachée à un client.
-- Additif seulement (table nouvelle). Sans elle, la route /api/auth/social répond « indisponible » : rien d'autre ne change.
CREATE TABLE IF NOT EXISTS "CustomerIdentity" (
  "id" TEXT PRIMARY KEY,
  "customerId" TEXT NOT NULL REFERENCES "Customer"("id") ON DELETE CASCADE,
  "provider" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "email" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerIdentity_provider_subject_key" ON "CustomerIdentity" ("provider", "subject");
CREATE INDEX IF NOT EXISTS "CustomerIdentity_customerId_idx" ON "CustomerIdentity" ("customerId");
ALTER TABLE "CustomerIdentity" ENABLE ROW LEVEL SECURITY;
