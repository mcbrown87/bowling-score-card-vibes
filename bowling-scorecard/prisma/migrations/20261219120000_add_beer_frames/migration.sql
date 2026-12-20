CREATE TABLE "beer_frames" (
    "storedImageId" TEXT NOT NULL,
    "frameNumber" INTEGER NOT NULL,
    "gameIndex" INTEGER NOT NULL,
    "teamId" TEXT,
    "playerId" TEXT,
    "playerName" TEXT,
    "boughtAt" TIMESTAMPTZ(3),

    CONSTRAINT "beer_frames_pkey" PRIMARY KEY ("storedImageId", "frameNumber", "gameIndex"),
    CONSTRAINT "beer_frames_frameNumber_check" CHECK ("frameNumber" BETWEEN 1 AND 10),
    CONSTRAINT "beer_frames_storedImageId_fkey" FOREIGN KEY ("storedImageId") REFERENCES "stored_images"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "beer_frames_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "bowling_teams"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "beer_frames_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "beer_frames_teamId_idx" ON "beer_frames"("teamId");
CREATE INDEX "beer_frames_playerId_idx" ON "beer_frames"("playerId");
