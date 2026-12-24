# ادامهٔ QA افغان مارکت

**شاخه:** `qa/autonomous-hardening-2026-12-24`  
**آخرین commit کد:** `f18299359b2b8d8e2beb3c7306308b9491101d8a`  
**آخرین commit bundle:** `8a9065cc1d4630331095ef993fd0f03fe0a32190`  
**گزارش کامل:** `QA_REPORT.md`

## معیار ثابت درصدها

هر شاخص ۱۰ مورد هم‌وزن دارد؛ فقط مورد دارای مدرک کامل شمرده می‌شود:
- تکمیل کدنویسی: **۹/۱۰ = ۹۰٪**
- تکمیل آزمایش‌ها: **۶/۱۰ = ۶۰٪**
- آمادگی انتشار: **۲/۱۰ = ۲۰٪**

مورد ناقص یا Pending امتیاز نمی‌گیرد. درصدها جدا هستند و نباید با هم جمع شوند.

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

## اصلاحات و شواهد
- هر ۱۲ ماژول API به adapter آزمایشی اضافه شد.
- مجموعهٔ `qa-http/test-extended.mjs` شامل ۳۴ گروه برای مسیرهای کاربر، همهٔ مسیرهای مدیر، اطلاعیه‌ها، فهرست/جزئیات عمومی، رد برنامه، S3 upload/finalize، اعتبارسنجی و 429 آماده شد.
- نحو suite در بسته‌بندی بررسی شده؛ **هنوز با HTTP زنده اجرا نشده است**.
- جدول `auth_sessions` و helper نشست‌های قابل‌ابطال اضافه شد؛ مهاجرت فقط روی Neon آزمایشی اعمال شد.
- JWT کاربر و مدیر شناسهٔ نشست دارند؛ خروج، نشست را باطل می‌کند؛ مسیرهای محافظت‌شده نشست فعال را بررسی می‌کنند.
- تعلیق کاربر، نشست‌های موجود را به‌طور اتمیک باطل می‌کند؛ فعال‌سازی دوباره نیازمند ورود تازه است.
- تکمیل بارگذاری Blob نشست فعال مدیر را دوباره بررسی می‌کند.
- ورودی ایمیل طولانی در ورود کاربر و رمز کوتاه مدیر رد می‌شود.
- شیء نهایی S3 در مسیر تعارض فایل تکراری پاک می‌شود.
- آزمون واحد رجیستری نشست و آزمون مستقیم Neon برای نشست کاربر/مدیر و CTE تعلیق موفق شدند.
- Code Quality: [51508097695](https://github.com/1abdulhakimazimi-hue/Afghan-Market/actions/runs/51508097695) — کامپایل Java موفق، صفر آسیب‌پذیری وابستگی‌های اجرایی، بررسی ایستای ۸۳ فایل با صفر یافته، آزمون واحد نشست موفق.
- QA HTTP package: [51508097650](https://github.com/1abdulhakimazimi-hue/Afghan-Market/actions/runs/51508097650), artifact `17736376315`, bundle SHA `85e286b374bd9234f61d7e771c9fe50808ac607d`.
- آزمون HTTP قبلی ۲۱ گروه واقعی داشت، اما پیش از اضافه‌شدن مسیرهای جدید و نشست‌های قابل‌ابطال اجرا شده بود؛ نتیجهٔ قدیمی را به نسخهٔ فعلی تعمیم نده.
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

برای تست بدون ساخت APK جدید لازم است APK از قبل موجود از commit `f18299359b2b8d8e2beb3c7306308b9491101d8a` یا commit bundle، رایانه با ADB، کابل USB، USB debugging فعال و تأیید `adb devices` فراهم شود. چنین APK هم‌نسخه‌ای فعلاً پیدا نشده است؛ بنابراین توقف/ادامه، قطع شبکه، Range/ETag و نصب واقعی هنوز Pending هستند.

## پاک‌سازی Neon
آخرین بررسی: users/apps/reviews/reports/business_profiles/rate_limits/auth_sessions/announcements همگی صفر؛ یک رکورد ممیزی قبلی باقی است؛ سطل خصوصی صفر شیء؛ Neon Functions و triggers صفر؛ اعتبارنامه‌های موقت لغو شده‌اند. نشست قدیمی Vercel متوقف است و Sandbox تازه‌ای باقی نمانده.

## آخرین شواهد
- Code Quality: https://github.com/1abdulhakimazimi-hue/Afghan-Market/actions/runs/51508097695
- QA HTTP package: https://github.com/1abdulhakimazimi-hue/Afghan-Market/actions/runs/51508097650
- Visual QA: https://github.com/1abdulhakimazimi-hue/Afghan-Market/actions/runs/51449391512
- Visual artifact: `17712247465`
- main SHA: `15eca67dde64cde8716f976ef9228d42075f6695`
- QA branch: ۲۱۵ commit جلو، صفر عقب.
- PR #20: باز، Draft و ادغام‌نشده.

**قانون گزارش:** کامپایل، آزمون واحد، آزمون مستقیم SQL، Visual QA یا آماده‌سازی suite را به‌عنوان آزمون HTTP زنده یا آزمون گوشی معرفی نکن.
