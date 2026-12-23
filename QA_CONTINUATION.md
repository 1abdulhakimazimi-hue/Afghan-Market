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
- Neon S3 presigned upload route, staging key, APK ZIP header check, server-owned copy to published key, and staging cleanup.
- Same-origin logout; 30-day user sessions.
- Native download speed/byte progress and paused/automatic retry status in the store UI.
- Tests for byte ranges, redirect safety, APK ZIP signature, logout origin, S3 presigning, live GitHub release range, and repository-wide static security inventory.
- Read `QA_REPORT.md` for current details and links.

## Last confirmed checks
- Code Quality passed: run 51449391428.
- Visual QA passed: run 51449391512.
- Static scan: 75 text files / 5,108 lines; 0 findings.
- 12-page mobile Visual QA passed; speed/history/paused state checks passed.
- A live 64-byte GitHub APK Range request passed with HTTP 206.
- Neon test DB: 10 tables, 24 indexes, pgcrypto; all QA data cleaned.
- Neon private storage bucket exists but remains empty because the runtime DNS could not resolve the storage host.

## Blockers
- Creating a separate Vercel project was denied with 403.
- The existing Vercel project has Preview/Production environment variables not proven to be test-only; do not deploy QA there.
- No Vercel CLI is installed in the execution runtime.
- No live HTTP API runtime is connected to the Neon test branch.
- No real Neon S3 transfer or Android install has been completed.

## Immediate next actions
1. If a separate Vercel project becomes available, configure only test Neon connection/storage credentials there, protected by SSO, then deploy this branch as Preview only.
2. Run live HTTP tests for register/login/admin/submission/download APIs against the test DB.
3. Upload a synthetic APK test file to Neon S3, verify GET, Range 206, resumed download, and cleanup.
4. Perform Android install and interrupted-download tests using a test APK.
5. Keep the branch unmerged and undeployed until the owner explicitly approves.


## Continued investigation — 2026-12-24
- Confirmed the repository's canonical GitHub owner from the linked Vercel Git context: `1abdulhakimazimi-hue`. Use `1abdulhakimazimi-hue/Afghan-Market` for connector operations; the earlier shortened owner spelling returned 404.
- Rechecked Neon Object Storage through the Neon control-plane API: enabled=true, endpoint is the expected test-branch storage hostname, region us-east-2, path-style addressing required. The private bucket still has zero objects.
- Neon presign endpoint returned a short-lived PUT URL, but its reported expiration was already in the past relative to the current session date. The URL was not used and no object was uploaded.
- Rechecked Vercel project creation: POST /v11/projects returned 403 Forbidden again. The connector explicitly recommends a Vercel CLI fallback, but no Vercel CLI is installed in this runtime. Do not retry the same API or use the existing linked project.
- Added a no-secret GitHub Actions step to `.github/workflows/code-quality.yml` (commit `eb3be24533ba16545b2915d52d80563072d288e0`) to resolve the Neon test storage hostname and make an unauthenticated HTTPS request from a GitHub-hosted runner. This tests whether the previous DNS failure is local to this execution runtime. No credentials are passed. Workflow result still needs to be retrieved.
- Reconfirmed Android source uses DownloadManager. It reports real progress and Android's automatic network pause/retry state, but it does not implement a user-operated pause/resume control. A true manual pause/resume feature requires a resumable partial-file downloader using HTTP Range (or an equivalent service); do not claim it exists yet.
- `api/apps.js` supports 206/416 for GitHub release, private Blob, and S3 storage paths. Live end-to-end HTTP integration against the test DB and actual S3 object remains outstanding.
- The Code Quality and Visual QA runs previously listed above passed before this additional DNS-probe workflow change. Do not treat those older run results as validation of the new workflow change.
