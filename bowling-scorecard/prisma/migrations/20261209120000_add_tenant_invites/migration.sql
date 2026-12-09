CREATE TABLE "tenant_invites" (
  "tokenHash" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "redeemedAt" TIMESTAMPTZ(3)
);

CREATE INDEX "tenant_invites_tenantId_idx" ON "tenant_invites"("tenantId");
