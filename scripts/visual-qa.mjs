import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const base = 'http://127.0.0.1:4173';
const out = 'qa-screenshots';
fs.mkdirSync(out, { recursive: true });

const apps = [
  { id: 101, name: '=HYPERLINK("https://example.invalid","test")', category: 'شبکه اجتماعی', version: '2.26.1', rating: 4.7, downloads: 87500, developer_name: 'Meta', description: 'پیام‌رسانی و تماس با دوستان و خانواده.', status: 'published', download_available: true, download_url: '/mock/whatsapp.apk', icon_url: 'https://qa.local/whatsapp.svg' },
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
  ['admin', '/admin.html']
];

async function installMocks(page) {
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
  await page.route('**/api/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    let data = {};
    if (p === '/api/admin/session') data = { authenticated: true };
    else if (p === '/api/admin/overview') data = { stats: { total_downloads: 87500, published_apps: 42, total_users: 52300, pending_apps: 3, total_reports: 8 } };
    else if (p === '/api/admin/apps') data = { apps };
    else if (p === '/api/admin/submissions') data = { submissions: [] };
    else if (p === '/api/admin/users') data = { users: [] };
    else if (p === '/api/admin/reports') data = { reports: [] };
    else if (p === '/api/admin/settings') data = { settings: {} };
    else if (p === '/api/apps') {
      if (url.searchParams.has('announcements')) data = { announcements: [{ id: 1, title: 'به افغان مارکت خوش آمدید', body: 'نسخه تازه فروشگاه آماده بررسی است.', created_at: new Date().toISOString() }] };
      else if (url.searchParams.has('reviews')) data = { reviews: [] };
      else if (url.searchParams.has('app_id')) data = { app: apps[0] };
      else data = { apps };
    } else if (p === '/api/auth/session') data = { authenticated: true, user: { name: 'کاربر نمونه', email: 'user@example.com' } };
    else if (p === '/api/submissions') data = { profile: { business_name: 'سازنده نمونه' }, apps: [] };
    await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(data) });
  });
}

for (const [name, url] of routes) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installMocks(page);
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
    const metricStyles = await page.locator('.premium-stats .metric').evaluateAll(els => els.map(el => ({ cls: el.className, background: getComputedStyle(el).backgroundImage, color: getComputedStyle(el).color, text: el.innerText })));
    console.log('ADMIN_METRIC_STYLES ' + JSON.stringify(metricStyles));
    await page.evaluate(() => document.getElementById('menu')?.click());
    await page.waitForTimeout(200);
    const sideState = await page.evaluate(() => { const side = document.getElementById('side'); return { className: side?.className, right: side ? getComputedStyle(side).right : null, transform: side ? getComputedStyle(side).transform : null, rect: side ? side.getBoundingClientRect().toJSON() : null }; });
    console.log('ADMIN_SIDE_STATE ' + JSON.stringify(sideState));
    await page.screenshot({ path: path.join(out, 'admin-menu-mobile.png'), fullPage: true });
    for (const section of ['overview','apps','submissions','users','reports','analytics','settings']) {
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
  if (name === 'home') {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, 'home-desktop.png'), fullPage: true });
  }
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
  if (!csv.includes("'=HYPERLINK")) failures.push('CSV export did not neutralize formula injection');
  await page.close();
}

await browser.close();
if (failures.length) {
  console.error('VISUAL QA FAILURES');
  for (const failure of failures) console.error('- ' + failure);
  process.exit(1);
}
console.log('Visual QA completed: all requested pages rendered without horizontal overflow or uncaught page errors.');
