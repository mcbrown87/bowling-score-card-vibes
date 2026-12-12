CREATE TABLE "mcp_grants" (
  "codeHash" TEXT PRIMARY KEY,
  "tokenHash" TEXT UNIQUE,
  "userId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "redirectUri" TEXT NOT NULL,
  "resource" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "challenge" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "tokenExpires" TIMESTAMP(3),
  "refreshTokenHash" TEXT,
  "refreshTokenExpires" TIMESTAMP(3),
  CONSTRAINT "mcp_grants_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId")
    REFERENCES "tenant_memberships"("tenantId", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "mcp_grants_userId_idx" ON "mcp_grants"("userId");
CREATE INDEX "mcp_grants_tenantId_idx" ON "mcp_grants"("tenantId");
CREATE UNIQUE INDEX "mcp_grants_refreshTokenHash_key" ON "mcp_grants"("refreshTokenHash");
