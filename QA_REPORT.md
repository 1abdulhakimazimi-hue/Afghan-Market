# Afghan Market — Isolated QA Report

## Scope and safety
- Test branch: `qa/autonomous-hardening-2026-12-24`
- Base: `audit-review-fixes-2026-12-23`
- Compared with the base: 27 files changed, 0 files removed; the QA branch is ahead and not behind.
- No merge, public deployment, APK build, production database change, or production-user data change was performed.
- Neon test project: `Afghan-Market-Test`; branch: `br-bitter-frog-boex0wqi`; database: `neondb`.
- Test storage bucket: `afghan-market-connection-test` (private).

## Files changed
- `api/apps.js`: byte-range downloads for private Blob and S3 objects; strict S3 object-key validation; validate S3 206/Content-Range before returning partial data; count a resumed download once; preserve GitHub 416; use strict redirect validation.
- `api/admin/apps.js`: private S3 upload URL creation, staging-key finalization, upload metadata/size/type checks, APK ZIP signature check, server-owned copy to immutable `s3-apks/` key, staging-object cleanup; Blob completion also checks the uploaded file's ZIP signature.
- `api/auth/session.js`: same-origin check on logout.
- `api/auth/register.js`, `api/auth/login.js`: new user sessions expire after 30 days.
- `api/submissions.js`: reuses strict GitHub release URL validation.
- `admin.html`: use Neon S3 presigned upload when S3 settings exist; retain private Blob fallback when S3 is not configured.
- `app.html`, `assets/store-shell.js`, `downloads.html`, `MainActivity.java`: show download speed and transferred bytes in the app page/history; show paused state and automatic retry status.
- `lib/server/byte-range.js`: bounded byte-range parsing, streamed range slicing, and Content-Range validation.
- `lib/server/release-download.js`: validates GitHub release URLs and every redirect target against an exact HTTPS GitHub host allowlist.
- `lib/server/apk-validation.js`: APK ZIP header check.
- `.env.example`: documents Neon Object Storage settings and standard Neon `AWS_*` environment variable names; replaced the personal example admin email with a placeholder.
- Added tests: `scripts/test-byte-range.mjs`, `scripts/test-release-download.mjs`, `scripts/test-release-live.mjs`, `scripts/test-apk-validation.mjs`, `scripts/test-auth-session.mjs`, `scripts/test-storage-presign.mjs`, and `scripts/security-audit.mjs`.
- Updated both GitHub Actions workflows to run on this QA branch and cancel superseded runs.

## Neon database verification
- 10 public tables, 24 indexes, and `pgcrypto` were verified.
- Base schema and both project migrations were applied to the test database.
- Synthetic inserts/reads and the rate-limit upsert were tested successfully.
- Final cleanup was rechecked: users, apps, reviews, business profiles, reports, audit logs, credit transactions, announcements, rate-limit rows, and store settings all contain zero QA test rows.
- No production database was accessed.

## Storage verification
- Neon Object Storage bucket exists and is private.
- The bucket currently contains zero objects.
- A real PUT could not be completed: the execution environment could not resolve the Neon storage hostname (DNS failure; HTTP status 000). No upload or download success is claimed.
- Code now supports Neon S3-compatible presigned PUT, verifies the staged object, copies it to a server-owned published key, and supports ranged GET downloads. S3 presigned URL construction passed a unit test, but no real Neon transfer has been completed.
- The APK upload check validates the ZIP file header only; it is not a full APK signature verification or malware scan.

## Automated verification — passed
- Latest Code Quality run: https://github.com/1abdulhakimi-hue/Afghan-Market/actions/runs/51449391428
  - `npm audit --omit=dev`: 0 runtime vulnerabilities.
  - Rate-limit, byte-range, release-redirect, APK ZIP signature, auth-session/logout, S3 presigning, and live GitHub release range tests passed.
  - A real 64-byte HTTP Range request against a public GitHub APK release returned 206 and the expected APK ZIP header.
  - Android Java compilation succeeded; no APK was built.
  - 11 inline JavaScript blocks checked.
  - Repository static inventory scanned 75 files / 5,108 lines: 12 HTML, 4 CSS, 30 JavaScript files; 27 dynamic HTML insertion sites found; 142 local resource references checked; 0 findings.
- Latest Visual QA run: https://github.com/1abdulhakimi-hue/Afghan-Market/actions/runs/51449391512
  - 12 pages tested at mobile viewport.
  - No horizontal overflow or uncaught page errors.
  - Mocked UI flows for login/register/logout, business profile, developer submission, favorites, reports/reviews, admin app status, submission approval, user status, settings, CSV export, and mobile navigation passed.
  - Download speed, byte progress, paused state, and download-history display tests passed.
  - Screenshots artifact: https://github.com/1abdulhakimi-hue/Afghan-Market/actions/runs/51449391512/artifacts/17712247465

## Remaining blockers / unverified
- No isolated Vercel project could be created: the project-creation request was denied (403); no project was created.
- The existing Vercel project has pre-existing Preview and Production environment variables that are not proven to point to this test database/storage. Deploying this branch there could mix test and production resources, so it was deliberately not used.
- The runtime has no Vercel CLI installed, and direct access to the Neon storage hostname fails DNS resolution.
- Registration, login, admin endpoints, submissions, and downloads have not yet been exercised against a live HTTP runtime connected to this Neon test branch.
- Real Neon S3 upload/download and S3 resume remain unverified until an isolated runtime can safely receive test-only connection and storage credentials.
- Android install testing was not performed. The WebView still targets the existing protected Vercel URL, so a separate accessible preview URL is required before an install test is meaningful.
- Android DownloadManager pause/retry status is displayed, and server byte-range support is implemented; however, a real interrupted transfer has not been tested and no manual pause/resume button is implemented.
- No APK was built, installed, or published.

## Approval boundary
This branch is for review only. Do not merge or deploy it until live API, Neon storage transfer, and Android install tests are complete and the owner explicitly approves.


## Follow-up verification — 2026-12-24

### Network reachability to Neon Object Storage
- GitHub Actions Code Quality run `51451905583` succeeded. From the GitHub-hosted runner, the Neon test storage hostname resolved to `18.223.230.167`, `18.227.208.37`, and `52.15.236.91`.
- An unauthenticated HTTPS request reached the storage endpoint and returned HTTP `403`, which is expected for an unsigned request. This proves DNS and HTTPS reachability from the runner only; it does not prove authenticated storage access.
- Local container DNS still fails with `Temporary failure in name resolution`.
- Neon presigned PUT and GET URLs can be minted and their expiry timestamps are now correctly interpreted as UTC. A secure executable handoff to a network-enabled runner was not available: the attempted remote function deployment carrying the short-lived signed URLs was blocked. The URLs were not committed to the repository or exposed in logs. No object was uploaded or downloaded; the test bucket remains empty.

### Android resumable download implementation
- Replaced Android DownloadManager usage with a native HTTP downloader that writes to a private `.part` file, supports manual pause/resume, retries network interruptions, and resumes with `Range` plus strong `If-Range` ETag validation.
- If the server ignores Range, the ETag changes, or no strong ETag is available, the client restarts from byte zero rather than appending potentially mismatched content.
- The downloader checks the final byte count when supplied by the server and checks the APK ZIP local-file header before opening Android's installer. This is a basic integrity check, not full APK signature verification or malware scanning.
- FileProvider now supports both external app-download storage and the internal fallback path.
- The first compile attempt exposed a literal newline escaping error in the content-length helper. It was corrected. The latest Code Quality run below confirms the corrected Java source compiles.
- Manual pause/resume, real network interruption/reconnection, final install, and device-level behavior have not yet been exercised on an emulator or physical Android device.

### Latest full Code Quality result
- Run `51455688695` completed successfully: https://github.com/1abdulhakimi-hue/Afghan-Market/actions/runs/51455688695
- Android `compileDebugJavaWithJavac`: `BUILD SUCCESSFUL`.
- `npm audit --omit=dev`: 0 vulnerabilities.
- Rate-limit, byte-range/streaming, release URL/redirect safety, APK ZIP header, same-origin logout, and Neon S3 presigned PUT construction tests passed.
- Live GitHub APK release range test passed: HTTP 206 for 64 bytes.
- Static security inventory scanned 5,152 lines and reported zero findings. This is an automated static inventory, not a complete human line-by-line audit.
- Eleven inline JavaScript blocks were syntax-checked.

### Still blocked / not claimed as complete
- Real Neon Object Storage PUT, GET, byte-range GET, and checksum comparison.
- Live HTTP integration of the production API handler modules against the Neon test database (registration, login/logout, admin, submissions, reviews, reports, and download).
- A separately deployed HTTP runtime: Vercel project creation still returns 403; the existing Vercel project's environment variables are not proven test-only and remain unused.
- Android emulator/device test of pause/resume, interrupted connection, resumed bytes, and installation.
- Full manual line-by-line review of every repository file.

No production site, `main`, PR #20, production database, or real user data was changed. No public deployment or APK build/publish was performed.


### Real Neon Object Storage transfer — verified 2026-12-24
- Created a temporary Node.js 24 Neon Function on the isolated test branch. It used Neon-injected, branch-scoped S3 credentials; no credentials or signed URLs were placed in the repository or GitHub logs.
- GitHub Actions run `51456349206` succeeded: https://github.com/1abdulhakimazimi-hue/Afghan-Market/actions/runs/51456349206
- Actual transfer results: PUT 200, HEAD 200, full GET 200, Range GET 206 (`Content-Range: bytes 0-7/82`), DELETE 204.
- Source and downloaded content were both 82 bytes and had identical SHA-256: `0ad2e0b6ebab4d5cb15f007616c90a3477f25c7ec770b4908fb48d1c352467cd`. The first 8 bytes also matched.
- The test object was deleted (DELETE 204). The temporary Neon Function was deleted. A subsequent control-plane check confirmed the test bucket has zero objects and the branch has zero functions.
- This completes a real Neon storage PUT/GET/Range/hash/cleanup test. It does not yet test the Afghan Market API's own upload/finalize route end-to-end.
