-- DataMigration: normalize existing emails to trimmed lowercase.
-- The API now lowercases emails before lookup, so a mixed-case email
-- left in the DB could never log in again.
-- If two accounts differ only by case, the "users_email_key" unique index
-- makes this UPDATE fail and the migration aborts. Merge or remove one of
-- the accounts by hand, then re-run the migration.
UPDATE "users"
SET "email" = LOWER(TRIM("email"))
WHERE "email" <> LOWER(TRIM("email"));
