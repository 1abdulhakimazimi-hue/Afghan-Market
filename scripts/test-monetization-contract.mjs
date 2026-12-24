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
assert.match(adminApi,/includes\(key\)\s*\)\s*\{/i,"AdMob sources must retain an external-provider gate");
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


const cashMigration=fs.readFileSync("migrations/20261224_cash_in_person_payments.sql","utf8");
const cashApi=fs.readFileSync("api/cash-payments.js","utf8");
const cashAdminEvidence=fs.readFileSync("api/admin/cash-payment-evidence.js","utf8");
assert.match(cashMigration,/CREATE TABLE IF NOT EXISTS cash_payment_requests/i,"cash requests need a dedicated audit table");
assert.match(cashMigration,/idempotency_key varchar\(180\) NOT NULL UNIQUE/i,"cash requests need a unique idempotency key");
assert.match(cashMigration,/transaction_id uuid NOT NULL UNIQUE/i,"each cash request must map to one ledger transaction");
assert.match(cashMigration,/evidence_bytes bytea/i,"receipt evidence must be stored privately");
assert.match(cashMigration,/evidence_sha256 char\(64\) UNIQUE/i,"duplicate receipts must be rejected by content hash");
assert.match(cashMigration,/status IN \('requested','evidence_submitted','received','rejected'\)/i,"cash request statuses must be explicit");
assert.match(cashMigration,/FUNCTION attach_cash_payment_evidence/i,"receipt upload must be bound to the authenticated buyer and request");
assert.match(cashMigration,/FUNCTION confirm_cash_payment/i,"cash confirmation must be a dedicated atomic database function");
assert.match(cashMigration,/p_cash_received_confirmed IS NOT TRUE/i,"physical cash receipt must be explicitly confirmed");
assert.match(cashMigration,/c.status<>'evidence_submitted'/i,"cash confirmation requires uploaded evidence");
assert.match(cashMigration,/set_config\('app.monetization_confirm','on',true\)/i,"ledger entries must be created only inside the protected confirmation function");
assert.match(cashMigration,/wallet_ledger\(transaction_id,wallet_type/i,"cash confirmation must credit platform and user shares through the ledger");
assert.match(cashMigration,/FUNCTION reject_cash_payment/i,"manager rejection must be supported");
assert.match(cashMigration,/REVOKE ALL ON FUNCTION confirm_cash_payment/i,"cash confirmation function must not be public");
assert.match(cashMigration,/WHERE source_key IN \('ads_banner','ads_video'\)/i,"AdMob revenue sources must remain disabled");
assert.match(cashMigration,/SET enabled=true[\s\S]*app_sale_commission[\s\S]*affiliate/i,"only local cash-capable sources may be enabled");
assert.match(cashApi,/hasActiveAuthSession/i,"cash payment requests require an active user session");
assert.match(cashApi,/sameOrigin\(req\)/i,"cash payment writes require same-origin");
assert.match(cashApi,/randomUUID\(\)/i,"cash requests need server-generated unique identifiers");
assert.match(cashApi,/createHash\("sha256"\)/i,"receipt bytes must be hashed");
assert.match(cashApi,/validEvidence/i,"receipt MIME declarations must be checked against file signatures");
assert.match(cashApi,/2\*1024\*1024/i,"receipt upload size must be limited");
assert.match(cashApi,/attach_cash_payment_evidence/i,"receipt upload must use the protected database function");
assert.doesNotMatch(cashApi,/confirm_cash_payment/i,"users must not be able to confirm their own cash payment");
assert.match(cashAdminEvidence,/requireAdmin\(req\)/i,"receipt evidence must only be readable by admins");
assert.match(adminApi,/cash\.verify/i,"admin API must expose cash verification");
assert.match(adminApi,/cash_received_confirmed!==true/i,"admin must explicitly attest physical receipt");
assert.match(adminApi,/confirm_cash_payment/i,"admin confirmation must use atomic DB function");
assert.match(adminApi,/cash\.reject/i,"admin must be able to reject a cash request");
assert.match(adminHtml,/تأیید دریافت نقدی/i,"admin UI must require a deliberate cash-received confirmation");
assert.match(adminHtml,/api\/admin\/cash-payment-evidence/i,"admin UI must open protected receipt evidence");
assert.match(walletHtml,/id="cashPaymentForm"/i,"user wallet must provide a cash payment request form");
assert.match(walletHtml,/evidence\.upload/i,"user wallet must upload receipt evidence");
assert.match(walletHtml,/تا دریافت و تأیید واقعی پول توسط مدیر/i,"user UI must explain that proof alone does not credit the wallet");
assert.match(walletHtml,/id="cashRequestRows"/i,"user must be able to see cash request status");

const cashAmbiguityFix=fs.readFileSync("migrations/20261224_cash_payment_ambiguity_fix.sql","utf8");
assert.match(cashAmbiguityFix,/ms\.source_key=p_source_key/i,"cash source lookup must qualify the column that collides with RETURNS TABLE output");
assert.match(cashAmbiguityFix,/c0\.status IN \('requested','evidence_submitted','received'\)/i,"cash order duplicate lookup must qualify status");
assert.match(cashAmbiguityFix,/c\.order_reference::text[\s\S]*c\.currency::text/i,"cash request return values must match declared text result columns");
assert.match(cashAmbiguityFix,/UPDATE public\.monetization_transactions AS mt[\s\S]*mt\.status='pending'/i,"receipt upload must qualify pending transaction status");
assert.match(cashAmbiguityFix,/UPDATE public\.cash_payment_requests AS cr/i,"cash request updates must use explicit table aliases");
assert.match(cashAmbiguityFix,/REVOKE ALL ON FUNCTION public\.create_cash_payment_request/i,"fixed cash creation function must remain non-public");
assert.match(cashAmbiguityFix,/REVOKE ALL ON FUNCTION public\.attach_cash_payment_evidence/i,"fixed evidence function must remain non-public");
assert.match(cashAmbiguityFix,/REVOKE ALL ON FUNCTION public\.reject_cash_payment/i,"fixed rejection function must remain non-public");

console.log("Monetization contract checks passed: append-only ledger, separate estimates, cash receipt review, manager-only physical receipt confirmation, provider gates, and disabled payouts/transfers.");
