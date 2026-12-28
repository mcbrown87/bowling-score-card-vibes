CREATE TABLE "league_sessions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    CONSTRAINT "league_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "league_sessions_date_order_check" CHECK ("startDate" <= "endDate"),
    CONSTRAINT "league_sessions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "league_sessions_tenantId_startDate_endDate_idx"
    ON "league_sessions"("tenantId", "startDate", "endDate");
CREATE UNIQUE INDEX "league_sessions_one_open_per_tenant_idx"
    ON "league_sessions"("tenantId") WHERE "endDate" IS NULL;
CREATE INDEX "stored_images_league_date_idx" ON "stored_images"("tenantId", "isLeagueGame", "createdAt");
