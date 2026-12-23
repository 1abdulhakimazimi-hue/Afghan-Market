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
- UTC/local-time interpretation correction: a later 3600-second Neon presign returned expiry `2026-12-23T23:36:14Z` while the session was at `2026-12-23T22:36:15Z`, so the URL was valid at issuance. The short-lived URLs were kept out of source control and logs; no transfer was performed.
- Rechecked Vercel project creation: POST /v11/projects returned 403 Forbidden again. The connector explicitly recommends a Vercel CLI fallback, but no Vercel CLI is installed in this runtime. Do not retry the same API or use the existing linked project.
- Added a no-secret GitHub Actions step to `.github/workflows/code-quality.yml` (commit `eb3be24533ba16545b2915d52d80563072d288e0`) to resolve the Neon test storage hostname and make an unauthenticated HTTPS request from a GitHub-hosted runner. This tests whether the previous DNS failure is local to this execution runtime. No credentials are passed. Workflow result still needs to be retrieved.
- Reconfirmed Android source uses DownloadManager. It reports real progress and Android's automatic network pause/retry state, but it does not implement a user-operated pause/resume control. A true manual pause/resume feature requires a resumable partial-file downloader using HTTP Range (or an equivalent service); do not claim it exists yet.
- `api/apps.js` supports 206/416 for GitHub release, private Blob, and S3 storage paths. Live end-to-end HTTP integration against the test DB and actual S3 object remains outstanding.
- The Code Quality and Visual QA runs previously listed above passed before this additional DNS-probe workflow change. Do not treat those older run results as validation of the new workflow change.


## Follow-up work — 2026-12-24 (latest)

### Confirmed GitHub-hosted network probe
- Code Quality run `51451905583` succeeded: https://github.com/1abdulhakimi-hue/Afghan-Market/actions/runs/51451905583
- Runner resolved the Neon test storage hostname to `18.223.230.167`, `18.227.208.37`, `52.15.236.91` and reached HTTPS. Unsigned root request returned 403 as expected. This proves runner DNS/TLS reachability, not authenticated S3 transfer.
- Local container still cannot resolve the host. A remote Neon Function deployment carrying signed URLs was blocked by the tool safety layer; no signed URL was put into a public commit or log. Bucket remains empty.

### Android download changes
- `MainActivity.java` now uses a resumable HTTP downloader instead of Android DownloadManager.
- Manual pause/resume controls are present in a native bottom panel. Partial bytes are saved in app-private storage and reused after activity/process recreation.
- Network failures retry with bounded backoff; if retries exhaust, the partial file remains available for manual resume.
- Resume uses `Range` and a strong ETag with `If-Range`. If there is no strong ETag, the server ignores Range, or the entity tag changes, the client restarts from byte zero to avoid corrupt concatenation.
- Server `api/apps.js` now forwards `If-Range` for GitHub release downloads and validates it against Blob/S3 ETags before returning 206; stale validators return a full 200 response.
- Final file checks compare the expected total length when available and validate the ZIP/APK local-file header. This is not a full APK signature or malware check.
- `FileProvider` supports external and internal fallback download paths.
- First Code Quality attempt caught a literal `\\n` inserted in the Java content-length helper. Fixed in commit `f03fe787f6a5727446362b654b751f6fb86bb7e6`.
- Latest Code Quality run `51455688695` succeeded: https://github.com/1abdulhakimi-hue/Afghan-Market/actions/runs/51455688695. It confirms Android Java compilation (`BUILD SUCCESSFUL`), JS syntax checks, npm audit 0 runtime vulnerabilities, existing unit tests, live GitHub Range 206 (64 bytes), and static scan 5,152 lines / 0 findings.

### Remaining work and hard limits
1. Real Neon Object Storage PUT/GET/Range and content-hash comparison remain uncompleted; bucket remains empty.
2. Live HTTP integration of the actual API handler modules against Neon test DB remains uncompleted. SQL-level schema/CRUD tests from the earlier QA report are not equivalent to HTTP endpoint tests.
3. Vercel separate-project creation remains blocked by 403. Do not deploy the QA branch to the existing Vercel project because its env vars may target production.
4. No separate HTTP host is currently configured. Neon Functions was considered, but a safe secret handoff for signed URLs was blocked; do not put credentials in source or logs.
5. Manual pause/resume and network reconnect have compiled but have not been tested on an emulator or physical Android device. Do not claim device-level behavior verified.
6. The 5,152-line security inventory is automated static scanning, not a human line-by-line audit of every file.
7. Do not build/publish APK, deploy public site, merge PR #20, or modify `main` / production resources.


## Neon Object Storage: real transfer completed
- A temporary Node.js 24 Neon Function was deployed to test branch `br-bitter-frog-boex0wqi`. Neon automatically injected that branch's S3 credentials; no credentials or signed URLs were committed or logged.
- GitHub Actions run `51456349206` passed: https://github.com/1abdulhakimi-hue/Afghan-Market/actions/runs/51456349206
- Real S3-compatible operations: PUT 200; HEAD 200; GET 200; Range GET 206 with `Content-Range: bytes 0-7/82`; DELETE 204.
- 82-byte source and download matched exactly. SHA-256 on both sides: `0ad2e0b6ebab4d5cb15f007616c90a3477f25c7ec770b4908fb48d1c352467cd`. First eight bytes matched too.
- Temporary test object was deleted. Temporary function `storageqa24x8m2k` was deleted. Final Neon checks: no objects in `afghan-market-connection-test`; no functions on the test branch.
- This verifies Neon storage transfer itself. It does not yet verify Afghan Market's API upload/finalize route.

## Current remaining blockers
1. Actual API HTTP integration remains outstanding: registration, login/logout, admin user management, submissions, reviews, reports, and download through the API handler modules.
2. Vercel project creation remains 403. Neon Functions is now proven as a free isolated HTTP runtime on the test branch; the next step is to package/adapt the actual API handlers for that runtime and invoke them over HTTP. Do not use the existing Vercel project.
3. Android manual pause/resume and network-reconnect code compiles, but has not been exercised on an emulator or physical device. No APK was built.
4. Full manual line-by-line audit of every file remains incomplete; the automated static scan covers 5,152 lines and reported zero findings.
