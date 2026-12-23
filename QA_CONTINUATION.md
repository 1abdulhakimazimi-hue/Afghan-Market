# Afghan Market QA — Continuation Notes

Continue from branch `qa/autonomous-hardening-2026-12-24` in repository `1abdulhakimazimi-hue/Afghan-Market`. Do not restart from main.

## Hard constraints
- Never merge, publish, deploy to the public site, modify `main`, touch production DB/user data, or build/publish an APK without separate approval.
- Keep all work on independent QA branches and use only the Neon test project `Afghan-Market-Test` / branch `br-bitter-frog-boex0wqi`.
- Do not expose credentials or store secrets in GitHub files/logs.
- Do not spend money or enable paid services.

## Current branch work
- Strict GitHub release redirect allowlist and URL validation.
- Range/206 handling for Blob and S3 APK downloads, with Content-Range validation.
- Neon S3 presigned upload route, staging key, APK signature check, server-owned copy to published key, and staging cleanup.
- Same-origin logout; 30-day user sessions.
- Native download speed/byte progress in app page and download history.
- Tests for byte ranges, redirect safety, APK ZIP signature, logout origin, S3 presigning, plus repository-wide static security inventory.
- Read `QA_REPORT.md` for current details.

## Neon test environment
- Project ID: `morning-water-10720466`
- Branch ID: `br-bitter-frog-boex0wqi`
- Database: `neondb`
- Region: `us-east-2`
- Tables: 10; indexes: 24; pgcrypto present.
- QA rows cleaned; all test table counts zero.
- Private bucket `afghan-market-connection-test` exists and is empty.

## Blockers
- Direct transfer to Neon Storage failed because the execution environment could not resolve its hostname.
- Creating a separate Vercel project was denied with 403.
- The existing Vercel project has environment variables shared across Preview/Production; do not deploy QA there.
- No live HTTP API runtime is currently connected to the Neon test branch.
- No APK was built or installed.

## Immediate next actions
1. Check the newest Code Quality and Visual QA workflow runs on this branch; fix any failures and rerun.
2. Update `QA_REPORT.md` with final workflow IDs, exact static audit counts, and the final branch commit.
3. Only proceed with live API/storage tests after an isolated preview runtime is available with test-only credentials. Never reuse unknown existing Preview/Production variables.
4. Verify that main and PR #20 remain unchanged and open/draft.
5. Keep the branch unmerged and undeployed.
