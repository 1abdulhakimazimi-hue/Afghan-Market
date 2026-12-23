import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const base = 'http://127.0.0.1:4173';
const out = 'qa-screenshots';
fs.mkdirSync(out, { recursive: true });

const apps = [
  { id: 101, name: 'واتساپ', category: 'شبکه اجتماعی', version: '2.26.1', rating: 4.7, downloads: 87500, developer_name: 'Meta', description: 'پیام‌رسانی و تماس با دوستان و خانواده.', download_available: true, download_url: '/mock/whatsapp.apk' },
  { id: 102, name: 'تلگرام', category: 'شبکه اجتماعی', version: '12.1', rating: 4.8, downloads: 62500, developer_name: 'Telegram', description: 'پیام‌رسان سریع و امن.', download_available: true, download_url: '/mock/telegram.apk' },
  { id: 103, name: 'یوتیوب', category: 'فیلم و سریال', version: '21.0', rating: 4.8, downloads: 43000, developer_name: 'Google', description: 'تماشای ویدیو و برنامه‌های آموزشی.', download_available: true, download_url: '/mock/youtube.apk' },
  { id: 104, name: 'پابجی موبایل', category: 'بازی', version: '4.2', rating: 4.8, downloads: 38000, developer_name: 'KRAFTON', description: 'بازی چندنفره و رقابتی.', download_available: true, download_url: '/mock/pubg.apk' },
  { id: 105, name: 'اینستاگرام', category: 'شبکه اجتماعی', version: '410.0', rating: 4.7, downloads: 32000, developer_name: 'Instagram', description: 'اشتراک‌گذاری عکس و ویدیو.', download_available: true, download_url: '/mock/instagram.apk' }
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
    title: document.title
  }));
  await page.screenshot({ path: path.join(out, name + '-mobile.png'), fullPage: true });
  if (metrics.scrollWidth > metrics.width + 1) failures.push(name + ': horizontal overflow ' + metrics.scrollWidth + ' > ' + metrics.width);
  if (errors.length) failures.push(name + ': ' + errors.join(' | '));
  console.log(JSON.stringify({ page: name, ...metrics, errors }));

  if (name === 'admin') {
    for (const section of ['overview','apps','submissions','users','reports','analytics','settings']) {
      const button = page.locator('#nav button[data-page="' + section + '"]');
      if (await button.count()) {
        await button.click();
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(out, 'admin-' + section + '-mobile.png'), fullPage: true });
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

await browser.close();
if (failures.length) {
  console.error('VISUAL QA FAILURES');
  for (const failure of failures) console.error('- ' + failure);
  process.exit(1);
}
console.log('Visual QA completed: all requested pages rendered without horizontal overflow or uncaught page errors.');
