-- "App totals" (appUsage) and "Time per app" (appDetail) become one category, App usage, under the
-- appUsage policy. Each viewer's new value is the more restrictive of what the two answered before
-- (off < approval < auto), counting the defaults for rows nobody set. A stored row is written only
-- where the result differs from the new default (teens now default App usage to off for a parent).
CREATE TEMP TABLE "merged_app_usage" AS
WITH "linked" AS (
  -- Confirmed links: both sides accepted. "user_id is the kind of other_id".
  SELECT r."user_id", r."other_id", r."kind"
  FROM "relationships" r
  JOIN "relationships" back
    ON back."family_id" = r."family_id" AND back."user_id" = r."other_id" AND back."other_id" = r."user_id"
  WHERE r."accepted" AND back."accepted"
),
"pairs" AS (
  SELECT DISTINCT "sharer_id", "viewer_id" FROM "sharing_policies"
  WHERE "category" IN ('appUsage', 'appDetail')
),
"facts" AS (
  SELECT p."sharer_id", p."viewer_id",
    CASE
      WHEN EXISTS (SELECT 1 FROM "linked" l WHERE l."user_id" = p."viewer_id" AND l."other_id" = p."sharer_id" AND l."kind" = 'parent') THEN 'parent'
      WHEN EXISTS (SELECT 1 FROM "linked" l WHERE l."user_id" = p."viewer_id" AND l."other_id" = p."sharer_id" AND l."kind" = 'spouse') THEN 'spouse'
    END AS "relation",
    CASE
      WHEN b."birthdate" > current_date - interval '13 years' THEN 'under13'
      WHEN b."birthdate" > current_date - interval '18 years' THEN 'teen'
      WHEN b."birthdate" IS NOT NULL THEN 'adult'
      WHEN EXISTS (SELECT 1 FROM "family_members" m WHERE m."user_id" = p."sharer_id" AND m."role" = 'child')
        OR EXISTS (SELECT 1 FROM "linked" l WHERE l."user_id" = p."sharer_id" AND l."kind" = 'child') THEN 'under13'
      ELSE 'adult'
    END AS "band"
  FROM "pairs" p
  LEFT JOIN "birthdates" b ON b."user_id" = p."sharer_id"
),
"ranked" AS (
  SELECT f.*,
    -- What each half answered before: the choice that still applied, else the old default.
    COALESCE(
      (SELECT CASE s."access" WHEN 'off' THEN 0 WHEN 'approval' THEN 1 ELSE 2 END FROM "sharing_policies" s
        WHERE s."sharer_id" = f."sharer_id" AND s."viewer_id" = f."viewer_id" AND s."category" = 'appUsage'
          AND (f."band" = 'under13' OR s."updated_by" = f."sharer_id")),
      CASE WHEN f."relation" = 'spouse' OR (f."relation" = 'parent' AND f."band" IN ('under13', 'teen')) THEN 2 ELSE 0 END
    ) AS "totals",
    COALESCE(
      (SELECT CASE s."access" WHEN 'off' THEN 0 WHEN 'approval' THEN 1 ELSE 2 END FROM "sharing_policies" s
        WHERE s."sharer_id" = f."sharer_id" AND s."viewer_id" = f."viewer_id" AND s."category" = 'appDetail'
          AND (f."band" = 'under13' OR s."updated_by" = f."sharer_id")),
      CASE WHEN f."relation" = 'spouse' OR (f."relation" = 'parent' AND f."band" = 'under13') THEN 2 ELSE 0 END
    ) AS "perApp",
    CASE WHEN f."relation" = 'spouse' OR (f."relation" = 'parent' AND f."band" = 'under13') THEN 2 ELSE 0 END AS "newDefault"
  FROM "facts" f
),
"merged" AS (
  SELECT "sharer_id", "viewer_id", LEAST("totals", "perApp") AS "rank", "newDefault" FROM "ranked"
)
SELECT * FROM "merged";
--> statement-breakpoint
DELETE FROM "sharing_policies" s USING "merged_app_usage" m
WHERE s."sharer_id" = m."sharer_id" AND s."viewer_id" = m."viewer_id" AND s."category" IN ('appUsage', 'appDetail');
--> statement-breakpoint
INSERT INTO "sharing_policies" ("sharer_id", "viewer_id", "category", "access", "updated_by")
SELECT "sharer_id", "viewer_id", 'appUsage',
  CASE "rank" WHEN 0 THEN 'off' WHEN 1 THEN 'approval' ELSE 'auto' END,
  "sharer_id"
FROM "merged_app_usage" WHERE "rank" <> "newDefault";
--> statement-breakpoint
DROP TABLE "merged_app_usage";
