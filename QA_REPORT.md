# Afghan Market — Isolated QA Report

## Scope and safety
- Test branch: `qa/autonomous-hardening-2026-12-24`
- Base: `audit-review-fixes-2026-12-23`
- No merge, public deployment, APK build, production database change, or production-user data change was performed.
- Neon test project: `Afghan-Market-Test`; branch: `br-bitter-frog-boex0wqi`; database: `neondb`.

## Changes in this QA branch
- `api/apps.js`: added byte-range handling for private Blob and S3-backed APK downloads; S3 range requests use object metadata before requesting the requested byte interval; preserve HTTP 416 responses from GitHub Releases; count a resumed transfer once rather than once per range request.
- `lib/server/byte-range.js`: added a bounded byte-range parser and a streaming slice helper.
- `scripts/test-byte-range.mjs`: added parser and multi-chunk streaming tests.
- `.github/workflows/code-quality.yml`: enabled checks on this isolated QA branch and added the byte-range tests.
- `.github/workflows/visual-qa.yml`: enabled visual checks on this isolated QA branch.

## Verification
- Neon test schema: 10 public tables and 24 indexes were verified; migrations were applied earlier in this test project.
- Neon functional SQL probes for all main entities and the rate-limit upsert passed earlier; temporary probe data was cleaned. One harmless empty `store_settings` QA row remains from the earlier settings probe.
- Byte-range unit tests passed in GitHub Actions (including normal, open-ended, suffix, clamped, malformed, and multi-chunk stream cases).
- Code-quality workflow passed: dependency audit reported 0 runtime vulnerabilities; rate-limit and byte-range unit tests passed; JavaScript syntax, CSS/XML checks, inline-script checks passed; Android Java compilation passed without building an APK.
- Visual QA workflow passed on 12 pages at mobile size and exercised mocked UI flows; screenshots were saved as the `afghan-market-visual-qa` workflow artifact. These are browser/UI tests with mocked APIs, not live API tests.

## Remaining blockers / unverified
- Neon Object Storage bucket `afghan-market-connection-test` exists and is private, but contains no objects. A real PUT could not be completed because the execution environment could not resolve the Neon storage hostname (DNS failure). Therefore upload and download through that bucket remain unverified.
- The current application code still expects its configured Blob or S3-compatible storage credentials. No Neon S3 credential was placed into Vercel or GitHub settings; doing so without a separate isolated runtime would risk crossing the test/production boundary.
- Registration, login, admin endpoints, submission endpoints, and real APK delivery were not exercised over a live HTTP server because no isolated Vercel preview/runtime with test-only environment variables is available. The visual QA mocks do not prove live API success.
- Blob range responses are formed by streaming and slicing the private Blob stream; unlike the S3 path, the SDK interface used here does not expose a range parameter, so a range request may require reading earlier bytes before emitting the requested segment.
- Android WebView still targets the existing protected Vercel URL. Changing it safely requires a separate, accessible test deployment URL; no deployment was created.
- No APK was built, installed, or published.

## Approval boundary
This branch is for review only. Do not merge or deploy it until the remaining storage, live API, and Android URL blockers have been resolved and the owner explicitly approves.
