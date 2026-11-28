CREATE TYPE "LeagueGamePointKind" AS ENUM ('PLAYER', 'TEAM_TOTAL');

CREATE TABLE "league_game_results" (
    "storedImageId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "opponentTeamId" TEXT NOT NULL,
    "teamScore" INTEGER NOT NULL,
    "opponentScore" INTEGER NOT NULL,
    "teamPoints" DOUBLE PRECISION NOT NULL,
    "opponentPoints" DOUBLE PRECISION NOT NULL,
    "calculationVersion" INTEGER NOT NULL DEFAULT 1,
    "calculatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "league_game_results_pkey" PRIMARY KEY ("storedImageId")
);

CREATE TABLE "league_game_point_results" (
    "storedImageId" TEXT NOT NULL,
    "pointIndex" INTEGER NOT NULL,
    "kind" "LeagueGamePointKind" NOT NULL,
    "rank" INTEGER,
    "teamScore" INTEGER NOT NULL,
    "opponentScore" INTEGER NOT NULL,
    "teamPoints" DOUBLE PRECISION NOT NULL,
    "opponentPoints" DOUBLE PRECISION NOT NULL,
    "teamBowlingScoreId" TEXT,
    "opponentBowlingScoreId" TEXT,
    "teamPlayerId" TEXT,
    "opponentPlayerId" TEXT,

    CONSTRAINT "league_game_point_results_pkey" PRIMARY KEY ("storedImageId", "pointIndex")
);

CREATE INDEX "league_game_results_tenantId_idx" ON "league_game_results"("tenantId");
CREATE INDEX "league_game_results_teamId_idx" ON "league_game_results"("teamId");
CREATE INDEX "league_game_results_opponentTeamId_idx" ON "league_game_results"("opponentTeamId");
CREATE INDEX "league_game_point_results_teamBowlingScoreId_idx" ON "league_game_point_results"("teamBowlingScoreId");
CREATE INDEX "league_game_point_results_opponentBowlingScoreId_idx" ON "league_game_point_results"("opponentBowlingScoreId");
CREATE INDEX "league_game_point_results_teamPlayerId_idx" ON "league_game_point_results"("teamPlayerId");
CREATE INDEX "league_game_point_results_opponentPlayerId_idx" ON "league_game_point_results"("opponentPlayerId");

ALTER TABLE "league_game_results" ADD CONSTRAINT "league_game_results_storedImageId_fkey"
FOREIGN KEY ("storedImageId") REFERENCES "stored_images"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "league_game_results" ADD CONSTRAINT "league_game_results_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "league_game_results" ADD CONSTRAINT "league_game_results_teamId_fkey"
FOREIGN KEY ("teamId") REFERENCES "bowling_teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "league_game_results" ADD CONSTRAINT "league_game_results_opponentTeamId_fkey"
FOREIGN KEY ("opponentTeamId") REFERENCES "bowling_teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "league_game_point_results" ADD CONSTRAINT "league_game_point_results_storedImageId_fkey"
FOREIGN KEY ("storedImageId") REFERENCES "league_game_results"("storedImageId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "league_game_point_results" ADD CONSTRAINT "league_game_point_results_teamBowlingScoreId_fkey"
FOREIGN KEY ("teamBowlingScoreId") REFERENCES "bowling_scores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "league_game_point_results" ADD CONSTRAINT "league_game_point_results_opponentBowlingScoreId_fkey"
FOREIGN KEY ("opponentBowlingScoreId") REFERENCES "bowling_scores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "league_game_point_results" ADD CONSTRAINT "league_game_point_results_teamPlayerId_fkey"
FOREIGN KEY ("teamPlayerId") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "league_game_point_results" ADD CONSTRAINT "league_game_point_results_opponentPlayerId_fkey"
FOREIGN KEY ("opponentPlayerId") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill the current projection. Manual corrections win over estimates, matching
-- the stored-image serializer. Legacy rows without a team retain the positional split.
CREATE TEMP TABLE "_league_result_pairs" ON COMMIT DROP AS
WITH score_candidates AS (
  SELECT DISTINCT ON (score."storedImageId", score."gameIndex")
    score."id",
    score."storedImageId",
    score."gameIndex",
    score."playerId",
    COALESCE(
      score."teamId",
      CASE WHEN score."gameIndex" < 4 THEN image."teamId" ELSE image."opponentTeamId" END
    ) AS "assignedTeamId",
    GREATEST(
      COALESCE(score."totalScore", 0),
      COALESCE(
        CASE
          WHEN jsonb_typeof(score."tenthFrame" -> 'score') = 'number'
          THEN (score."tenthFrame" ->> 'score')::INTEGER
        END,
        0
      )
    ) AS "scoreValue",
    (
      score."totalScore" IS NOT NULL
      OR jsonb_typeof(score."tenthFrame" -> 'score') = 'number'
    ) AS "isUsable"
  FROM "bowling_scores" score
  JOIN "stored_images" image ON image."id" = score."storedImageId"
  WHERE image."isLeagueGame" = true
    AND image."teamId" IS NOT NULL
    AND image."opponentTeamId" IS NOT NULL
    AND image."teamId" <> image."opponentTeamId"
  ORDER BY score."storedImageId", score."gameIndex", score."isEstimate" ASC, score."updatedAt" DESC
), effective_scores AS (
  SELECT
    "id", "storedImageId", "gameIndex", "playerId", "assignedTeamId", "scoreValue"
  FROM score_candidates
  WHERE "isUsable" = true
), valid_images AS (
  SELECT image."id"
  FROM "stored_images" image
  JOIN effective_scores score ON score."storedImageId" = image."id"
  GROUP BY image."id", image."teamId", image."opponentTeamId"
  HAVING COUNT(*) = 8
    AND COUNT(*) FILTER (WHERE score."assignedTeamId" = image."teamId") = 4
    AND COUNT(*) FILTER (WHERE score."assignedTeamId" = image."opponentTeamId") = 4
), ranked_scores AS (
  SELECT
    score.*,
    ROW_NUMBER() OVER (
      PARTITION BY score."storedImageId", score."assignedTeamId"
      ORDER BY score."scoreValue" DESC, score."gameIndex" ASC
    )::INTEGER AS "scoreRank"
  FROM effective_scores score
  JOIN valid_images valid ON valid."id" = score."storedImageId"
)
SELECT
  image."id" AS "storedImageId",
  image."tenantId",
  image."teamId",
  image."opponentTeamId",
  team_score."scoreRank",
  team_score."id" AS "teamBowlingScoreId",
  opponent_score."id" AS "opponentBowlingScoreId",
  team_score."playerId" AS "teamPlayerId",
  opponent_score."playerId" AS "opponentPlayerId",
  team_score."scoreValue" AS "teamScore",
  opponent_score."scoreValue" AS "opponentScore"
FROM "stored_images" image
JOIN valid_images valid ON valid."id" = image."id"
JOIN ranked_scores team_score
  ON team_score."storedImageId" = image."id" AND team_score."assignedTeamId" = image."teamId"
JOIN ranked_scores opponent_score
  ON opponent_score."storedImageId" = image."id"
  AND opponent_score."assignedTeamId" = image."opponentTeamId"
  AND opponent_score."scoreRank" = team_score."scoreRank";

INSERT INTO "league_game_results" (
  "storedImageId", "tenantId", "teamId", "opponentTeamId", "teamScore", "opponentScore",
  "teamPoints", "opponentPoints", "calculationVersion", "calculatedAt"
)
SELECT
  "storedImageId",
  "tenantId",
  "teamId",
  "opponentTeamId",
  SUM("teamScore")::INTEGER,
  SUM("opponentScore")::INTEGER,
  (
    SUM(CASE WHEN "teamScore" = "opponentScore" THEN 0.5 WHEN "teamScore" > "opponentScore" THEN 1 ELSE 0 END)
    + CASE
        WHEN SUM("teamScore") = SUM("opponentScore") THEN 0.5
        WHEN SUM("teamScore") > SUM("opponentScore") THEN 1
        ELSE 0
      END
  )::DOUBLE PRECISION,
  (
    SUM(CASE WHEN "teamScore" = "opponentScore" THEN 0.5 WHEN "opponentScore" > "teamScore" THEN 1 ELSE 0 END)
    + CASE
        WHEN SUM("teamScore") = SUM("opponentScore") THEN 0.5
        WHEN SUM("opponentScore") > SUM("teamScore") THEN 1
        ELSE 0
      END
  )::DOUBLE PRECISION,
  1,
  CURRENT_TIMESTAMP
FROM "_league_result_pairs"
GROUP BY "storedImageId", "tenantId", "teamId", "opponentTeamId";

INSERT INTO "league_game_point_results" (
  "storedImageId", "pointIndex", "kind", "rank", "teamScore", "opponentScore",
  "teamPoints", "opponentPoints", "teamBowlingScoreId", "opponentBowlingScoreId",
  "teamPlayerId", "opponentPlayerId"
)
SELECT
  "storedImageId",
  "scoreRank" - 1,
  'PLAYER'::"LeagueGamePointKind",
  "scoreRank",
  "teamScore",
  "opponentScore",
  CASE WHEN "teamScore" = "opponentScore" THEN 0.5 WHEN "teamScore" > "opponentScore" THEN 1 ELSE 0 END,
  CASE WHEN "teamScore" = "opponentScore" THEN 0.5 WHEN "opponentScore" > "teamScore" THEN 1 ELSE 0 END,
  "teamBowlingScoreId",
  "opponentBowlingScoreId",
  "teamPlayerId",
  "opponentPlayerId"
FROM "_league_result_pairs"
UNION ALL
SELECT
  "storedImageId",
  4,
  'TEAM_TOTAL'::"LeagueGamePointKind",
  NULL,
  SUM("teamScore")::INTEGER,
  SUM("opponentScore")::INTEGER,
  CASE WHEN SUM("teamScore") = SUM("opponentScore") THEN 0.5 WHEN SUM("teamScore") > SUM("opponentScore") THEN 1 ELSE 0 END,
  CASE WHEN SUM("teamScore") = SUM("opponentScore") THEN 0.5 WHEN SUM("opponentScore") > SUM("teamScore") THEN 1 ELSE 0 END,
  NULL,
  NULL,
  NULL,
  NULL
FROM "_league_result_pairs"
GROUP BY "storedImageId";
