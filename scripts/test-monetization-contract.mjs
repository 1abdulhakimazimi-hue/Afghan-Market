import assert from "node:assert/strict";
import fs from "node:fs";

const baseMigration=fs.readFileSync("migrations/20261224_monetization_ledger.sql","utf8");
const hardening=fs.readFileSync("migrations/20261224_monetization_wallet_hardening.sql","utf8");
const adminApi=fs.readFileSync("api/admin/monetization.js","utf8");
const walletApi=fs.readFileSync("api/wallet.js","utf8");
const adminHtml=fs.readFileSync("admin.html","utf8");
const walletHtml=fs.readFileSync("wallet.html","utf8");

for(const source of ["ads_banner","ads_video","app_sale_commission","featured_listing","subscription","business_promotion","paid_service","affiliate"])
  assert(baseMigration.includes("'"+source+"'"),"missing revenue source "+source);

assert.match(baseMigration,/idempotency_key[^\n]*UNIQUE/i,"financial transactions need unique idempotency keys");
assert.match(baseMigration,/prevent_wallet_ledger_mutation/i,"wallet ledger must be append-only");
assert.match(baseMigration,/confirm_monetization_transaction/i,"server-side confirmation function is required");
assert.match(baseMigration,/REVOKE ALL ON FUNCTION confirm_monetization_transaction/i,"confirmation function must not be public");
assert.match(baseMigration,/CREATE TABLE IF NOT EXISTS payout_requests/i,"payout requests table is required");

assert.match(hardening,/CREATE TABLE IF NOT EXISTS monetization_estimates/i,"estimates need a separate table");
assert.match(hardening,/estimate_status IN \('estimated','unconfirmed'\)/i,"estimate states must remain separate");
assert.match(hardening,/CREATE TABLE IF NOT EXISTS monetization_provider_connections/i,"future provider configuration is required");
assert.match(hardening,/not_configured/i,"providers must default to not configured");
assert.match(hardening,/payouts_enabled boolean NOT NULL DEFAULT false/i,"payouts must default disabled");
assert.match(hardening,/transfers_enabled boolean NOT NULL DEFAULT false/i,"transfers must default disabled");
assert.match(hardening,/bank_account_configured boolean NOT NULL DEFAULT false/i,"bank account must default unconfigured");
assert.match(hardening,/guard_wallet_ledger_insert/i,"direct wallet ledger inserts must be blocked");
assert.match(hardening,/prevent_payout_when_disabled/i,"database must block payout changes while disabled");
assert.match(hardening,/monetization_provider_not_configured/i,"confirmation must require a configured provider");
assert.match(hardening,/set_config\('app.monetization_confirm','off',true\)/i,"ledger insert privilege flag must be reset");
assert.match(hardening,/REVOKE ALL ON FUNCTION confirm_monetization_transaction/i,"confirmation function must not be public");

assert.match(adminApi,/requireAdmin\(req\)/,"admin endpoint must require an authenticated admin");
assert.match(adminApi,/sameOrigin\(req\)/,"admin writes must enforce same-origin");
assert.match(adminApi,/confirm_monetization_transaction/i,"income must be confirmed server-side");
assert.match(adminApi,/estimate.create/i,"admin must be able to record estimates separately");
assert.match(adminApi,/provider_state!==["']configured["']/i,"revenue sources must not activate before provider setup");
assert.match(adminApi,/req.method === ["']PATCH["'].*423/s,"payout review endpoint must remain disabled");
assert.match(adminApi,/withdrawals_enabled:false/i,"admin API must report withdrawals disabled");
assert.match(adminApi,/transfers_enabled:false/i,"admin API must report transfers disabled");

assert.match(walletApi,/hasActiveAuthSession/i,"wallet API must verify the active user session");
assert.match(walletApi,/method\(req,res,\["GET"\]\)/i,"user wallet API must be read-only");
assert.doesNotMatch(walletApi,/req.method===["']POST["']/i,"wallet API must not accept payout or transfer requests");
assert.match(walletApi,/monetization_estimates/i,"user estimates must be fetched separately");
assert.match(walletApi,/withdrawable_minor:withdrawalsEnabled\?confirmed:"0"/i,"withdrawable balance must be zero while payouts are disabled");

assert.match(adminHtml,/id="moneyCentralWallet"/,"admin central wallet display must exist");
assert.match(adminHtml,/id="moneyUserWallets"/,"user wallet aggregate must exist");
assert.match(adminHtml,/id="moneyProviders"/,"provider readiness must be visible");
assert.match(adminHtml,/id="moneyEstimates"/,"estimated and unconfirmed revenue must be visible separately");
assert.match(adminHtml,/برداشت غیرفعال/,"admin UI must not expose payout approval controls");
assert.doesNotMatch(walletHtml,/payoutForm|payoutAmount|reviewPayout/i,"user wallet UI must not expose a payout form");
assert.doesNotMatch(walletHtml,/fetch\(['"]\/api\/wallet['"]\s*,\s*\{\s*method\s*:\s*['"]POST/i,"user wallet UI must not submit payout or transfer requests");
assert.match(walletHtml,/estimate_status==='estimated'/,"user UI must show estimated revenue separately");
assert.match(walletHtml,/estimate_status==='unconfirmed'/,"user UI must show unconfirmed revenue separately");
assert.match(walletHtml,/برداشت و انتقال پول فعلاً غیرفعال است/,"user UI must clearly disable withdrawals and transfers");

console.log("Monetization contract checks passed: separate estimates, immutable ledger, provider gates, authenticated read-only wallets, disabled payouts/transfers.");
