-- Erena leftovers with no code reading them: the daily-brief email preference (the clinic brief is
-- weekly only) and personal API tokens (the browser-extension capture and MCP access they served are gone).
ALTER TABLE "User" DROP COLUMN "emailBriefs";
DROP TABLE "ApiToken";
