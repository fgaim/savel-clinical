-- Three roles: Reviewer merges into Editor (review, approve and publish are one editorial
-- role; the two-person rule still separates approving from publishing between editors).
ALTER TYPE "Role" RENAME TO "Role_old";
CREATE TYPE "Role" AS ENUM ('ANALYST', 'EDITOR', 'ADMIN');

ALTER TABLE "User" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "User"
  ALTER COLUMN "role" TYPE "Role" USING (CASE "role"::text WHEN 'REVIEWER' THEN 'EDITOR' ELSE "role"::text END)::"Role";
ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'ANALYST';

DROP TYPE "Role_old";
