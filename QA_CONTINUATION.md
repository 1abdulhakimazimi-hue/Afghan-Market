# ادامهٔ QA افغان مارکت

**شاخه:** `qa/autonomous-hardening-2026-12-24`  
**آخرین commit بررسی‌شده:** `4a972d4e206d83bd36ea931389747fbd696b38c8`  
**گزارش کامل:** `QA_REPORT.md`

## معیار ثابت درصدها

هر شاخص ۱۰ مورد هم‌وزن دارد؛ فقط مورد دارای مدرک کامل شمرده می‌شود:
- تکمیل کدنویسی: **۹/۱۰ = ۹۰٪**
- تکمیل آزمایش‌ها: **۶/۱۰ = ۶۰٪**
- آمادگی انتشار: **۲/۱۰ = ۲۰٪**

مورد ناقص یا Pending امتیاز نمی‌گیرد. این درصدها جدا هستند و نباید با هم جمع شوند.

## محدودیت‌های غیرقابل‌تغییر
- `main` را تغییر نده.
- PR شمارهٔ ۲۰ را تغییر یا ادغام نکن.
- سایت اصلی و پایگاه‌دادهٔ اصلی را تغییر نده.
- APK جدید نساز و منتشر نکن.
- هیچ انتشار عمومی یا استقرار روی پروژهٔ اصلی انجام نده.
- فقط Neon آزمایشی و دادهٔ ساختگی.
- طرح پولی یا هزینهٔ اضافه فعال نکن.
- رمزها، توکن‌ها، رشتهٔ اتصال و URL امضاشده را در کد یا log قرار نده.

## مقصدهای آزمایشی
- Repository: `1abdulhakimazimi-hue/Afghan-Market`
- Branch: `qa/autonomous-hardening-2026-12-24`
- Neon project: `morning-water-10720466`
- Neon branch: `br-bitter-frog-boex0wqi`
- Database: `neondb`
- Private bucket: `afghan-market-connection-test`

## کارهای انجام‌شده
- هر ۱۲ ماژول API به adapter آزمایشی اضافه شد.
- مجموعهٔ `qa-http/test-extended.mjs` شامل ۳۴ گروه برای تمام مسیرهای مدیریتی، اطلاعیه‌ها، فهرست و جزئیات عمومی، رد برنامه، اعتبارسنجی، نشست و پاسخ‌های 429 آماده شد.
- نحو این مجموعه در بسته‌بندی QA بررسی شده؛ **هنوز با HTTP زنده اجرا نشده است**.
- جدول `auth_sessions` و helper نشست‌های قابل‌ابطال اضافه شد؛ مهاجرت فقط روی Neon آزمایشی اعمال شد.
- JWT کاربر و مدیر اکنون شناسهٔ نشست دارند؛ خروج، نشست را باطل می‌کند و مسیرهای محافظت‌شده فعال‌بودن نشست را بررسی می‌کنند.
- تکمیل بارگذاری Blob نیز نشست مدیر را دوباره بررسی می‌کند.
- آزمون واحد رجیستری نشست‌ها موفق شد.
- Code Quality اجرای `51506968334`: کامپایل Java موفق، صفر آسیب‌پذیری وابستگی‌های اجرایی، بررسی ایستای ۸۳ فایل/۶۳٬۷۸۸ خط با صفر یافته، آزمون واحد نشست موفق.
- QA HTTP bundle: اجرای `51506968416`, artifact `17736108184`, bundle SHA `8977e24e56ab8cde197823535b3daef517308fc0`.
- آزمون HTTP قبلی ۲۱ گروه واقعی داشت، اما پیش از اضافه‌شدن ۴ مسیر مدیریتی و نشست‌های قابل‌ابطال اجرا شده بود؛ نتیجهٔ قدیمی را به نسخهٔ فعلی تعمیم نده.
- Visual QA قبلی: ۱۲ صفحه؛ تعامل‌ها شبیه‌سازی‌شده بودند.
- انتقال مستقیم S3 قبلی: PUT/HEAD/GET و Range/DELETE با SHA-256 برابر موفق.

## آزمون‌های زندهٔ باقی‌مانده
1. اجرای ۳۴ گروه `test-extended.mjs` از یک HTTP runner امن متصل به Neon.
2. ثبت وضعیت هر گروه به‌صورت جداگانه؛ تا قبل از اجرا همه Pending بمانند.
3. آزمون واقعی ابطال JWT کپی‌شده پس از خروج کاربر و مدیر.
4. آزمون شاخه‌های Vercel Blob، S3 upload/finalize و دسترسی مدیر.
5. آزمون واقعی گوشی.

## APK و Android
آرتیفکت‌های APK موجود مربوط به شاخه‌های دیگرند:
- signed release: run `51405981343`, branch `complete-storefront-redesign`, commit `4628c092c41c69a7aa3909ea6fcc1367f5aee2d8`.
- debug: run `51353330730`, branch `main`, commit `e30cdc71decf54d20a1ff255b232e91be0c10387`.
- SHA فایل MainActivity در هر دو با نسخهٔ فعلی QA متفاوت است.
- در workflowهای شاخهٔ QA هیچ ساخت APK پیدا نشد.

برای تست بدون ساخت APK جدید لازم است APK از قبل موجود از commit `4a972d4e206d83bd36ea931389747fbd696b38c8`، رایانه با ADB، کابل USB، USB debugging فعال و تأیید `adb devices` فراهم شود. چنین APK هم‌نسخه‌ای فعلاً پیدا نشده است؛ بنابراین توقف/ادامه، قطع شبکه، Range/ETag و نصب واقعی هنوز Pending هستند.

## پاک‌سازی Neon
آخرین بررسی: users/apps/reviews/reports/business_profiles/rate_limits/auth_sessions/announcements همگی صفر؛ یک رکورد ممیزی قبلی باقی است؛ سطل خصوصی صفر شیء؛ Neon Functions و triggers صفر.

## آخرین شواهد
- Code Quality: https://github.com/1abdulhakimazimi-hue/Afghan-Market/actions/runs/51506968334
- QA HTTP package: https://github.com/1abdulhakimazimi-hue/Afghan-Market/actions/runs/51506968416
- Visual QA: https://github.com/1abdulhakimazimi-hue/Afghan-Market/actions/runs/51449391512
- Visual artifact: `17712247465`
- main SHA: `15eca67dde64cde8716f976ef9228d42075f6695`
- QA branch: ۱۹۲ commit جلو، صفر عقب.
- PR #20: باز، Draft و ادغام‌نشده.

**قانون گزارش:** کامپایل، آزمون واحد، Visual QA یا آماده‌سازی suite را به‌عنوان آزمون HTTP زنده یا آزمون گوشی معرفی نکن.
