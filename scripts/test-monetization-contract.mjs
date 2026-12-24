import assert from "node:assert/strict";
import fs from "node:fs";

const baseMigration=fs.readFileSync("migrations/20261224_monetization_ledger.sql","utf8");
const hardening=fs.readFileSync("migrations/20261224_monetization_wallet_hardening.sql","utf8");
const adminApi=fs.readFileSync("api/admin/monetization.js","utf8");
const walletApi=fs.readFileSync("api/wallet.js","utf8");
const adminHtml=fs.readFileSync("admin.html","utf8");
const walletHtml=fs.readFileSync("wallet.html","utf8");
const payoutMigration=fs.readFileSync("migrations/20261224_turkish_card_payouts.sql","utf8");
const payoutGuard=fs.readFileSync("migrations/20261224_turkish_card_payout_guards.sql","utf8");
const payoutMethodsApi=fs.readFileSync("api/payout-methods.js","utf8");
const payoutsApi=fs.readFileSync("api/payouts.js","utf8");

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


assert.match(payoutMigration,/destination_country char\(2\) NOT NULL DEFAULT 'TR' CHECK \(destination_country='TR'\)/i,"payout provider destination must be Turkey only");
assert.match(payoutMigration,/source_country char\(2\) NOT NULL DEFAULT 'AF' CHECK \(source_country='AF'\)/i,"payout source country must remain Afghanistan");
assert.match(payoutMigration,/method_type text NOT NULL DEFAULT 'turkish_bank_card' CHECK \(method_type='turkish_bank_card'\)/i,"only Turkish bank cards may be saved");
assert.match(payoutMigration,/provider_method_ref_ciphertext bytea NOT NULL/i,"only encrypted provider references may be stored");
assert.match(payoutMigration,/card_last4 char\(4\)/i,"only card last four digits may be stored for display");
assert.doesNotMatch(payoutMigration,/^\s*(?:card_number|pan|cvv|cvc|pin|password)\s+(?:text|varchar|char|bytea)/im,"raw card number, CVV and PIN columns must not exist");
assert.match(payoutMigration,/ownership_verification_verified boolean NOT NULL DEFAULT false/i,"provider must verify card ownership");
assert.match(payoutMigration,/destination_market_verified boolean NOT NULL DEFAULT false/i,"provider must verify Turkish destination support");
assert.match(payoutMigration,/origin_market_verified boolean NOT NULL DEFAULT false/i,"provider must verify Afghanistan origin support");
assert.match(payoutMigration,/webhook_signature_verified boolean NOT NULL DEFAULT false/i,"provider webhook signature must be verified");
assert.match(payoutMigration,/status<>'paid' OR \(provider_reference IS NOT NULL AND receipt_reference IS NOT NULL AND paid_at IS NOT NULL/i,"paid status requires provider reference and receipt");
assert.match(payoutGuard,/payout_update_requires_verified_provider_event/i,"payout state updates must require provider event context");
assert.match(payoutGuard,/successful_payout_webhook_required/i,"paid status must require a verified success webhook");
assert.match(payoutGuard,/provider_quote_required/i,"payout creation must require a real fee and FX quote");
assert.match(payoutGuard,/turkish_card_not_verified_for_user/i,"payout creation must require a provider-verified card owned by the user");
assert.match(payoutMethodsApi,/hasActiveAuthSession/i,"payout methods must require an active user session");
assert.match(payoutMethodsApi,/sameOrigin\(req\)/i,"payout method changes must enforce same-origin");
assert.match(payoutMethodsApi,/card_number","pan","cvv","cvc","pin"/i,"payout method endpoint must reject raw card secrets");
assert.match(payoutMethodsApi,/provider_hosted_tokenization_only/i,"card entry must use provider-hosted tokenization");
assert.match(payoutMethodsApi,/return json\(res,423/i,"saving cards must stay disabled until provider is verified");
assert.match(payoutsApi,/hasActiveAuthSession/i,"payout requests must require an active user session");
assert.match(payoutsApi,/status_label/i,"payout history must include localized statuses");
assert.match(payoutsApi,/fee_minor,net_amount_minor,payout_currency,payout_amount_minor/i,"payout history must expose fee and net amount");
assert.match(payoutsApi,/receipt_reference/i,"payout history must expose receipt reference");
assert.match(payoutsApi,/receipt_url/i,"payout history must expose receipt URL");
assert.match(payoutsApi,/paid_at/i,"payout history must expose paid timestamp");
assert.match(payoutsApi,/return json\(res,423/i,"real payout requests must stay disabled");
assert.match(walletHtml,/کارت بانکی ترکیه/i,"wallet must show Turkish card as the sole method");
assert.match(walletHtml,/saveTurkishCard[^>]*disabled/i,"card form must remain disabled before provider setup");
assert.match(walletHtml,/شماره کامل کارت، CVV، رمز یا PIN را دریافت یا ذخیره نمی‌کند/i,"wallet must explain sensitive card data is not stored");
assert.match(walletHtml,/id="payoutRows"/i,"wallet must display payout status history");
assert.match(walletHtml,/id="payoutMethodStatus"/i,"wallet must display provider readiness");

console.log("Monetization contract checks passed: separate estimates, immutable ledger, provider gates, authenticated read-only wallets, disabled payouts/transfers.");
