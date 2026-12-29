CREATE FUNCTION bowling_score_fingerprint(total_score integer, frames jsonb, tenth_frame jsonb)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(
    'v1',
    total_score,
    (
      SELECT jsonb_agg(jsonb_path_query_array(frame, '$.rolls[*].pins') ORDER BY position)
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(frames) = 'array' THEN frames ELSE '[]'::jsonb END
      ) WITH ORDINALITY AS regular_frames(frame, position)
    ),
    jsonb_path_query_array(COALESCE(tenth_frame, 'null'::jsonb), '$.rolls[*].pins')
  )::text, 'UTF8')), 'hex');
$$;

ALTER TABLE "bowling_scores"
ADD COLUMN "scoreFingerprint" text GENERATED ALWAYS AS (
  bowling_score_fingerprint("totalScore", "frames", "tenthFrame")
) STORED NOT NULL;

CREATE INDEX "bowling_scores_scoreFingerprint_idx" ON "bowling_scores" ("scoreFingerprint");

ALTER TABLE "stored_images" ADD COLUMN "scorecardFingerprint" text;

CREATE FUNCTION stored_image_scorecard_fingerprint(image_id text)
RETURNS text
LANGUAGE sql STABLE
AS $$
  SELECT CASE WHEN count(*) > 0 THEN
    encode(sha256(convert_to(jsonb_build_array(
      'v2',
      jsonb_agg(entry ORDER BY "gameIndex")
    )::text, 'UTF8')), 'hex')
  END
  FROM (
    -- A manual correction supersedes the estimate at the same game index.
    SELECT DISTINCT ON ("gameIndex")
      "gameIndex",
      jsonb_build_array(
        "gameIndex",
        "playerId",
        CASE WHEN "playerId" IS NULL THEN
          NULLIF(lower(btrim(regexp_replace("playerName", '[[:space:]]+', ' ', 'g'))), '')
        END,
        "scoreFingerprint"
      ) AS entry
    FROM "bowling_scores"
    WHERE "storedImageId" = image_id
    ORDER BY "gameIndex", "isEstimate"
  ) AS current_scores;
$$;
CREATE FUNCTION refresh_stored_image_scorecard_fingerprint(image_id text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  fingerprint text;
BEGIN
  -- Serialize refreshes for the same image before reading its scores.
  PERFORM 1 FROM "stored_images" WHERE id = image_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  fingerprint := stored_image_scorecard_fingerprint(image_id);
  UPDATE "stored_images"
  SET "scorecardFingerprint" = fingerprint
  WHERE id = image_id AND "scorecardFingerprint" IS DISTINCT FROM fingerprint;
END;
$$;

CREATE FUNCTION sync_stored_image_scorecard_fingerprint()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM refresh_stored_image_scorecard_fingerprint(OLD."storedImageId");
  ELSE
    IF TG_OP = 'UPDATE' AND OLD."storedImageId" <> NEW."storedImageId" THEN
      PERFORM refresh_stored_image_scorecard_fingerprint(OLD."storedImageId");
    END IF;
    PERFORM refresh_stored_image_scorecard_fingerprint(NEW."storedImageId");
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER bowling_scores_sync_scorecard_fingerprint
AFTER INSERT OR DELETE OR UPDATE OF "storedImageId", "gameIndex", "isEstimate",
  "playerId", "playerName", "totalScore", "frames", "tenthFrame"
ON "bowling_scores"
FOR EACH ROW EXECUTE FUNCTION sync_stored_image_scorecard_fingerprint();

UPDATE "stored_images"
SET "scorecardFingerprint" = stored_image_scorecard_fingerprint(id)
WHERE EXISTS (
  SELECT 1 FROM "bowling_scores" WHERE "storedImageId" = "stored_images".id
);

CREATE INDEX "stored_images_tenantId_scorecardFingerprint_idx"
ON "stored_images" ("tenantId", "scorecardFingerprint");
