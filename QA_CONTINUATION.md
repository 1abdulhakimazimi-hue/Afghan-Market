# ادامهٔ QA افغان مارکت

**شاخه:** `qa/autonomous-hardening-2026-12-24`  
**درصد قابل‌تأیید فعلی:** **۷۰٪**  
**گزارش کامل:** `QA_REPORT.md` در همین شاخه.

## محدودیت‌های قطعی
- به `main` دست نزن.
- PR شمارهٔ ۲۰ را ادغام نکن و تغییر نده.
- سایت عمومی و پایگاه‌دادهٔ اصلی را تغییر نده.
- APK نساز و منتشر نکن.
- هیچ انتشار عمومی یا استقرار روی پروژهٔ اصلی Vercel انجام نده.
- از داده‌های ساختگی و Neon آزمایشی استفاده کن.
- هزینه یا طرح پولی فعال نکن.
- رمزها، توکن‌ها، رشتهٔ اتصال و URLهای امضاشده را در کد یا log قرار نده.

## مقصدهای آزمایشی
- مخزن: `1abdulhakimazimi-hue/Afghan-Market`
- شاخه: `qa/autonomous-hardening-2026-12-24`
- Neon project: `morning-water-10720466`
- Neon branch: `br-bitter-frog-boex0wqi`
- Database: `neondb`
- Private bucket: `afghan-market-connection-test`

## نتیجهٔ تازهٔ HTTP
- مستند رسمی Neon می‌گوید هر Function نشانی اصلی HTTPS به نام `invocation_url` دارد؛ دامنهٔ اختصاصی لازم نیست. احراز هویت باید داخل تابع انجام شود.
- مشکل قبلی runner با استفاده از نشانی اصلی تابع و حذف فرض مسیر پیشونددار حل شد.
- نگاشت صحیح S3: `token_id` برای `AWS_ACCESS_KEY_ID` و `s3_secret_access_key` برای `AWS_SECRET_ACCESS_KEY`.
- تابع موقت `afghanmarketqa` با Node.js 24 مستقر شد؛ deployment 2 وضعیت completed داشت.
- Vercel Sandbox موقت از شاخهٔ QA، فقط به‌عنوان runner شبکه‌ای استفاده شد. هیچ سایت عمومی منتشر نشد.
- رکورد واقعی `qa_http_suite_result` در Neon: run `a5cec99f-f377-48e7-bdf1-c0fd51197c80`, `ok=true`, ۲۱ گروه PASS.
- هر ۸ ماژول `api/auth/register`, `api/auth/login`, `api/auth/session`, `api/submissions`, `api/apps`, `api/admin/users`, `api/admin/submissions`, `api/admin/reports` در HTTP واقعی اجرا شدند.
- دانلود کامل 200، Range معتبر 206، If-Range کهنه 200 و Range نامعتبر 416 تأیید شد؛ فایل ساختگی ۸۲ بایتی و SHA-256 بررسی شد.
- این ۲۱ گروه تمام شاخه‌های کد را پوشش نمی‌دهد. اطلاعیه‌ها، فهرست/جزئیات عمومی برنامه‌ها، رد ارسال، ورودی‌های نامعتبر و نرخ 429 باید در آزمون تکمیلی بررسی شوند.
- تابع، Sandbox و اعتبارنامه‌های موقت پس از آزمون حذف/لغو شدند. سطل خصوصی خالی است؛ داده‌های عملیاتی آزمایشی صفرند. یک رکورد QA برای مدرک نتیجه حفظ شده است.

## Android — هنوز انجام‌نشده
آرتیفکت‌های QA بررسی‌شده APK نبودند:
- run `51461820373`: بدون آرتیفکت.
- run `51461820330`: فقط بستهٔ تابع HTTP.
- run `51449391512`: فقط تصاویر Visual QA.

برای آزمون واقعی لازم است:
1. APK از قبل ساخته‌شده از همین revision؛ ساخت APK تازه ممنوع است.
2. رایانهٔ Windows/macOS/Linux با Android Platform Tools و ADB.
3. کابل USB، USB debugging فعال و مجوز اتصال پذیرفته‌شده.
4. تأیید `adb devices` که گوشی را با وضعیت `device` نشان دهد.
5. برای آزمایش دانلود زنده، API آزمایشی موقت و فایل ساختگی در Neon آزمایشی؛ پس از آزمون حذف شود.

اگر APK هم‌نسخه موجود نباشد، آزمایش کد فعلی روی گوشی بدون ساخت APK جدید ممکن نیست.

## گام‌های بعدی
1. آزمون‌های HTTP را برای مسیرهای فرعی و حالت‌های نامعتبر کامل کن؛ هر نتیجه را جداگانه ثبت کن.
2. بازبینی انسانی خط‌به‌خط فایل‌های API، امنیت، ذخیره‌سازی و دانلود را ادامه بده.
3. پس از فراهم‌شدن APK هم‌نسخه و دستگاه ADB، توقف/ادامهٔ دانلود، قطع و وصل شبکه، Range/ETag، صحت فایل و بازشدن نصب‌کنندهٔ Android را واقعاً آزمایش کن.
4. بعد از هر تغییر کد، Code Quality و آزمون‌های مربوط را دوباره اجرا کن.

## آخرین شواهد
- Code Quality: https://github.com/1abdulhakimazimi-hue/Afghan-Market/actions/runs/51461820373
- HTTP package: https://github.com/1abdulhakimazimi-hue/Afghan-Market/actions/runs/51461820330
- Visual QA: https://github.com/1abdulhakimazimi-hue/Afghan-Market/actions/runs/51449391512
- Visual QA artifact: `17712247465`
- Neon Functions پس از پاک‌سازی: صفر.
- Temporary S3 credentials: revoked.
- QA bucket objects: صفر.
- main SHA در آخرین مقایسه: `15eca67dde64cde8716f976ef9228d42075f6695`.
- شاخه پیش از این به‌روزرسانی مستندات: ۱۵۰ commit جلو و صفر عقب.

**هیچ‌وقت آزمون شبیه‌سازی‌شده، کامپایل یا استقرار تابع را به‌عنوان آزمون واقعی گوشی یا انتشار موفق معرفی نکن.**
