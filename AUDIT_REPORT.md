# گزارش ممیزی فنی چندبعدی Aroman

**تاریخ:** ۱۴ دسامبر ۲۰۲۶ (UTC)  
**دامنه:** repository حاضر، فرانت‌اند، APIهای Node و Cloudflare Worker، ذخیره‌سازی/همگام‌سازی، جریان job و رسانه، dependencyها، build و تجربهٔ مرورگر. این ممیزی کد و تست محلی است؛ نفوذ به زیرساخت زنده یا آزمون با کلید واقعی انجام نشده است.

## خلاصهٔ مدیریتی

پروژه یک workspace محلی‌محور React/TypeScript/Vite است؛ اجرای مدل و بیشتر ابزارها در مرورگر انجام می‌شود. دو backend اختیاری وجود دارد: Node.js با ذخیره‌سازی JSON تک‌پردازه و Worker/D1/Queues در Cloudflare. حساب‌ها و workspaceها جدا هستند و کلیدهای ارائه‌دهنده را هر شخص خودش وارد می‌کند.

Build و suiteهای فعلی موفق‌اند. در ممیزی `npm audit` یک آسیب‌پذیری **High** در Zod تشخیص داده شد و با ارتقای محدود و تست‌شده برطرف شد. چند ضعف امنیتی/پایداری در endpointهای job نیز اصلاح شد. **پروژه برای استفادهٔ کنترل‌شده مناسب‌تر شده، اما هنوز نباید آن را بدون راه‌اندازی و کنترل‌های عملیاتی، پایدارسازی ذخیره‌سازی و سیاست نگه‌داری داده، سرویس عمومی پرترافیک تلقی کرد.**

## معماری و جریان داده

```text
مرورگر: React + TypeScript + Vite
  ├─ state و secrets محلی؛ provider calls و orchestration عمدتاً در مرورگر
  ├─ اختیاری: حساب شخصی → Node API یا Cloudflare Worker
  │    ├─ workspace نسخه‌دار و جدا به‌ازای account
  │    └─ provider key vault رمز‌شده؛ jobها و صف پردازش اختیاری
  └─ ابزارهای رسانه‌ای اختیاری: MCP روی Node → FFmpeg / Whisper / yt-dlp و فایل‌های volume

Cloudflare: Worker → D1 (account/workspace/key/job metadata) + Queue (jobs) + static assets
Node: HTTP server → AccountStore و jobs.json روی دیسک؛ یک process و یک queue درون‌حافظه‌ای
```

**فناوری‌ها:** TypeScript/React 19، Vite 7، Tailwind 4، Vitest، Zod، Node.js 20+، Cloudflare Workers/D1/Queues و Docker اختیاری. نقطه‌های ورود اصلی `apps/nexus/src/main.tsx`، `apps/nexus/backend/server.mjs` و `apps/nexus/backend/cloudflare/worker.mjs` هستند.

## یافته‌ها و اولویت‌بندی

| شدت | مورد، علت ریشه‌ای و اثر | نتیجه |
|---|---|---|
| **P1 — High** | dependency مستقیم Zod نسخهٔ 3.25.76 در بازهٔ آسیب‌پذیر advisory مربوط به مصرف حافظه در ورودی‌های مجموعه‌ای قرار داشت. | به Zod **4.6.7** ارتقا یافت؛ build و تست‌های ابزار/schema گذشتند و `npm audit` اکنون صفر آسیب‌پذیری گزارش می‌کند. اعتماد: بالا؛ شواهد: audit و اجرای تست/build. |
| **P1 — High** | job runner در Node URL ارائه‌شدهٔ کاربر را بدون محدودیت شبکه می‌پذیرفت و redirect را دنبال می‌کرد؛ امکان درخواست به شبکهٔ خصوصی و احتمال فرستادن header کلید به مقصد redirect وجود داشت. | resolver همهٔ رکوردهای DNS را ارزیابی می‌کند، مقصد public را برای همان اتصال pin می‌کند، IPهای خصوصی/reserved را رد می‌کند و redirect را دنبال نمی‌کند. HTTP loopback فقط با opt-in در توسعه مجاز است. تست‌های loopback، redirect، DNS literal، timeout و سقف پاسخ اضافه شدند. اعتماد: بالا برای runner محلی؛ Cloudflare limitation در بخش باقی‌مانده آمده است. |
| **P1 — High** | کلید API مربوط به jobهای در صف Node به‌صورت plaintext داخل `jobs.json` می‌ماند و نسخه‌های قدیمی نیز همین قالب را داشتند. | کلید job با همان AES-GCM vault رمز می‌شود؛ هنگام startup، jobهای legacy در حال اجرا/صف به‌صورت خودکار به قالب رمز‌شده مهاجرت می‌کنند و کلید jobهای terminal حذف می‌شود. تست ذخیرهٔ legacy و job جدید اضافه شد. اعتماد: بالا. |
| **P2 — Medium** | CORS در حالت خالی بودن allowlist به‌صورت fail-open بود؛ پاسخ به origin نامرتبط بازتاب داده می‌شد. CORS جایگزین auth نیست، اما سطح دسترسی مرورگری را وسیع می‌کرد. | Node و Worker اکنون originهای صریح را می‌پذیرند؛ Worker همچنان same-origin را مجاز می‌داند. مستندات تنظیم دقیق origin اصلاح شد. اعتماد: بالا؛ تست‌های Worker و Node. |
| **P2 — Medium** | دریافت پاسخ provider با `response.text()` می‌توانست پاسخ حجیم را پیش از بررسی سقف کامل در RAM بارگذاری کند. | دریافت streaming و سقف ۱٫۵ MiB در Node و Worker؛ پاسخ غیرموفق بدون ثبت body حساس رها می‌شود. تست محدودیت در Node. اعتماد: بالا. |
| **P2 — Medium** | پذیرش job در Node به‌طور پیش‌فرض نامحدود بود و می‌توانست مصرف دیسک/اتصال/هزینه را بالا ببرد. | سقف پیش‌فرض ۱۰۰۰ job در حال `queued`/`running`؛ `MAX_JOBS=0` فقط برای نصب‌هایی با admission control بیرونی نامحدود می‌کند. تمام سوابق قبلی حفظ می‌شوند. اعتماد: بالا. |
| **P2 — Medium** | خطای یک نوشتن persistence، زنجیرهٔ Promise ذخیره‌سازی AccountStore و job store را برای نوشتن‌های بعدی هم ردشده باقی می‌گذاشت. | زنجیرهٔ نوشتن پس از failure قابل‌بازیابی است؛ خطای هر عملیات جاری همچنان به caller گزارش می‌شود. اعتماد: بالا؛ build و تست backend. |
| **P2 — Medium** | جدول in-memory محدودسازی auth در Node entryهای IP بدون درخواست مجدد نگه می‌داشت و با IPهای متنوع می‌توانست رشد کند. | sweep دوره‌ای برای حذف timestampها و entryهای منقضی افزوده شد. اعتماد: بالا از روی کد؛ تست بار چند-IP جداگانه اجرا نشده است. |
| **P3 — Low** | برقراری ارتباط فونت Google در محیط Chromium به‌دلیل محدودیت شبکهٔ sandbox با `ERR_CONNECTION_CLOSED` مواجه شد. | fallback سیستمی موجود بود و UI همچنان render شد؛ این مشکل کد اپلیکیشن نیست. اعتماد: بالا؛ قابل بازتولید در sandbox. |
| **P3 — Low** | درخواست `/health` به Vite-only dev server پاسخ 404 می‌دهد؛ صفحهٔ تنظیم حساب آن را به‌عنوان نبود backend هم‌مبدأ مدیریت می‌کند. | رفتار مورد انتظار محیط dev؛ هیچ exception مرورگری ثبت نشد. اعتماد: بالا. |

## اصلاحات اعمال‌شده

- `apps/nexus/package.json`, `apps/nexus/package-lock.json`: ارتقای محدود Zod به نسخهٔ 4.6.7.
- `apps/nexus/backend/provider-network.mjs`: بررسی DNS، رد IPهای خصوصی/reserved و pin کردن مقصد اتصال؛ درخواست HTTP(S) بدون redirect، با timeout دیواری و سقف پاسخ.
- `apps/nexus/backend/provider-network.test.mjs`: تست شبکهٔ محلی، IP range، redirect، سقف پاسخ و timeout.
- `apps/nexus/backend/server.mjs`, `accounts.mjs`: رمزگذاری کلیدهای job، مهاجرت دادهٔ قدیمی، محدودسازی تعداد کارهای pending، allowlist سخت‌گیرانهٔ CORS و بازیابی persistence.
- `apps/nexus/backend/cloudflare/worker.mjs`: CORS fail-closed، رد endpointهای localhost/IP-literal، cleanup attemptهای قدیمی برای همان IP و خواندن محدود پاسخ provider.
- تست‌های backend به‌روزرسانی شدند؛ `package.json` اکنون تست شبکهٔ provider را هم در `test:backend` اجرا می‌کند.
- `.env.example`، Compose، Wrangler و راهنمای backend با تنظیمات امن جدید همگام شدند.
- `Dockerfile.backend` نیز فایل ماژول شبکهٔ جدید را داخل image کپی می‌کند.

تغییر schema یا migration جدید D1 ایجاد نشد؛ هیچ دیتابیس Production یا کلید واقعی لمس نشد.

## نتایج اعتبارسنجی

- `npm test`: **۲۲ فایل تست، ۲۲۳ تست موفق** (پس از همگام‌سازی با شش commit جدید main).
- `npm run test:backend`: **۵ تست موفق**؛ شامل Node، Worker با MemoryD1 و کنترل‌های شبکهٔ خروجی.
- `npm run build`: موفق؛ Vite build و TypeScript `tsc --noEmit` از مسیر build اجرا شدند.
- `npm audit --prefix apps/nexus --audit-level=moderate`: **۰ آسیب‌پذیری**.
- `npm --prefix apps/nexus run i18n:check`: پوشش فارسی کامل (۹۶۳ کلید استفاده‌شده از ۱۱۹۳ کلید دیکشنری در نسخهٔ نهایی).
- `git diff --check` و `node --check` برای ماژول‌های backend: موفق.
- Chromium: هر ۱۶ view در 1440px و 390px باز شد؛ عرض سند در تمام viewها برابر viewport بود و `pageerror` ثبت نشد. سه صفحهٔ فارسی RTL موبایل نیز عرض 390px داشتند و سرریز افقی نداشتند.
- محدودیت‌ها: در Chromium درخواست فونت خارجی fail شد و دو درخواست `/health` در حالت Vite-only 404 شدند؛ در هر دو مورد fallback اپ کار کرد. Docker، اجرای media binaries، API واقعی provider، D1/Queue زنده و deploy واقعی در این ممیزی اجرا نشدند. آزمون cross-device واقعی به backend زنده انجام نشد.
- lint script/config در repository تعریف نشده است؛ lint مستقل اجرا نشد. Typecheck از build اجرا شد.
- در build نهایی پس از همگام‌سازی، هشدار Rollup مربوط به Zod تکرار نشد؛ تست‌های React همچنان هشدارهای قبلی `act()` چاپ می‌کنند، اما suite موفق است.

## ۱۵ بُعد بررسی‌شده

| بُعد | نتیجه و شواهد |
|---|---|
| A. Functional / logic | مسیرهای اصلی account، workspace، job و provider validation با backend tests؛ ۲۲۲ تست فرانت‌اند. |
| B. Frontend / UI | Chromium روی ۱۶ view دسکتاپ/موبایل و RTL منتخب؛ بدون overflow افقی یا page exception. |
| C. Backend / API | auth، CORS، status، input bounds، key isolation، endpoint checks و job persistence پوشش تست دارند. |
| D. Database / integrity | optimistic version conflict و جداسازی account در تست‌ها؛ D1 واقعی و migrationهای زنده بررسی نشدند. |
| E. State / data flow | backendSync دارای تست autosave و جلوگیری از overwrite در conflict؛ secrets از snapshot workspace حذف می‌شوند. |
| F. Security | advisory dependency رفع شد؛ redirect/SSRF در Node، کلیدهای pending، CORS و اندازهٔ پاسخ سخت‌سازی شدند. باقی‌مانده‌ها پایین‌تر آمده‌اند. |
| G. Performance | سقف پیام 500 KiB، پاسخ 1.5 MiB، pending job پیش‌فرض 1000؛ profiling CPU/RAM/latency انجام نشده است. |
| H. Architecture / quality | تفکیک `core`, `state`, `ui`, `views` قابل‌تشخیص است؛ Node JSON store single-process و بازنویسی کامل snapshot محدودیت مقیاس است. |
| I. Dependency / compatibility | `npm audit` صفر؛ نسخهٔ Node حاضر 22.22.3؛ سازگاری Node 20/مجموعهٔ مرورگرها در ماتریس CI اجرا نشد. |
| J. Build / runtime | root production site build و TypeScript check موفق؛ Docker runtime ساخته نشد. |
| K. Deployment / infrastructure | workflowهای Pages و Cloudflare موجودند؛ secrets، DNS/TLS، D1 و deploy در حساب زنده بررسی نشدند. |
| L. UX / accessibility | Chromium responsive و تست‌های keyboard/model picker موجودند؛ axe، screen reader و آزمون دستی کامل دسترس‌پذیری اجرا نشد. |
| M. Testing / reliability | frontend 222/222 و backend 5/5؛ هشدارهای قبلی React `act()` در test stderr باقی‌اند ولی شکست تست نیستند. |
| N. Logging / observability | مدیریت خطا و محدودسازی پیام وجود دارد؛ tracing، metrics، audit trail و alert عملیاتی کامل نیستند. |
| O. Business logic / requirements | حساب/workspace و provider key به‌ازای فرد جدا هستند؛ API key فقط توسط خود کاربر وارد می‌شود و کلیدها در workspace sync نیستند. |

## ریسک‌های باقی‌مانده و اقدام‌های لازم پیش از مقیاس Production

1. **P2 — رشد داده و retention:** jobهای terminal، promptها و resultها در JSON/D1 باقی می‌مانند و برای history نگه‌داری می‌شوند؛ Node اکنون فقط تعداد pending را محدود می‌کند. پاک‌سازی خودکار اضافه نشد تا سابقهٔ کاربر بدون سیاست retention/اجازه حذف نشود. سیاست مدت نگه‌داری، export/backup و cleanup صریح طراحی شود.
2. **P2 — محرمانگی محتوای job/workspace:** کلید API در Node و Cloudflare encrypt می‌شود، اما prompt/result و workspace JSON در storage متن‌خوانا هستند (به‌جز رمزگذاری at-rest خود ارائه‌دهندهٔ سرویس). دسترسی اپراتور/storage و backup را محدود کنید؛ در صورت نیاز encryption-at-rest سطح برنامه با مدیریت/چرخش کلید طراحی شود.
3. **P2 — Cloudflare DNS egress:** Worker IP-literal و hostnameهای local را رد می‌کند، اما کد Worker نمی‌تواند DNS پاسخ hostname دلخواه را مانند Node pin کند؛ مقصد private از راه DNS دلخواه در Worker با تست زنده ارزیابی نشد. برای محیطی با egress حساس، custom endpoint را محدودتر کنید یا سیاست egress/proxy قابل‌راستی‌آزمایی داشته باشید.
4. **P2 — رسانه و yt-dlp:** `video-tools.mjs` برای URL دانلود DNS را بررسی می‌کند اما `yt-dlp` خودش اتصال/redirect را انجام می‌دهد و pin شبکه‌ای مشابه Node job runner ندارد. این MCP با operator token محافظت می‌شود، ولی برای agentهای غیرقابل‌اعتماد باید محدودسازی egress جداگانه اعمال شود.
5. **P2 — backend Node single-process:** `accounts.json` و `jobs.json` snapshotهای JSON هستند؛ چند replica با یک volume امن نیست و رشد history هزینهٔ بازنویسی/حافظه را افزایش می‌دهد. برای بار چندکاربرهٔ پایدار، DB تراکنشی و queue توزیع‌شده لازم است.
6. **P3 — Observability:** شناسهٔ درخواست، metricهای rate-limit/queue، هشدار ظرفیت/خطا و runbook بازیابی کامل نیستند.
7. **P3 — پوشش عملیاتی:** Docker، image scanning، provider واقعی، D1/Queue واقعی، restoration/backup drill و آزمون دسترس‌پذیری تخصصی هنوز اجرا نشده‌اند.

## ارزیابی نهایی

پس از اصلاح، سطح ریسک **برای استفادهٔ آزمایشی/کنترل‌شده کاهش یافته** و شاخص‌های build، تست، dependency audit و responsive موفق‌اند. برای سرویس عمومی Production، مهم‌ترین پیش‌شرط‌ها نگه‌داری/رمزگذاری دادهٔ حساس، کنترل egress در Cloudflare و media downloader، DB/queue مقیاس‌پذیر، rate-limit آگاه از proxy، observability، backup/restore drill و آزمون روی زیرساخت واقعی هستند. هیچ نتیجه‌ای دربارهٔ دسترس‌پذیری واقعی Cloudflare یا سرویس‌های بیرونی از روی تست‌های محلی ادعا نمی‌شود.
