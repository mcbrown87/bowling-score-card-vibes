BEGIN;

UPDATE "app_config"
SET "value" =
    ("value" - 'localModelArtifactId' - 'localModelName' - 'mlServiceUrl')
    || CASE WHEN "value"->>'activeProvider' = 'local'
        THEN '{"activeProvider":"openai"}'::jsonb
        ELSE '{}'::jsonb
    END
WHERE "key" = 'runtime-settings'
  AND jsonb_typeof("value") = 'object';

DROP TABLE "model_artifacts";

COMMIT;
