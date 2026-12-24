import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const base = 'http://127.0.0.1:4173';
const out = 'qa-screenshots';
fs.mkdirSync(out, { recursive: true });

const apps = [
  { id: 101, name: '=1+1', category: 'شبکه اجتماعی', version: '2.26.1', rating: 4.7, downloads: 87500, developer_name: 'Meta', description: 'پیام‌رسانی و تماس با دوستان و خانواده.', status: 'published', download_available: true, download_url: '/mock/whatsapp.apk', icon_url: 'https://qa.local/whatsapp.svg', screenshots: ['javascript:alert(1)', 'https://qa.local/screen.png'] },
  { id: 102, name: 'تلگرام', category: 'شبکه اجتماعی', version: '12.1', rating: 4.8, downloads: 62500, developer_name: 'Telegram', description: 'پیام‌رسان سریع و امن.', status: 'published', download_available: true, download_url: '/mock/telegram.apk', icon_url: 'https://qa.local/telegram.svg' },
  { id: 103, name: 'یوتیوب', category: 'فیلم و سریال', version: '21.0', rating: 4.8, downloads: 43000, developer_name: 'Google', description: 'تماشای ویدیو و برنامه‌های آموزشی.', status: 'published', download_available: true, download_url: '/mock/youtube.apk', icon_url: 'https://qa.local/youtube.svg' },
  { id: 104, name: 'پابجی موبایل', category: 'بازی', version: '4.2', rating: 4.8, downloads: 38000, developer_name: 'KRAFTON', description: 'بازی چندنفره و رقابتی.', status: 'published', download_available: true, download_url: '/mock/pubg.apk', icon_url: 'https://qa.local/pubg.svg' },
  { id: 105, name: 'اینستاگرام', category: 'شبکه اجتماعی', version: '410.0', rating: 4.7, downloads: 32000, developer_name: 'Instagram', description: 'اشتراک‌گذاری عکس و ویدیو.', status: 'published', download_available: true, download_url: '/mock/instagram.apk', icon_url: 'https://qa.local/instagram.svg' }
];

const browser = await chromium.launch({ headless: true });
const failures = [];
const routes = [
  ['home', '/'],
  ['apps', '/apps.html'],
  ['categories', '/categories.html'],
  ['app-details', '/app.html?id=101'],
  ['downloads', '/downloads.html'],
  ['favorites', '/favorites.html'],
  ['notifications', '/notifications.html'],
  ['settings', '/settings.html'],
  ['developer-dashboard', '/dashboard.html'],
  ['about', '/about.html'],
  ['contact', '/contact.html'],
  ['admin', '/admin.html'],
  ['wallet', '/wallet.html']
];

async function installMocks(page, options = {}) {
  let authenticated = options.authenticated ?? true;
  const requests = options.requests || [];
  await page.route('https://qa.local/**', async route => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    const icons = {
      'whatsapp.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#22c568"/><circle cx="50" cy="47" r="31" fill="none" stroke="#fff" stroke-width="7"/><path d="M29 70 24 83l15-5M40 35q4 16 19 23l7-7 9 5q-1 13-15 12Q38 62 34 43q-2-9 6-13z" fill="#fff"/></svg>',
      'telegram.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#229ed9"/><path d="m18 48 61-25-12 57-20-17-12 11 2-18z" fill="#fff"/><path d="m37 56 31-23-23 29" fill="#b9e8ff"/></svg>',
      'youtube.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#f12626"/><path d="M37 25h26q17 0 17 17v16q0 17-17 17H37Q20 75 20 58V42q0-17 17-17z" fill="#fff"/><path d="m44 37 23 13-23 14z" fill="#f12626"/></svg>',
      'pubg.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#25364b"/><path d="M18 22h64v56H18z" fill="#d9a64a"/><text x="50" y="58" font-size="21" font-family="Arial" font-weight="900" text-anchor="middle" fill="#17283c">PUBG</text></svg>',
      'instagram.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#feda75"/><stop offset=".45" stop-color="#d62976"/><stop offset="1" stop-color="#4f5bd5"/></linearGradient></defs><rect width="100" height="100" rx="22" fill="url(#g)"/><rect x="24" y="24" width="52" height="52" rx="16" fill="none" stroke="#fff" stroke-width="7"/><circle cx="50" cy="50" r="13" fill="none" stroke="#fff" stroke-width="7"/><circle cx="68" cy="33" r="4" fill="#fff"/></svg>'
    };
    await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: icons[name] || icons['whatsapp.svg'] });
  });
  let qaSubmissionStatus = 'pending';
  const qaMoneySources = ['ads_banner','ads_video','app_sale_commission','featured_listing','subscription','business_promotion','paid_service','affiliate'].map(source_key=>({source_key,enabled:false,platform_bps:10000,user_bps:0}));
  const qaMoneyPlans = [];
  const qaMoneyTransactions = [];
  const qaMoneyPayouts = [];
  const qaMoneyCampaigns = [];
  const qaMoneyEstimates = [];
  const qaCashRequests = [];
  const qaCashLedgerEntries = [];
  const qaMoneyProviders = [{provider_key:'afghanistan_gateway',provider_state:'not_configured',enabled:false},{provider_key:'admob',provider_state:'not_configured',enabled:false}];
  let qaSubmissionSha = null;
  await page.route('**/api/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    let data = {};
    let responseStatus = 200;
    let body = {};
    try { body = req.postDataJSON() || {}; } catch {}
    const requestRecord = { method: req.method(), path: p, body };
    requests.push(requestRecord);
    if (p === '/api/admin/session') data = { authenticated: true };
    else if (p === '/api/admin/overview') data = { stats: { total_downloads: 87500, published_apps: 42, total_users: 52300, pending_apps: 3, total_reports: 8 } };
    else if (p === '/api/admin/apps') data = req.method() === 'GET' ? { apps } : { ok: true, app: { id: 'qa-app', name: body.name || 'برنامه آزمایشی', status: 'published' } };
    else if (p === '/api/admin/monetization') {
      if (req.method() === 'GET') data = { sources: qaMoneySources, plans: qaMoneyPlans, totals: [], daily: [], weekly: [], monthly: [], sourceTotals: [], transactions: qaMoneyTransactions, payouts: qaMoneyPayouts, campaigns: qaMoneyCampaigns, estimates: qaMoneyEstimates, providers: qaMoneyProviders, cashRequests: qaCashRequests, platformWallets: [], userWallets: [], controls: { payouts_enabled:false, transfers_enabled:false, withdrawable_enabled:false, bank_account_configured:false }, withdrawals_enabled: false, transfers_enabled: false, real_payments_enabled: false };
      else if (req.method() === 'POST' && body.action === 'source.update') {
        const item = qaMoneySources.find(x => x.source_key === body.source_key);
        if (!item || Number(body.platform_bps) + Number(body.user_bps) !== 10000) { responseStatus = 400; data = { error: 'invalid split' }; }
        else { Object.assign(item, { enabled: body.enabled === true, platform_bps: Number(body.platform_bps), user_bps: Number(body.user_bps) }); data = { ok: true, source: item }; }
      } else if (req.method() === 'POST' && body.action === 'transaction.create') {
        if (!qaMoneySources.find(x => x.source_key === body.source_key)?.enabled) { responseStatus = 409; data = { error: 'source disabled' }; }
        else { responseStatus = 201; const item = { id: '22222222-2222-4222-8222-222222222222', source_key: body.source_key, status: 'pending', gross_minor: body.gross_minor, platform_minor: body.gross_minor, user_minor: 0, currency: body.currency, created_at: new Date().toISOString() }; qaMoneyTransactions.push(item); data = { ok: true, transaction: item, message: 'در انتظار بررسی آزمایشی' }; }
      } else if (req.method() === 'POST' && body.action === 'transaction.verify') {
        const item = qaMoneyTransactions.find(x => x.id === body.id);
        if (!item || item.status !== 'pending') { responseStatus = 409; data = { error: 'transaction not pending' }; }
        else { item.status = 'confirmed'; data = { ok: true, transaction: { transaction_id: item.id, transaction_status: item.status, platform_minor: item.platform_minor, user_minor: item.user_minor } }; }
      } else if (req.method() === 'POST' && body.action === 'transaction.reject') {
        const item = qaMoneyTransactions.find(x => x.id === body.id);
        if (!item || item.status !== 'pending') { responseStatus = 409; data = { error: 'transaction not pending' }; }
        else { item.status = 'rejected'; data = { ok: true, transaction: item }; }
      } else if (req.method() === 'POST' && body.action === 'plan.save') {
        const item = { id: '44444444-4444-4444-8444-444444444444', slug: body.slug, kind: body.kind, name: body.name, price_minor: body.price_minor, currency: body.currency, duration_days: body.duration_days, active: body.active };
        qaMoneyPlans.push(item); data = { ok: true, plan: item };
      } else if (req.method() === 'POST' && body.action === 'campaign.create') {
        responseStatus = 201; const item = { id: '33333333-3333-4333-8333-333333333333', title: body.title, format: body.format, budget_minor: body.budget_minor, currency: body.currency, status: 'pending_payment' };
        qaMoneyCampaigns.push(item); data = { ok: true, campaign: item, message: 'کمپین آزمایشی ثبت شد.' };
      } else if (req.method() === 'POST' && body.action === 'cash.verify') {
        const item = qaCashRequests.find(x => x.id === body.id);
        if (!item || body.cash_received_confirmed !== true || !['evidence_submitted','received'].includes(item.status)) { responseStatus = 409; data = { error: 'cash evidence or physical receipt confirmation missing' }; }
        else { item.status = 'received'; item.manager_confirmed_by = 'qa-manager@example.test'; if (!qaCashLedgerEntries.some(x => x.request_id === item.id)) qaCashLedgerEntries.push({ request_id: item.id, wallet_type: 'platform' }, { request_id: item.id, wallet_type: 'user' }); data = { ok: true, request: item, ledger_entry_count: qaCashLedgerEntries.filter(x => x.request_id === item.id).length }; }
      } else if (req.method() === 'POST' && body.action === 'cash.reject') {
        const item = qaCashRequests.find(x => x.id === body.id);
        if (!item || !['requested','evidence_submitted'].includes(item.status) || !String(body.reason || '').trim()) { responseStatus = 409; data = { error: 'cash request cannot be rejected' }; }
        else { item.status = 'rejected'; item.rejection_reason = body.reason; data = { ok: true, request: item }; }
      } else { responseStatus = 400; data = { error: 'unsupported monetization mock action' }; }
    }
    else if (p === '/api/cash-payments') {
      if (req.method() === 'GET') data = { requests: qaCashRequests };
      else if (req.method() === 'POST' && body.action === 'create') {
        const item = { id: 'aaaaaaa' + String(qaCashRequests.length + 1) + '-aaaa-4aaa-8aaa-aaaaaaaaaaa' + String(qaCashRequests.length + 1), source_key: body.source_key, order_reference: body.order_reference, order_description: body.order_description, amount_minor: body.amount_minor, currency: body.currency, status: 'requested', created_at: new Date().toISOString(), display_name: 'کاربر آزمایشی', email: 'qa-buyer@example.test' };
        qaCashRequests.push(item); responseStatus = 201; data = { ok: true, request: item };
      } else if (req.method() === 'POST' && body.action === 'evidence.upload') {
        const item = qaCashRequests.find(x => x.id === body.id);
        if (!item || item.status !== 'requested' || !body.file_base64 || !['image/jpeg','image/png','image/webp','application/pdf'].includes(body.mime_type)) { responseStatus = 400; data = { error: 'invalid QA evidence upload' }; }
        else { item.status = 'evidence_submitted'; item.evidence_sha256 = 'a'.repeat(64); item.evidence_mime = body.mime_type; data = { ok: true, request: item }; }
      } else { responseStatus = 400; data = { error: 'unsupported cash payment action' }; }
    }
    else if (p === '/api/referrals') {
      if (req.method() === 'GET') data = { referral_code: 'qa-referral-2026', referrals: 3, converted: 1, reward_rule: 'test only' };
      else data = { ok: true, referral: { id: '66666666-6666-4666-8666-666666666666', status: 'pending' }, message: 'کد معرفی آزمایشی ثبت شد.' };
    }
    else if (p === '/api/wallet') {
      if (req.method() === 'GET') data = { wallet: { currency:'AFN', confirmed_minor:'0', ledger_entries:0, has_confirmed_activity:false, withdrawable_minor:'0', withdrawals_enabled:false, transfers_enabled:false }, estimates:[], entries:[], message:'برداشت و انتقال غیرفعال است.' };
      else { responseStatus = 405; data = { error:'wallet is read-only; money movement disabled' }; }
    }
    else if (p === '/api/payout-methods') {
      if (req.method() === 'GET') data = { methods:[], method_options:[{method_type:'turkish_bank_card',country_code:'TR',label:'کارت بانکی ترکیه',enabled:false,provider_ready:false,reason:'ارائه‌دهندهٔ پرداخت با مبدأ افغانستان و مقصد ترکیه هنوز تأیید نشده است.'}], card_entry_mode:'provider_hosted_tokenization_only',raw_card_storage:false };
      else { responseStatus = 423; data = { error:'Turkish card provider is not configured' }; }
    }
    else if (p === '/api/payouts') {
      if (req.method() === 'GET') data = { requests:[],method_type:'turkish_bank_card',real_payouts_enabled:false };
      else { responseStatus = 423; data = { error:'Turkish card payouts are disabled' }; }
    }
    else if (p === '/api/admin/submissions') {
      if (req.method() === 'GET') data = { submissions: [{ id: '11111111-1111-4111-8111-111111111111', name: 'برنامه آزمایشی', owner_name: 'کاربر آزمایشی', category: 'ابزار', version: '1.0', file_size: 1024, screenshots: ['javascript:alert(1)', 'https://qa.local/screen.png'], status: qaSubmissionStatus }] };
      else if (req.method() === 'PATCH' && body.decision === 'published' && /^[0-9a-f]{64}$/i.test(String(body.apk_sha256 || ''))) {
        qaSubmissionStatus = 'published'; qaSubmissionSha = String(body.apk_sha256).toLowerCase();
        data = { ok: true, app: { id: body.id, name: 'برنامه آزمایشی', status: qaSubmissionStatus, apk_sha256: qaSubmissionSha } };
      } else if (req.method() === 'PATCH' && body.decision === 'rejected' && String(body.reason || '').trim()) {
        qaSubmissionStatus = 'rejected'; data = { ok: true, app: { id: body.id, status: qaSubmissionStatus } };
      } else { responseStatus = 400; data = { ok: false, error: 'invalid test approval payload' }; }
    }
    else if (p === '/api/admin/users') data = req.method() === 'GET' ? { users: [{ id: 'qa-user', display_name: 'کاربر آزمایشی', email: 'qa@example.test', created_at: new Date().toISOString(), app_count: 1, status: 'active' }] } : { ok: true };
    else if (p === '/api/admin/reports') data = req.method() === 'GET' ? { reports: [{ id: 'qa-report', reporter_email: 'qa@example.test', app_name: 'برنامه آزمایشی', reason: 'گزارش آزمایشی برای بررسی دکمه‌های پنل.', created_at: new Date().toISOString(), status: 'open' }] } : { ok: true };
    else if (p === '/api/admin/settings') data = req.method() === 'GET' ? { settings: {} } : { ok: true, settings: body };
    else if (p === '/api/apps') {
      if (req.method() === 'POST') data = { ok: true, message: body.type === 'report' ? 'گزارش آزمایشی ثبت شد.' : 'نظر آزمایشی ثبت شد.', review: { rating: body.rating || 5 } };
      else if (url.searchParams.has('announcements')) data = { announcements: [{ id: 1, title: 'به افغان مارکت خوش آمدید', body: 'نسخه تازه فروشگاه آماده بررسی است.', created_at: new Date().toISOString() }] };
      else if (url.searchParams.has('reviews')) data = { reviews: [] };
      else if (url.searchParams.has('app_id')) data = { app: apps[0] };
      else data = { apps };
    } else if (p === '/api/auth/session') {
      if (req.method() === 'DELETE') { authenticated = false; data = { ok: true }; }
      else data = authenticated ? { authenticated: true, user: { name: 'کاربر نمونه', email: 'user@example.com' } } : { authenticated: false };
    } else if (p === '/api/auth/login' || p === '/api/auth/register') {
      authenticated = true;
      data = { ok: true, user: { name: body.name || 'کاربر نمونه', email: body.email || 'qa@example.test' }, message: 'ورود و ثبت‌نام آزمایشی موفق بود.' };
    } else if (p === '/api/submissions') {
      if (url.searchParams.has('business_profile')) data = req.method() === 'POST' ? { ok: true, message: 'حساب تجاری آزمایشی ذخیره شد.', business: { business_name: body.business_name || 'تیم آزمایشی', developer_name: body.developer_name || 'سازنده آزمایشی', contact_email: body.contact_email || 'qa@example.test', status: 'active' } } : { business: { business_name: 'تیم آزمایشی', developer_name: 'سازنده آزمایشی', contact_email: 'qa@example.test', status: 'active' } };
      else data = req.method() === 'POST' ? { ok: true, message: 'درخواست آزمایشی ثبت شد.', submission: { id: 'qa-submission', status: 'pending' } } : { profile: { business_name: 'سازنده نمونه' }, apps: [] };
    }
    await route.fulfill({ status: responseStatus, contentType: 'application/json; charset=utf-8', body: JSON.stringify(data) });
    requestRecord.status = responseStatus;
    requestRecord.response = data;
  });
}

for (const [name, url] of routes) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const errors = [];
  const requests = [];
  page.on('pageerror', error => errors.push(error.stack || error.message));
  if (name === 'admin') page.on('dialog', dialog => dialog.type === 'prompt' ? dialog.accept('a'.repeat(64)) : dialog.accept());
  await installMocks(page, { requests });
  await page.goto(base + url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(700);
  const metrics = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    title: document.title,
    settingsNav: document.querySelector('.top .nav') ? { width: document.querySelector('.top .nav').getBoundingClientRect().width, scrollWidth: document.querySelector('.top .nav').scrollWidth, display: getComputedStyle(document.querySelector('.top .nav')).display } : null,
    freedom: document.querySelector('.freedom') ? { display: getComputedStyle(document.querySelector('.freedom')).display, height: document.querySelector('.freedom').getBoundingClientRect().height } : null,
    categories: document.querySelector('#categories') ? { display: getComputedStyle(document.querySelector('#categories')).display, height: document.querySelector('#categories').getBoundingClientRect().height } : null
  }));
  await page.screenshot({ path: path.join(out, name + '-mobile.png'), fullPage: true });
  if (metrics.scrollWidth > metrics.width + 1) failures.push(name + ': horizontal overflow ' + metrics.scrollWidth + ' > ' + metrics.width);
  if (errors.length) failures.push(name + ': ' + errors.join(' | '));
  console.log(JSON.stringify({ page: name, ...metrics, errors }));

  if (name === 'admin') {
    const adminRequests = requests;
    const metricStyles = await page.locator('.premium-stats .metric').evaluateAll(els => els.map(el => ({ cls: el.className, background: getComputedStyle(el).backgroundImage, color: getComputedStyle(el).color, text: el.innerText })));
    console.log('ADMIN_METRIC_STYLES ' + JSON.stringify(metricStyles));
    await page.evaluate(() => document.getElementById('menu')?.click());
    await page.waitForTimeout(200);
    const sideState = await page.evaluate(() => { const side = document.getElementById('side'); return { className: side?.className, right: side ? getComputedStyle(side).right : null, transform: side ? getComputedStyle(side).transform : null, rect: side ? side.getBoundingClientRect().toJSON() : null }; });
    console.log('ADMIN_SIDE_STATE ' + JSON.stringify(sideState));
    await page.screenshot({ path: path.join(out, 'admin-menu-mobile.png'), fullPage: true });
    for (const section of ['overview','apps','submissions','users','reports','analytics','settings','monetization']) {
      const clicked = await page.evaluate(section => {
        const button = document.querySelector('#nav button[data-page="' + section + '"]');
        if (!button) return false;
        button.click();
        return true;
      }, section);
      if (clicked) {
        await page.waitForTimeout(200);
        const visible = await page.locator('#page-' + section).evaluate(el => !el.classList.contains('hidden'));
        if (!visible) failures.push('admin section did not open: ' + section);
        if (section === 'apps') {
          await page.locator('[data-toggle-app="101"]').click();
          await page.waitForTimeout(120);
          if (!adminRequests.some(x => x.method === 'PATCH' && x.path === '/api/admin/apps')) failures.push('admin app status action did not submit');
          await page.locator('[data-rehash-app="101"]').click();
          await page.waitForTimeout(120);
          if (!adminRequests.some(x => x.method === 'POST' && x.path === '/api/admin/apps' && x.body.type === 'apps.rehash')) failures.push('admin APK SHA-256 recheck action did not submit');
        }
        if (section === 'submissions') {
          const screenshotLinks = await page.locator('#subBody a').evaluateAll(els => els.map(el => el.href));
          if (screenshotLinks.length !== 1 || !screenshotLinks[0].startsWith('https://qa.local/')) failures.push('admin submissions rendered an unsafe screenshot URL');
          await page.evaluate(() => { window.prompt = () => 'a'.repeat(64); window.confirm = () => true; });
          await page.locator('#subBody button').first().click();
          await page.waitForTimeout(150);
          const approval = adminRequests.find(x => x.method === 'PATCH' && x.path === '/api/admin/submissions');
          if (!approval) failures.push('admin submission approval action did not submit');
          else {
            if (approval.status !== 200) failures.push('admin approval PATCH returned ' + approval.status);
            if (approval.body.id !== '11111111-1111-4111-8111-111111111111') failures.push('admin approval PATCH used an invalid submission id');
            if (approval.body.decision !== 'published' || !/^[0-9a-f]{64}$/i.test(String(approval.body.apk_sha256 || ''))) failures.push('admin approval PATCH omitted the decision or SHA-256');
            if (approval.response?.app?.status !== 'published' || approval.response?.app?.apk_sha256 !== 'a'.repeat(64)) failures.push('admin approval response did not confirm the published state and SHA-256');
            const state = await page.evaluate(async () => (await (await fetch('/api/admin/submissions')).json()).submissions?.[0]?.status);
            if (state !== 'published') failures.push('admin approval did not change the server-side test submission state');
          }
        }
        if (section === 'users') {
          await page.locator('[data-user="qa-user"]').click();
          await page.waitForTimeout(120);
          if (!adminRequests.some(x => x.method === 'PATCH' && x.path === '/api/admin/users')) failures.push('admin user status action did not submit');
        }
        if (section === 'reports') {
          const reviewButton = page.locator('[data-report="qa-report"][data-status="reviewed"]');
          if (await reviewButton.count()) await reviewButton.click();
          else failures.push('admin report review action was not rendered');
        }
        if (section === 'settings') {
          await page.locator('#settingStoreName').fill('افغان مارکت آزمایشی');
          await page.locator('#saveSettings').click();
          await page.waitForTimeout(150);
          const status = await page.locator('#settingsStatus').innerText();
          if (!status.includes('با موفقیت ذخیره شد')) failures.push('admin settings save action did not complete');
        }
        if (section === 'monetization') {
          await page.locator('#mp-ads_banner').fill('100');
          await page.locator('#mu-ads_banner').fill('0');
          await page.locator('#moneySources button').first().click();
          await page.waitForTimeout(100);
          if (!adminRequests.some(x => x.method === 'POST' && x.path === '/api/admin/monetization' && x.body.action === 'source.update')) failures.push('monetization source settings did not submit');
          await page.locator('#planSlug').fill('qa-plan');
          await page.locator('#planName').fill('اشتراک آزمایشی');
          await page.locator('#planPrice').fill('25');
          await page.locator('#moneyPlanForm').evaluate(form => form.requestSubmit());
          await page.waitForTimeout(100);
          if (!adminRequests.some(x => x.method === 'POST' && x.path === '/api/admin/monetization' && x.body.action === 'plan.save')) failures.push('monetization plan save did not submit');
          await page.locator('#moneyAmount').fill('12.5');
          await page.locator('#moneyExternal').fill('QA-ORDER-2026');
          await page.locator('#moneyEvidence').fill('QA evidence reference only');
          await page.locator('#moneyDescription').fill('تراکنش آزمایشی، درآمد واقعی نیست.');
          await page.locator('#moneyTransactionForm').evaluate(form => form.requestSubmit());
          await page.waitForTimeout(150);
          const created = adminRequests.find(x => x.method === 'POST' && x.path === '/api/admin/monetization' && x.body.action === 'transaction.create');
          if (!created || created.body.gross_minor !== 1250 || created.status !== 201) failures.push('monetization revenue transaction did not create with expected amount');
          const verifyButton = page.locator('#moneyTransactions button').first();
          if (await verifyButton.count()) await verifyButton.click();
          await page.waitForTimeout(150);
          const verified = adminRequests.find(x => x.method === 'POST' && x.path === '/api/admin/monetization' && x.body.action === 'transaction.verify');
          if (!verified || verified.status !== 200 || verified.response?.transaction?.transaction_status !== 'confirmed') failures.push('monetization admin verification did not confirm the transaction');
          await page.locator('#campaignTitle').fill('کمپین آزمایشی');
          await page.locator('#campaignFormat').selectOption('business');
          await page.locator('#campaignBudget').fill('30');
          await page.locator('#campaignUrl').fill('https://qa.example.test/landing');
          await page.locator('#moneyCampaignForm').evaluate(form => form.requestSubmit());
          await page.waitForTimeout(120);
          if (!adminRequests.some(x => x.method === 'POST' && x.path === '/api/admin/monetization' && x.body.action === 'campaign.create')) failures.push('monetization campaign creation did not submit');
        }

        await page.screenshot({ path: path.join(out, 'admin-' + section + '-mobile.png'), fullPage: true });
      } else {
        failures.push('admin navigation button missing: ' + section);
      }
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(base + '/admin.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, 'admin-dashboard-desktop.png'), fullPage: true });
  }
  if (name === 'wallet') {
    if (await page.locator('#payoutForm').count()) failures.push('wallet page must not expose a payout form');
    if (!(await page.locator('.notice').first().innerText()).includes('برداشت و انتقال پول فعلاً غیرفعال است')) failures.push('wallet page must clearly show that payouts and transfers are disabled');
    if ((await page.locator('#confirmed').innerText()).trim() !== '۰ ؋') failures.push('empty wallet must not display a fabricated confirmed balance');
    if (!(await page.locator('#payoutMethodStatus').innerText()).includes('ارائه‌دهندهٔ پرداخت')) failures.push('Turkish card method must show that no payout provider is verified');
    if (!(await page.locator('#saveTurkishCard').isDisabled())) failures.push('Turkish card saving must remain disabled before provider setup');
    if (await page.locator('input[name="card_number"],input[name="cvv"],input[name="pin"]').count()) failures.push('wallet must not collect raw card number, CVV or PIN');
    if (!(await page.locator('#payoutEmpty').isVisible())) failures.push('empty payout history must be visible');
    if ((await page.locator('#referralCode').innerText()) !== 'qa-referral-2026') failures.push('wallet referral code did not load');
    await page.locator('#referralInput').fill('qa-referral-2026');
    await page.locator('#applyReferral').evaluate(form => form.requestSubmit());
    await page.waitForTimeout(100);
    if (!requests.some(x => x.method === 'POST' && x.path === '/api/referrals')) failures.push('wallet referral application did not submit');
    if (requests.some(x => x.method === 'POST' && (x.path === '/api/wallet' || x.path === '/api/payouts' || x.path === '/api/payout-methods'))) failures.push('wallet unexpectedly submitted a money movement or card storage request');
  }
  if (name === 'home') {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, 'home-desktop.png'), fullPage: true });
  }
  await page.close();
}

// Regression check: cash payment request, private receipt submission, manager approval and rejection.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const requests = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.type === 'prompt' ? dialog.accept('QA rejection test') : dialog.accept());
  await installMocks(page, { requests });
  await page.goto(base + '/wallet.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(350);

  async function submitCashOrder(orderRef) {
    await page.locator('#cashAmount').fill('12.50');
    await page.locator('#cashSource').selectOption('app_sale_commission');
    await page.locator('#cashOrderRef').fill(orderRef);
    await page.locator('#cashDescription').fill('سفارش آزمایشی پرداخت نقدی');
    await page.locator('#cashBeneficiary').fill('qa-beneficiary-id');
    await page.locator('#cashReceipt').setInputFiles({
      name: 'qa-receipt.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from([0xff,0xd8,0xff,0xe0,0x00,0x00,0x00,0x00,0x51,0x41])
    });
    await page.locator('#cashPaymentForm').evaluate(form => form.requestSubmit());
    await page.waitForTimeout(180);
  }

  await submitCashOrder('QA-CASH-ORDER-001');
  await submitCashOrder('QA-CASH-ORDER-002');
  const creates = requests.filter(x => x.method === 'POST' && x.path === '/api/cash-payments' && x.body.action === 'create');
  const uploads = requests.filter(x => x.method === 'POST' && x.path === '/api/cash-payments' && x.body.action === 'evidence.upload');
  if (creates.length !== 2 || uploads.length !== 2) failures.push('cash payment form did not create both requests and upload both receipts');
  if (uploads.some(x => x.response?.request?.status !== 'evidence_submitted')) failures.push('cash receipt upload did not move requests into evidence_submitted');
  if (!(await page.locator('#cashStatus').innerText()).includes('تا دریافت و تأیید واقعی پول')) failures.push('cash wallet UI did not explain that evidence alone does not credit the balance');

  const requestIds = creates.map(x => x.response?.request?.id);
  await page.goto(base + '/admin.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(450);
  await page.locator('#menu').click();
  await page.waitForTimeout(100);
  await page.locator('#nav button[data-page="monetization"]').click();
  await page.waitForTimeout(180);
  const approve = page.locator('#cashPaymentAdminRows button').filter({ hasText: 'تأیید دریافت نقدی' }).first();
  if (!(await approve.count())) failures.push('admin cash request approval control was not rendered');
  else await approve.click();
  await page.waitForTimeout(180);
  const verified = requests.find(x => x.method === 'POST' && x.path === '/api/admin/monetization' && x.body.action === 'cash.verify');
  if (!verified || verified.body.cash_received_confirmed !== true || verified.response?.request?.status !== 'received') failures.push('manager approval did not submit explicit physical-receipt attestation');

  // A repeated manager confirmation is idempotent in the mocked ledger contract.
  await page.evaluate(id => window.confirmCashPayment(id), requestIds[0]);
  await page.waitForTimeout(120);
  const verifications = requests.filter(x => x.method === 'POST' && x.path === '/api/admin/monetization' && x.body.action === 'cash.verify' && x.body.id === requestIds[0]);
  if (verifications.length !== 2 || verifications.some(x => x.response?.ledger_entry_count !== 2)) failures.push('repeated cash confirmation duplicated ledger entries');

  await page.waitForFunction(() => [...document.querySelectorAll('#cashPaymentAdminRows tr')].some(row => row.innerText.includes('qa-manager@example.test')), null, { timeout: 5000 });
  if (requestIds.length !== 2 || !requestIds[1]) failures.push('cash QA did not retain the second request identifier');
  else await page.evaluate(id => { window.prompt = () => 'QA rejection test'; return window.rejectCashPayment(id); }, requestIds[1]);
  await page.waitForTimeout(180);
  const rejected = requests.find(x => x.method === 'POST' && x.path === '/api/admin/monetization' && x.body.action === 'cash.reject' && x.body.id === requestIds[1]);
  if (!rejected || rejected.response?.request?.status !== 'rejected') failures.push('manager cash rejection did not update the second request state: ' + JSON.stringify({ requestIds, action: rejected?.body, response: rejected?.response }));
  if (errors.length) failures.push('cash payment UI flow: ' + errors.join(' | '));
  await page.close();
}

// Regression check: the dashboard link must open the account modal.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installMocks(page);
  await page.goto(base + '/?login=1', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(300);
  const open = await page.locator('#accountModal').evaluate(el => el.classList.contains('open') && el.getAttribute('aria-hidden') === 'false');
  if (!open) failures.push('login query did not open the account modal');
  if (errors.length) failures.push('login query: ' + errors.join(' | '));
  await page.close();
}

// Regression check: mocked login submission works.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const requests = [];
  await installMocks(page, { authenticated: false, requests });
  await page.goto(base + '/?login=1', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(200);
  await page.locator('#accountEmail').fill('qa-login@example.test');
  await page.locator('#accountPassword').fill('TestPass123!');
  await page.locator('#accountSubmit').click();
  await page.waitForTimeout(200);
  if (!requests.some(x => x.method === 'POST' && x.path === '/api/auth/login')) failures.push('login form did not submit to the login API');
  await page.close();
}

// Regression check: registration mode and mocked registration submission work.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const requests = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installMocks(page, { authenticated: false, requests });
  await page.goto(base + '/?login=1', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(250);
  await page.locator('[data-auth-tab="register"]').click();
  const nameVisible = await page.locator('#accountNameLabel').evaluate(el => !el.classList.contains('hidden'));
  if (!nameVisible) failures.push('registration tab did not reveal the name field');
  await page.locator('#accountName').fill('کاربر آزمایشی');
  await page.locator('#accountEmail').fill('qa@example.test');
  await page.locator('#accountPassword').fill('TestPass123!');
  await page.locator('#accountSubmit').click();
  await page.waitForTimeout(250);
  if (!requests.some(x => x.method === 'POST' && x.path === '/api/auth/register')) failures.push('registration did not submit to the registration API');
  if (errors.length) failures.push('registration flow: ' + errors.join(' | '));
  await page.locator('#businessName').fill('تیم آزمایشی');
  await page.locator('#developerName').fill('سازنده آزمایشی');
  await page.locator('#businessEmail').fill('qa@example.test');
  await page.locator('#businessProfileForm').evaluate(form => form.requestSubmit());
  await page.waitForTimeout(150);
  if (!requests.some(x => x.method === 'POST' && x.path === '/api/submissions' && x.body.business_name)) failures.push('business profile form did not submit');
  await page.locator('#accountClose').evaluate(button => button.click());
  await page.locator('#developerSubmitForm [name="name"]').fill('برنامه آزمایشی');
  await page.locator('#developerSubmitForm [name="version"]').fill('1.0.0');
  await page.locator('#developerSubmitForm [name="category"]').selectOption({ label: 'ابزار' });
  await page.locator('#developerSubmitForm [name="download_url"]').fill('https://github.com/example/repo/releases/download/v1/test.apk');
  await page.locator('#developerSubmitForm [name="description"]').fill('توضیح آزمایشی معتبر برای بررسی ارسال برنامه.');
  await page.locator('#developerSubmitForm').evaluate(form => form.requestSubmit());
  await page.waitForTimeout(200);
  if (!requests.some(x => x.method === 'POST' && x.path === '/api/submissions' && x.body.download_url)) failures.push('developer app submission form did not submit');
  await page.locator('#accountOpen').evaluate(button => button.click());
  await page.waitForTimeout(120);
  await page.locator('#accountLogout').evaluate(button => button.click());
  await page.waitForTimeout(150);
  if (!requests.some(x => x.method === 'DELETE' && x.path === '/api/auth/session')) failures.push('account logout did not call the session API');
  await page.close();
}

// Regression check: app download progress states, favorite, report and review controls.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const requests = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installMocks(page, { requests });
  await page.goto(base + '/app.html?id=101', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(350);
  const screenshotLinks = await page.locator('#screenshots a').evaluateAll(els => els.map(el => el.href));
  if (screenshotLinks.length !== 1 || !screenshotLinks[0].startsWith('https://qa.local/')) failures.push('app detail page rendered an unsafe screenshot URL');
  await page.evaluate(() => window.AfghanMarketDownloadState('downloading', 47));
  const progress = await page.locator('#downloadProgress').evaluate(el => ({ hidden: el.hidden, width: document.getElementById('downloadProgressFill').style.width, text: document.getElementById('download').textContent }));
  if (progress.hidden || progress.width !== '47%' || !progress.text.includes('۴۷')) failures.push('download progress UI did not reflect the reported percentage');
  await page.locator('#favoriteToggle').click();
  if (await page.locator('#favoriteToggle').getAttribute('aria-pressed') !== 'true') failures.push('favorite toggle did not update its state');
  await page.locator('#reportReason').fill('این یک گزارش آزمایشی برای بررسی فرم است.');
  await page.locator('#reportSubmit').click();
  await page.waitForTimeout(150);
  if (!(await page.locator('#reportMessage').innerText()).includes('گزارش آزمایشی ثبت شد')) failures.push('app report form did not show success');
  await page.locator('#reviewText').fill('نظر آزمایشی برای بررسی فرم ثبت نظر.');
  await page.locator('#reviewSubmit').click();
  await page.waitForTimeout(200);
  if (!(await page.locator('#reviewMessage').innerText()).includes('نظر آزمایشی ثبت شد')) failures.push('app review form did not show success');
  await page.evaluate(() => window.AfghanMarketDownloadState('installed', 100));
  if (!(await page.locator('#download').getAttribute('class')).includes('installed')) failures.push('installed download state was not applied');
  await page.evaluate(() => window.AfghanMarketDownloadState('cancelled', 0));
  if (!(await page.locator('#download').innerText()).includes('دانلود لغو شد')) failures.push('cancelled download state was not shown');
  await page.evaluate(() => window.AfghanMarketDownloadState('paused', 47, 1048576, 10485760, 0));
  if (!(await page.locator('#downloadHint').innerText()).includes('خودکار')) failures.push('paused download state did not explain automatic resume');
  await page.evaluate(() => window.AfghanMarketDownloadState('downloading', 47, 1048576, 10485760, 524288));
  const speedHint = await page.locator('#downloadHint').innerText();
  const storedSpeed = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('am_download_history') || '[]')[0] || null; } catch { return null; } });
  if (!storedSpeed || Number(storedSpeed.speed_bytes_per_second) !== 524288 || Number(storedSpeed.downloaded_bytes) !== 1048576) failures.push('download speed and byte progress were not persisted to local history');
  if (!speedHint.includes('سرعت') || !speedHint.includes('کیلوبایت')) failures.push('download speed was not shown in the app detail page');
  await page.goto(base + '/downloads.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(150);
  const historyText = await page.locator('.history-item').first().innerText();
  if (!historyText.includes('سرعت')) failures.push('download history did not display the active transfer speed');
  if (!requests.some(x => x.method === 'POST' && x.path === '/api/apps' && x.body.type === 'report')) failures.push('app report request was not sent');
  if (!requests.some(x => x.method === 'POST' && x.path === '/api/apps' && x.body.rating)) failures.push('app review request was not sent');
  if (errors.length) failures.push('app detail interactions: ' + errors.join(' | '));
  await page.close();
}

// Regression check: APK filenames are normalized to safe ASCII object keys.
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const adminRequests = [];
  page.on('dialog', dialog => dialog.accept());
  await installMocks(page, { requests: adminRequests });
  await page.goto(base + '/admin.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(250);
  const names = await page.evaluate(() => [
    safeApkUploadFilename('My App.APK'),
    safeApkUploadFilename('برنامه تست.apk'),
    safeApkUploadFilename('../evil.apk')
  ]);
  if (names[0] !== 'My-App.apk' || names[1] !== 'application.apk' || names[2] !== 'evil.apk') failures.push('APK filename normalization failed: ' + JSON.stringify(names));
  await page.close();
}

// Regression check: mobile navigation menu opens and closes.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await installMocks(page);
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(250);
  await page.locator('#amMenuBtn').click();
  if (!(await page.locator('#amMenu').evaluate(el => el.classList.contains('open')))) failures.push('mobile navigation menu did not open');
  await page.locator('#amMenuBtn').click();
  if (await page.locator('#amMenu').evaluate(el => el.classList.contains('open'))) failures.push('mobile navigation menu did not close');
  await page.close();
}

// Regression check: disabled store announcements are not fetched or displayed.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const announcementRequests = [];
  page.on('request', request => { if (request.url().includes('/api/apps?announcements=1')) announcementRequests.push(request.url()); });
  await page.addInitScript(() => localStorage.setItem('am_notices', 'false'));
  await installMocks(page);
  await page.goto(base + '/notifications.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(250);
  const message = await page.locator('#noticeEmpty').innerText();
  if (!message.includes('خاموش است')) failures.push('disabled notifications preference was not applied');
  if (announcementRequests.length) failures.push('disabled notifications still requested announcement data');
  await page.close();
}

// Regression check: CSV export neutralizes formula-leading app names.
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await installMocks(page);
  await page.goto(base + '/admin.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(400);
  await page.locator('#nav button[data-page="analytics"]').click();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export').click();
  const download = await downloadPromise;
  const file = await download.path();
  const csv = fs.readFileSync(file, 'utf8');
  if (!csv.includes("'=1+1")) failures.push('CSV export did not neutralize formula injection');
  await page.close();
}

await browser.close();
if (failures.length) {
  console.error('VISUAL QA FAILURES');
  for (const failure of failures) console.error('- ' + failure);
  process.exit(1);
}
console.log('Visual QA completed: all requested pages rendered without horizontal overflow or uncaught page errors.');
