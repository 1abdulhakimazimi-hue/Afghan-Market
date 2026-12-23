import { chromium } from 'playwright';
import fs from 'node:fs/promises';

const out='qa-output';
await fs.mkdir(out,{recursive:true});
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333'];
const apps=[
 {id:ids[0],name:'واتساپ',description:'پیام‌رسان',category:'برنامه‌ها',version:'2.0',package_name:'com.whatsapp',icon_url:'https://icons.test/whatsapp.svg',file_size:12000000,downloads:1200,rating:4.7,review_count:10,developer_name:'Meta',created_at:'2026-12-01T10:00:00Z',screenshots:[],apk_object_key:'apks/whatsapp.apk',download_available:true,download_url:'/api/apps?download_id='+ids[0]},
 {id:ids[1],name:'یوتیوب',description:'ویدیو',category:'برنامه‌ها',version:'1.0',package_name:'com.youtube',icon_url:'https://icons.test/youtube.svg',file_size:8000000,downloads:900,rating:4.5,review_count:8,developer_name:'Google',created_at:'2026-12-02T10:00:00Z',screenshots:[],apk_object_key:'apks/youtube.apk',download_available:true,download_url:'/api/apps?download_id='+ids[1]},
 {id:ids[2],name:'PUBG Mobile',description:'بازی',category:'بازی',version:'3.0',package_name:'com.pubg',icon_url:'https://icons.test/pubg.svg',file_size:900000000,downloads:700,rating:4.6,review_count:6,developer_name:'Tencent',created_at:'2026-12-03T10:00:00Z',screenshots:[],apk_object_key:'apks/pubg.apk',download_available:true,download_url:'/api/apps?download_id='+ids[2]}
];
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="20" fill="#0878f9"/><circle cx="48" cy="48" r="28" fill="#fff"/><path d="M32 48h32M48 32v32" stroke="#0878f9" stroke-width="8" stroke-linecap="round"/></svg>';
const browser=await chromium.launch({headless:true});
const report={pages:[],checks:[],errors:[]};
async function setup(page){
 await page.route('**/icons.test/**',r=>r.fulfill({status:200,contentType:'image/svg+xml',body:svg}));
 await page.route('**/api/**',async route=>{
  const u=new URL(route.request().url()),p=u.pathname,q=u.searchParams;
  if(p==='/api/apps'){
   if(q.has('announcements')) return route.fulfill({json:{announcements:[{id:'n1',title:'اطلاعیه آزمایشی',body:'پیام آزمایشی افغان مارکت',created_at:'2026-12-20T10:00:00Z'}]}});
   if(q.has('reviews')) return route.fulfill({json:{reviews:[]}});
   if(q.has('download_id')) return route.fulfill({status:200,contentType:'application/vnd.android.package-archive',body:Buffer.from('FAKE-APK-QA')});
   if(q.has('app_id')) return route.fulfill({json:{app:apps.find(a=>a.id===q.get('app_id'))||apps[0]}});
   let rows=[...apps];
   if(q.get('category')&&q.get('category')!=='همه') rows=rows.filter(a=>a.category===q.get('category'));
   if(q.get('q')) rows=rows.filter(a=>a.name.toLowerCase().includes(q.get('q').toLowerCase()));
   return route.fulfill({json:{apps:rows}});
  }
  if(p==='/api/auth/session') return route.fulfill({json:{authenticated:true,user:{name:'کاربر آزمایشی',email:'qa@example.test'}}});
  if(p==='/api/submissions'&&q.has('business_profile')) return route.fulfill({json:{business:{business_name:'تست',developer_name:'تیم تست',contact_email:'qa@example.test',status:'active'}}});
  if(p==='/api/submissions'&&q.has('my_apps')) return route.fulfill({json:{apps:[]}});
  if(p==='/api/submissions') return route.fulfill({json:{ok:true,message:'ثبت شد'}});
  if(p==='/api/admin/session') return route.fulfill({json:{authenticated:true}});
  if(p==='/api/admin/apps') return route.fulfill({json:{apps:[]}});
  if(p==='/api/admin/overview') return route.fulfill({json:{overview:{},stats:{}}});
  if(p==='/api/admin/settings') return route.fulfill({json:{settings:{}}});
  if(p==='/api/admin/reports') return route.fulfill({json:{reports:[]}});
  if(p==='/api/admin/submissions') return route.fulfill({json:{submissions:[]}});
  if(p==='/api/admin/users') return route.fulfill({json:{users:[]}});
  return route.fulfill({json:{}});
 });
 page.on('pageerror',e=>report.errors.push({url:page.url(),message:e.message}));
}
const paths=[
 ['home','/'],['apps','/apps.html'],['categories','/categories.html'],
 ['detail','/app.html?id='+ids[0]],['downloads','/downloads.html'],
 ['favorites','/favorites.html'],['notifications','/notifications.html'],
 ['settings','/settings.html'],['dashboard','/dashboard.html'],
 ['about','/about.html'],['contact','/contact.html'],['admin','/admin.html']
];
const mobile=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1});
await setup(mobile);
for(const [name,path] of paths){
 try{
  await mobile.goto('http://127.0.0.1:4173'+path,{waitUntil:'networkidle',timeout:20000});
  await mobile.screenshot({path:out+'/'+name+'-mobile.png',fullPage:true});
  const data=await mobile.evaluate(()=>({title:document.title,width:document.documentElement.scrollWidth,viewport:innerWidth,bodyHeight:document.body.scrollHeight}));
  report.pages.push({name,path,status:'loaded',...data});
  report.checks.push({name:'mobile-overflow-'+name,pass:data.width<=data.viewport,detail:data.width+' / '+data.viewport});
 }catch(e){report.pages.push({name,path,status:'failed',error:e.message});}
}
await mobile.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
await mobile.locator('#amMenuBtn').click();
report.checks.push({name:'menu-opens',pass:await mobile.locator('#amMenu').evaluate(e=>e.classList.contains('open'))});
await mobile.locator('#amMenuBtn').click();
await mobile.locator('#search').fill('واتساپ');
await mobile.locator('#searchBtn').click();
await mobile.waitForURL(/apps\.html\?q=/);
report.checks.push({name:'home-search-navigation',pass:new URL(mobile.url()).searchParams.get('q')==='واتساپ'});
await mobile.goto('http://127.0.0.1:4173/apps.html?category='+encodeURIComponent('بازی'),{waitUntil:'networkidle'});
report.checks.push({name:'category-filter',pass:await mobile.locator('#grid').innerText().then(t=>t.includes('PUBG'))});
await mobile.goto('http://127.0.0.1:4173/apps.html',{waitUntil:'networkidle'});
const icon=mobile.locator('.appicon img').first();
report.checks.push({name:'real-icon-image-loaded',pass:await icon.evaluate(e=>e.complete&&e.naturalWidth>0)});
await mobile.goto('http://127.0.0.1:4173/app.html?id='+ids[0],{waitUntil:'networkidle'});
const download=mobile.locator('#download');
report.checks.push({name:'download-target-internal-api',pass:(await download.getAttribute('href')||'').includes('/api/apps?download_id=')});
await mobile.locator('#favoriteToggle').click();
report.checks.push({name:'favorite-toggle',pass:await download.page().locator('#favoriteToggle').getAttribute('aria-pressed').then(v=>v==='true')});
await mobile.evaluate((id)=>{localStorage.setItem('am_active_download_id',id);window.AfghanMarketDownloadState('downloading',47)},ids[0]);
await mobile.goto('http://127.0.0.1:4173/downloads.html',{waitUntil:'networkidle'});
report.checks.push({name:'download-progress-persisted',pass:await mobile.getByText('۴۷٪').count()>0||await mobile.getByText('47٪').count()>0});
await mobile.evaluate(()=>window.AfghanMarketDownloadState('installed',100));
await mobile.reload({waitUntil:'networkidle'});
report.checks.push({name:'download-install-status-persisted',pass:await mobile.getByText('نصب‌شده').count()>0});
await mobile.goto('http://127.0.0.1:4173/notifications.html',{waitUntil:'networkidle'});
report.checks.push({name:'announcement-render',pass:await mobile.getByText('اطلاعیه آزمایشی').count()>0});
await mobile.goto('http://127.0.0.1:4173/settings.html',{waitUntil:'networkidle'});
await mobile.locator('#dark').click();
report.checks.push({name:'dark-mode-toggle',pass:await mobile.locator('#dark').getAttribute('aria-checked').then(v=>v==='true')});
const narrow=await browser.newPage({viewport:{width:360,height:800},deviceScaleFactor:1});
await setup(narrow);
for(const [name,path] of paths){
 await narrow.goto('http://127.0.0.1:4173'+path,{waitUntil:'networkidle',timeout:20000});
 const data=await narrow.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}));
 report.checks.push({name:'a22-width-overflow-'+name,pass:data.width<=data.viewport,detail:data.width+' / '+data.viewport});
}
await narrow.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
await narrow.screenshot({path:out+'/home-a22-width.png',fullPage:true});
const desktop=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
await setup(desktop);
await desktop.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
await desktop.screenshot({path:out+'/home-desktop.png',fullPage:true});
report.errors=[...new Set(report.errors.map(e=>JSON.stringify(e)))].map(x=>JSON.parse(x));
await fs.writeFile(out+'/report.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
await browser.close();
if(report.pages.some(p=>p.status!=='loaded')||report.checks.some(c=>!c.pass)||report.errors.length) process.exit(1);
