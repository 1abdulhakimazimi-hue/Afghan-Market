# Afghan Market — Isolated QA Report

## Scope and safety
- Test branch: `qa/autonomous-hardening-2026-12-24`
- Base: `audit-review-fixes-2026-12-23`
- No merge, public deployment, APK build, production database change, or production-user data change was performed.
- Neon test project: `Afghan-Market-Test`; branch: `br-bitter-frog-boex0wqi`; database: `neondb`.
- Test storage bucket: `afghan-market-connection-test` (private).

## Files changed in this QA branch
- `api/apps.js`: byte-range downloads for private Blob and S3 objects; strict S3 object-key validation; validate S3 206/Content-Range before returning partial data; count a resumed download once; preserve GitHub 416; use strict redirect validation.
- `api/admin/apps.js`: private S3 upload URL creation, staging-key finalization, upload metadata/size/type checks, APK ZIP signature check, server-owned copy to immutable `s3-apks/` key, staging-object cleanup; Blob completion also checks the uploaded file's ZIP signature.
- `api/auth/session.js`: same-origin check on logout.
- `api/auth/register.js`, `api/auth/login.js`: new user sessions expire after 30 days.
- `api/submissions.js`: reuses strict GitHub release URL validation.
- `admin.html`: use Neon S3 presigned upload when S3 settings exist; retain private Blob fallback when S3 is not configured.
- `app.html`, `assets/store-shell.js`, `downloads.html`, `MainActivity.java`: pass and display native download speed and byte progress in the app page and download history.
- `lib/server/byte-range.js`: bounded byte-range parsing, streamed range slicing, and Content-Range validation.
- `lib/server/release-download.js`: validates GitHub release URLs and every redirect target against an exact HTTPS GitHub host allowlist.
- `lib/server/apk-validation.js`: APK ZIP header check.
- `.env.example`: documents Neon Object Storage settings and standard Neon `AWS_*` environment variable names; replaced the personal example admin email with a placeholder.
- Added tests: `scripts/test-byte-range.mjs`, `scripts/test-release-download.mjs`, `scripts/test-apk-validation.mjs`, `scripts/test-auth-session.mjs`, `scripts/test-storage-presign.mjs`, and `scripts/security-audit.mjs`.
- Updated both GitHub Actions workflows to run on this QA branch and cancel superseded runs.

## Neon database verification
- 10 public tables, 24 indexes, and `pgcrypto` were verified.
- Both project migrations and the base schema were applied to the test database.
- Synthetic inserts/reads and the rate-limit upsert were tested successfully.
- Cleanup was rechecked: users, apps, reviews, business profiles, reports, audit logs, credit transactions, announcements, rate-limit rows, and store settings all contain zero QA test rows.
- No production database was accessed.

## Storage verification
- The Neon Object Storage bucket exists and is private.
- The bucket currently contains zero objects.
- A real PUT could not be completed: the execution environment could not resolve the Neon storage hostname (DNS failure; HTTP status 000). No upload or download success is claimed.
- Code now supports Neon S3-compatible presigned PUT, verifies the staged object, copies it to a server-owned published key, and supports ranged GET downloads. This code has unit/static checks, but no real Neon transfer has been completed.
- The bucket is in `us-east-2`; Neon documents support for S3-compatible presigned PUT/GET, Range reads, CopyObject, and default CORS for buckets created through the Neon API. See https://neon.com/docs/storage/s3-compatibility and https://neon.com/docs/storage/overview.

## Verification performed
- Code-quality runs passed on intermediate revisions: dependency audit reported 0 runtime vulnerabilities; rate-limit, byte-range, release-redirect, APK-signature, auth-session, and other added tests passed; JavaScript syntax, CSS/XML checks, inline-script checks, and Android Java compilation passed without building an APK.
- A repository-wide static security inventory previously scanned 69 files / 4,753 lines and found no flagged dynamic code execution, hardcoded-secret assignment, unsafe new-window target, unbalanced CSS, or missing local HTML resource. More files/tests have since been added; the newest run is being used for the final count.
- Visual QA previously passed on all 12 pages at mobile size with mocked APIs. One later regression test found that speed was not being persisted to download history; the app page was updated to persist it directly and a new visual run is checking the fix.
- These visual tests use mocked API responses. They do not prove live API or live storage success.

## Remaining blockers / unverified
- No isolated Vercel project could be created: the project-creation request was denied (403).
- The existing Vercel project has pre-existing Preview and Production environment variables that are not proven to point to this test database/storage. Deploying this branch there could mix test and production resources, so it was deliberately not used.
- The runtime has no Vercel CLI installed, and direct access to the Neon storage hostname fails DNS resolution.
- Registration, login, admin endpoints, submissions, and downloads have not yet been exercised against a live HTTP runtime connected to this Neon test branch.
- The real Neon S3 upload/download and resume flow remains unverified until an isolated runtime can safely receive the test-only connection and storage credentials.
- Android install testing was not performed. The WebView still targets the existing protected Vercel URL, so a separate accessible preview URL is required before an install test can be meaningful.
- No APK was built, installed, or published.

## Approval boundary
This branch is for review only. Do not merge or deploy it until live API, storage transfer, and Android install tests are complete and the owner explicitly approves.
