-- Grant tasks.edit_own_effort to existing built-in QA, DEVELOPER, and PM IAM roles
UPDATE "IamRole"
SET "permissions" = array_append("permissions", 'tasks.edit_own_effort')
WHERE "builtInKey" IN ('QA', 'DEVELOPER', 'PM')
  AND NOT ('tasks.edit_own_effort' = ANY("permissions"));
