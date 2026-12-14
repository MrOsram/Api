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

Cloudflare: Worker → D1 (حساب‌ها و دادهٔ workspace/job رمز‌شده) + Queue + static assets
Node: HTTP server → AccountStore و jobs.json رمز‌شده روی دیسک؛ قفل تک‌نمونه‌ای و queue درون‌حافظه‌ای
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
- `apps/nexus/backend/server.mjs`, `accounts.mjs`: رمزگذاری workspace، prompt/result و کلیدهای job، چرخش امن کلید به secret file خارج از DATA_DIR با migration دادهٔ legacy، قفل انحصاری DATA_DIR، حذف صریح jobهای terminal توسط مالک، محدودسازی تعداد کارهای pending، CORS و بازیابی persistence.
- `apps/nexus/backend/cloudflare/worker.mjs`: رمزگذاری workspace/prompt/result/key در D1 و مهاجرت legacy روی دسترسی، host allowlist دقیق برای providerهای Cloudflare، CORS fail-closed، رد localhost/IP-literal، پاسخ محدود، و حذف صریح jobهای terminal.
- تست‌های backend به‌روزرسانی شدند؛ `package.json` اکنون تست شبکهٔ provider و چرخش کلید را هم در `test:backend` اجرا می‌کند.
- `.env.example`، Compose، Wrangler و راهنمای backend با تنظیمات امن جدید همگام شدند؛ yt-dlp download به‌طور پیش‌فرض غیرفعال است و فقط با opt-in و کنترل egress فعال می‌شود.
- `Dockerfile.backend` نیز فایل ماژول شبکهٔ جدید را داخل image کپی می‌کند.

تغییر schema یا migration جدید D1 ایجاد نشد؛ هیچ دیتابیس Production یا کلید واقعی لمس نشد.

## نتایج اعتبارسنجی

- `npm test`: **۲۳ فایل تست، ۲۳۲ تست موفق** (پس از همگام‌سازی با شش commit جدید main).
- `npm run test:backend`: **۶ تست موفق**؛ شامل Node، Worker با MemoryD1، چرخش کلید و کنترل‌های شبکهٔ خروجی.
- `npm run build`: موفق؛ Vite build و TypeScript `tsc --noEmit` از مسیر build اجرا شدند.
- `npm audit --prefix apps/nexus --audit-level=moderate`: **۰ آسیب‌پذیری**.
- `npm --prefix apps/nexus run i18n:check`: پوشش فارسی کامل (۹۶۳ کلید استفاده‌شده از ۱۱۹۳ کلید دیکشنری در نسخهٔ نهایی).
- `git diff --check` و `node --check` برای ماژول‌های backend: موفق.
- Chromium: هر ۱۶ view در 1440px و 390px باز شد؛ عرض سند در تمام viewها برابر viewport بود و `pageerror` ثبت نشد. سه صفحهٔ فارسی RTL موبایل نیز عرض 390px داشتند و سرریز افقی نداشتند.
- محدودیت‌ها: Chromium sweep پیش از sync نهایی با ۱۰ commit جدید main اجرا شد و بعد از آن تکرار نشد. در همان sweep درخواست فونت خارجی fail شد و دو درخواست `/health` در حالت Vite-only 404 شدند؛ در هر دو مورد fallback اپ کار کرد. Docker، اجرای media binaries، API واقعی provider، D1/Queue زنده و deploy واقعی در این ممیزی اجرا نشدند. آزمون cross-device واقعی به backend زنده انجام نشد.
- lint script/config در repository تعریف نشده است؛ lint مستقل اجرا نشد. Typecheck از build اجرا شد.
- Build موفق شد، اما Rollup دو هشدار دربارهٔ annotationهای `@__PURE__` داخل فایل‌های Zod چاپ کرد؛ تست‌های React نیز هشدارهای قبلی `act()` داشتند. هیچ‌کدام موجب شکست build یا suite نشدند.

## ۱۵ بُعد بررسی‌شده

| بُعد | نتیجه و شواهد |
|---|---|
| A. Functional / logic | مسیرهای اصلی account، workspace، job و provider validation با backend tests؛ ۲۳۲ تست فرانت‌اند. |
| B. Frontend / UI | Chromium روی ۱۶ view دسکتاپ/موبایل و RTL منتخب؛ بدون overflow افقی یا page exception. |
| C. Backend / API | auth، CORS، status، input bounds، key isolation، endpoint checks و job persistence پوشش تست دارند. |
| D. Database / integrity | optimistic version conflict، جداسازی account و رمزگذاری/migration داده در تست‌ها؛ D1 واقعی و migrationهای زنده بررسی نشدند. |
| E. State / data flow | backendSync دارای تست autosave و جلوگیری از overwrite در conflict؛ secrets از snapshot workspace حذف می‌شوند. |
| F. Security | advisory dependency رفع شد؛ redirect/SSRF در Node، egress host allowlist در Worker، محتوای ذخیره‌شده و کلیدهای pending رمز شدند، CORS سخت‌گیر شد و دانلود yt-dlp پیش‌فرض خاموش شد. باقی‌مانده‌ها پایین‌تر آمده‌اند. |
| G. Performance | سقف پیام/بافت و workspace حذف شد (فقط محافظ انتقال 64 MiB در Node و 32 MiB در Worker)، پاسخ provider تا 64 MiB در Node و 16 MiB در Worker، اسنپ‌شات بزرگ D1 به‌صورت chunk رمزنگاری‌شده، pending job پیش‌فرض 1000؛ profiling CPU/RAM/latency انجام نشده است. |
| H. Architecture / quality | تفکیک `core`, `state`, `ui`, `views` قابل‌تشخیص است؛ Node JSON store با lock تک‌processی ایمن‌تر شده اما بازنویسی کامل snapshot همچنان محدودیت مقیاس است. |
| I. Dependency / compatibility | `npm audit` صفر؛ نسخهٔ Node حاضر 22.22.3؛ سازگاری Node 20/مجموعهٔ مرورگرها در ماتریس CI اجرا نشد. |
| J. Build / runtime | root production site build و TypeScript check موفق؛ Docker runtime ساخته نشد. |
| K. Deployment / infrastructure | workflowهای Pages و Cloudflare موجودند؛ secrets، DNS/TLS، D1 و deploy در حساب زنده بررسی نشدند. |
| L. UX / accessibility | Chromium responsive و تست‌های keyboard/model picker موجودند؛ axe، screen reader و آزمون دستی کامل دسترس‌پذیری اجرا نشد. |
| M. Testing / reliability | frontend 232/232 و backend 6/6؛ هشدارهای قبلی React `act()` در test stderr باقی‌اند ولی شکست تست نیستند. |
| N. Logging / observability | مدیریت خطا و محدودسازی پیام وجود دارد؛ tracing، metrics، audit trail و alert عملیاتی کامل نیستند. |
| O. Business logic / requirements | حساب/workspace و provider key به‌ازای فرد جدا هستند؛ API key فقط توسط خود کاربر وارد می‌شود و کلیدها در workspace sync نیستند. |

## ریسک‌های باقی‌مانده و اقدام‌های لازم پیش از مقیاس Production

1. **P2 — retention و اختیار حذف:** حذف jobهای `completed`، `failed` و `cancelled` اکنون با `DELETE /v1/jobs/:id` فقط برای مالک همان حساب (یا operator مجاز) ممکن است؛ دادهٔ job تا زمان این درخواست باقی می‌ماند. پاک‌سازی زمان‌بندی‌شده اضافه نشد چون مدت نگه‌داری و حذف خودکار دادهٔ کاربر تصمیم مخرب و سیاست‌محور است. پیش از استفادهٔ عمومی باید retention period را تعیین و سپس با مجوز صریح اعمال کرد. هیچ دادهٔ production در این تغییر حذف نشده است.
2. **P2 — کلید رمزگذاری در Node:** workspace، prompt، نتیجه و provider key در Node با AES-GCM رمز می‌شوند. `AROMAN_ENCRYPTION_KEY_FILE` اکنون امکان انتقال امن و re-encryption خودکار به secret file خارج از `DATA_DIR` را فراهم می‌کند و با تست چرخش بدون از دست‌رفتن داده بررسی شد. تا زمانی که operator این گزینه را پیکربندی نکند، پیش‌فرض `encryption.key` کنار snapshotها می‌ماند و compromise کل volume می‌تواند هر دو را افشا کند. Cloudflare کلید را به‌صورت secret خارج از D1 دریافت می‌کند؛ نگه‌داری، rotation و recovery آن همچنان نیازمند رویهٔ عملیاتی امن است.
3. **P2 — Cloudflare DNS egress:** provider endpointهای Worker باید hostname دقیقاً مجازشده در `PROVIDER_HOST_ALLOWLIST` داشته باشند؛ redirectها رد می‌شوند. این محدودسازی جلوی hostهای دلخواه را می‌گیرد، اما Worker همچنان DNS pinning مشابه Node ندارد. برای threat model با DNS کاملاً خصمانه، یک egress proxy/policy مستقل و آزمون‌شده لازم است؛ تست شبکهٔ واقعی در این نوبت انجام نشد.
4. **P2 — yt-dlp egress:** `video_download` در Compose به‌طور پیش‌فرض غیرفعال است و فقط با `ENABLE_VIDEO_DOWNLOADS=true` فعال می‌شود. فعال‌سازی باید پس از اعمال firewall خروجی در سطح host/container انجام شود؛ بررسی DNS کد جایگزین pin کردن همهٔ اتصال‌ها/redirectهای yt-dlp نیست. این محیط Docker یا ابزار رسانه را اجرا نکرد.
5. **P2 — مقیاس backend Node:** قفل انحصاری `.aroman-backend.lock` از اجرای دو process روی یک `DATA_DIR` مشترک جلوگیری می‌کند و در قفل stale fail-closed است. خود store همچنان JSON تک‌پردازه است؛ برای افقی‌سازی باید به DB تراکنشی و queue توزیع‌شده مهاجرت کرد. پس از crash سخت، operator باید قبل از حذف قفل stale مطمئن شود process دیگری فعال نیست.
6. **P3 — Observability:** محدودسازی خطا و لاگ‌های موجود حفظ شده‌اند، اما metrics/alert عملیاتی، trace id سراسری، audit trail و runbook کامل هنوز پیاده‌سازی/آزموده نشده‌اند.
7. **P3 — آزمون Production:** تست D1/Queue زنده، egress firewall، Docker image، backup/restore، provider واقعی و ممیزی دسترس‌پذیری حرفه‌ای اجرا نشده‌اند. این‌ها به منابع و مجوزهای زیرساخت زنده نیاز دارند؛ هیچ deploy یا تغییر دادهٔ production انجام نشده است.

## ارزیابی نهایی

پس از اصلاح، ذخیره‌سازی محتوای workspace/job رمز‌شده شده، حذف دادهٔ terminal به درخواست مالک ممکن است، مقصدهای Cloudflare محدود به hostnameهای تاییدشده‌اند، دانلود yt-dlp opt-in شده و اجرای چند Node process روی یک volume قفل می‌شود. برای Production همچنان retention خودکار نیاز به سیاست/مجوز دارد؛ جداسازی کلید Node از volume، egress proxy برای DNS خصمانه، storage توزیع‌شده، observability، backup/restore drill و اعتبارسنجی روی زیرساخت واقعی نیز باقی‌اند. هیچ نتیجه‌ای دربارهٔ دسترس‌پذیری واقعی Cloudflare یا سرویس‌های بیرونی از روی تست‌های محلی ادعا نمی‌شود.

---

## تکمیل ممیزی شاخهٔ جاری پس از به‌روزرسانی main

**شاخهٔ جاری:** `arena/36b028e4-api`; ممیزی این بخش بر HEAD `f4fe623` و merge آن با main تا ۱۴ دسامبر ۲۰۲۶ انجام شد. این addendum نتایج قدیمی بالا را در جایی که نسخه/تعداد تست متفاوت است، به‌روزرسانی می‌کند.

### یافتهٔ قطعی جدید: خطای typecheck مسدودکنندهٔ deploy (P1 برای CI)

در run شمارهٔ `49299587941` روی `f4fe623`، workflow `Deploy Aroman to Cloudflare Worker` قبل از اجرای تست‌ها و deploy در مرحلهٔ `Typecheck frontend` شکست خورد. اجرای محلی همان فرمان CI (`npx tsc -p tsconfig.json --noEmit`) چهار خطای TS2741 در `apps/nexus/src/core/__tests__/tools.test.ts` نشان داد: چهار fixture که با `blankAgent()` ساخته شده بودند، `createdAt` لازم از نوع `Agent` را نداشتند. علت ریشه‌ای این بود که `blankAgent()` نوع template بدون فیلدهای شناسه/زمان ایجاد برمی‌گرداند، اما fixture آن را مستقیماً به Agent کامل گسترش می‌داد.

**اصلاح کوچک:** در چهار fixture تست، `createdAt: 0` اضافه شد؛ منطق محصول یا دادهٔ کاربر عوض نشد. پس از اصلاح، همان `tsc --noEmit` محلی موفق شد. در لحظهٔ نوشتن اولیهٔ این addendum نتیجهٔ CI هنوز در دسترس نبود؛ نتیجهٔ نهایی پس از merge در بخش «نتیجهٔ نهایی پس از merge» ثبت شده است. خطای قبل از اصلاح واقعاً با شواهد بازتولید شد.

### بررسی Chat، responsive و گزارش «Jam Play»

- مرور کد Chat/Composer/App/CSS و تست responsive انجام شد. تغییرات main در Composer برای موبایل، دکمهٔ ارسال/توقف را کنار کنترل‌ها قرار می‌دهد و انتخاب Mode/Reasoning را در عرض کم انعطاف‌پذیر می‌کند.
- تست responsive پروژه `src/__tests__/phone.test.tsx` در suite محلی اجرا شد و موفق بود؛ این تست شبیه‌سازی DOM است، نه مشاهدهٔ Chromium واقعی.
- اسکرین‌شات پیوست فقط صفحهٔ Chat خالی روی دامنهٔ `workers.dev`، وضعیت بدون repository و UI قابل‌مشاهده را اثبات می‌کند؛ از آن نمی‌توان علت یا سلامت API، deployment SHA یا حذف/باقی‌ماندن برنامهٔ دیگری را نتیجه گرفت.
- جست‌وجوی case-insensitive در سورس قابل‌مشاهده برای `jam play` و `jamplay` هیچ match نداشت. نتیجه فقط دربارهٔ همین checkout است، نه cache مرورگر، artifact منتشرشده، حساب Cloudflare، deploymentهای قدیمی یا دامنه‌ای دیگر. حذف deployment، purge cache یا دست‌کاری production انجام نشد. برای ردیابی قطعی نسخهٔ «Jam Play» لازم است URL دقیق یا نام Worker/سرویس موردنظر مشخص باشد.
- Chromium و Playwright در محیط این اجرا موجود نبودند؛ بنابراین مرور تصویری/تعامل زنده با Chromium در این مرحله انجام نشد. مرور قبلی ثبت‌شده در بالا مربوط به commit قدیمی‌تر بود و به‌عنوان نتیجهٔ این شاخه/نسخهٔ جدید شمرده نمی‌شود.

### اعتبارسنجی تازهٔ محلی

| بررسی | نتیجه |
|---|---|
| `npx tsc -p tsconfig.json --noEmit` (پس از اصلاح) | موفق |
| `npm test -- --run` در `apps/nexus` | **۲۳ فایل، ۲۴۳ تست موفق**؛ suite شامل responsive test است. هشدارهای React `act()` و `overlapping act()` در stderr دیده شدند ولی exit code موفق بود. |
| `npm run test:backend` | **۶ تست موفق، صفر ناموفق**. |
| `npm run build` در ریشه | موفق؛ static site ساخته شد. Rollup دو warning دربارهٔ annotationهای PURE در dependency Zod چاپ کرد. |
| `npm run i18n:check --prefix apps/nexus` | موفق؛ ۹۷۰ کلید مورد استفاده، دیکشنری ۱۲۰۴ کلید، پوشش فارسی کامل. |
| `npm audit --prefix apps/nexus --audit-level=moderate` | موفق؛ صفر آسیب‌پذیری. |
| `git diff --check` | موفق. |
| جست‌وجوی `jam ?play|jamplay` در سورس | بدون match. |

Build و تست‌های محلی provider واقعی، axe/screen reader یا مرور با Chromium را پوشش نمی‌دهند. نتیجهٔ D1/deploy زنده پس از merge در بخش زیر آمده است.

### وضعیت و نتیجهٔ نهایی پس از merge

PR [#75](https://github.com/MrOsram/Api/pull/75) با merge commit `21e8532ee2f72123315674789316561861915458` در ۱۴ دسامبر ۲۰۲۶ ادغام شد. GitHub Actions run [49301220829](https://github.com/MrOsram/Api/actions/runs/49301220829) با conclusion=`success` تمام مراحل را با موفقیت گذراند: typecheck، translation check، تست‌های frontend/backend، build، آماده‌سازی deployment، **اعمال D1 migrations روی remote** و **deploy Worker و frontend assets**. بنابراین این merge واقعاً deployment را trigger کرد؛ برخلاف برداشت اولیهٔ پیش از نتیجهٔ workflow. هیچ migration جدیدی در تغییر ممیزی اضافه نشده بود، اما اجرای مرحلهٔ remote migration و deploy توسط workflow تأیید شده است.

این نتیجه فقط موفقیت workflow و پذیرش دستور deploy را اثبات می‌کند؛ Chromium smoke test روی URL زنده، مشاهدهٔ نسخهٔ نهایی از browser، تست provider واقعی و اثبات حذف هر artifact قدیمی را انجام‌شده فرض نمی‌کنیم. GitHub Actions یک warning غیرمسدودکننده دربارهٔ انتقال actionهای `checkout@v4` و `setup-node@v4` از Node.js 20 به Node.js 24 نیز ثبت کرد.

PR #75 تغییر کد را merge کرد؛ تغییر گزارش حاضر فقط برای ثبت دقیق نتیجهٔ پس از deploy است.

---

## اصلاح رابط چت موبایل و تست ارسال واقعی در UI (۱۴ دسامبر ۲۰۲۶)

بر اساس اسکرین‌شات و بازبینی DOM/CSS:

- **نوار بنفش دور متن:** علت مستقیم، selector سراسری `:focus-visible` بود که outline دوپیکسلی با offset را روی textarea چت نیز اعمال می‌کرد؛ در کنار حالت `:focus-within` جعبهٔ Composer، ظاهر دو-حلقه‌ای و بیش‌ازحد برجسته می‌ساخت. برای textarea داخل Composer outline حذف شد و نشانگر focus خود container به border/shadow ظریف‌تری تبدیل شد؛ نشانگر focus عمومی برای سایر اجزای صفحه دست‌نخورده ماند.
- **کادر/کنترل‌های فشرده:** پهنای اختصاص‌یافته به دو select موبایل تنظیم شد و متن حالت پیش‌فرض Reasoning از «Reasoning: default» به «Reasoning» کوتاه شد تا در عرض موبایل قطع نشود؛ `aria-label` آن همچنان Reasoning است و گزینه‌های effort برای انتخاب باقی‌اند.
- **ارسال Chat:** تست UI جدید در `app.e2e.test.tsx` متن را در textarea واقعی می‌نویسد، دکمهٔ Send را کلیک می‌کند و پیام کاربر و پاسخ mock‌شده را از transcript بررسی می‌کند. این مسیر UI را در برابر provider mock تأیید می‌کند؛ اتصال provider واقعی و API key کاربر از screenshot قابل بازتولید/تأیید نبود.
- تست responsive یک regression check برای outline Composer نیز دارد.

### تست‌های این اصلاح

- `npx tsc -p tsconfig.json --noEmit`: موفق.
- `npm test -- --run`: **۲۳ فایل و ۲۴۷ تست موفق**؛ شامل تست جدید ارسال از UI.
- `npm run build`: موفق؛ دو هشدار Rollup دربارهٔ annotationهای PURE در dependency Zod همچنان وجود دارند.
- `npm run i18n:check --prefix apps/nexus`: پوشش فارسی کامل (۹۷۲ کلید استفاده‌شده از ۱۲۱۲ کلید دیکشنری).
- `git diff --check`: موفق.
- Chromium در محیط موجود نیست؛ رفتار focus/چیدمان پس از اصلاح با screenshot تازهٔ Chromium بررسی نشده است.

اصلاحات UI در PR [#78](https://github.com/MrOsram/Api/pull/78) در ۱۴ دسامبر ۲۰۲۶ ادغام شدند (merge commit `2d892ee8dd9cc9db26721681d190477ab81e0112`). اجرای [GitHub Actions #49302881517](https://github.com/MrOsram/Api/actions/runs/49302881517) موفق بود و typecheck، suiteها، build، مرحلهٔ D1 migration و deploy Worker/frontend را گذراند. این تأیید workflow است، نه تست تعاملی زنده در مرورگر؛ پس نمایش واقعی روی گوشی و پیکربندی کلید/provider کاربر از این محیط تأیید نشده است.

## پیگیری خطای «Backend returned HTTP 404»

جست‌وجوی literal خطا نشان داد این پیام فقط از `PersonalAccountCard.callApi` و `state/backendSync.api` می‌آید؛ این‌ها درخواست‌های حساب/فضای‌کار مثل `/v1/auth/session` و `/v1/workspace` هستند. فراخوانی مدل چت مستقیم از مرورگر به endpoint ارائه‌دهنده انجام می‌شود، پس این خطای مشخص نشان‌دهندهٔ 404 در مسیر backend حساب/همگام‌سازی است، نه اثبات خرابی chat-send. منبع محتمل، نشانی Backend URL ذخیره‌شدهٔ قدیمی/اشتباه، مسیر اضافه مثل `/health` یا `/v1/...` در انتهای آن، یا میزبان frontend-only است. تنظیم Worker در repository از ریشهٔ `https://aroman.altiora-ir.workers.dev` و مسیرهای API ریشه‌ای استفاده می‌کند.

اصلاح تشخیصی: 404 حالا مسیر API ناموفق و راهنمای «Backend URL باید ریشه باشد» را نشان می‌دهد؛ خطای 404 یا شبکه دیگر باعث حذف خودکار session token نمی‌شود (فقط پاسخ 401 آن را منقضی می‌کند). راهنمای نشانی ریشه در فیلد Backend URL اضافه شد. تست regression با URL اشتباه ثابت می‌کند که مسیر `/v1/auth/session` در پیام خطا مشخص و token حفظ می‌شود. این تغییر خطای پیکربندی را شفاف می‌کند؛ بدون دیدن مقدار URL ذخیره‌شده نمی‌توان ادعا کرد endpoint خاص کاربر را به‌طور قطعی پیدا یا اصلاح کرده‌ایم.

پس از این اصلاح: frontend **۲۴ فایل/۲۵۰ تست** موفق؛ backend **۶ تست** موفق؛ TypeScript، build و پوشش فارسی موفق. Rollup دو warning پیشین Zod و هشدارهای React `act()` در suite باقی‌اند. هیچ اتصال با کلید واقعی یا تست Chromium انجام نشد.

PR [#80](https://github.com/MrOsram/Api/pull/80) ادغام شد. اجرای اولیهٔ [#49304378128](https://github.com/MrOsram/Api/actions/runs/49304378128) پس از مراحل validation و D1 به‌دلیل رقابت با push بعدی لغو شد؛ سپس اجرای [#49304817433](https://github.com/MrOsram/Api/actions/runs/49304817433) روی main جدیدتر (شامل PR #80) همهٔ مراحل از جمله deploy Worker/frontend را با موفقیت گذراند. این deployment خطای 404 را diagnostically روشن می‌کند، اما URL ذخیره‌شدهٔ خاص کاربر را بدون مشاهدهٔ آن خودکار تصحیح نمی‌کند.

## دیباگ فنی تکمیلی بک‌اند (۱۴ دسامبر ۲۰۲۶)

اصلاحات انجام‌شده (همه با `npm run test:backend` تأیید شدند: ۶ تست موفق):

- **CORS (مهم):** `server.mjs` متد `PUT` را در `access-control-allow-methods` نداشت؛ در استقرار Node با فرانت‌اند روی origin دیگر، preflight مربوط به `PUT /v1/workspace` و `PUT /v1/account/providers/*` رد می‌شد (Worker این مشکل را نداشت). اصلاح شد و تست دارد.
- **حذف Provider:** `deleteProvider` ناهمزمان است ولی بدون `await` در شرط استفاده می‌شد؛ Promise همیشه truthy بود، پس حذف provider ناموجود هم ۲۰۰ برمی‌گرداند و خطای ذخیره‌سازی نادیده می‌ماند. اکنون `await` می‌شود و ۴۰۴ درست برمی‌گردد (تست اضافه شد).
- **خواندن بدنهٔ درخواست:** رشته‌سازی chunkها با `raw += chunk` می‌توانست کاراکترهای چندبایتی (فارسی) را در مرز chunk خراب کند و هر بار `Buffer.byteLength` کل رشته را می‌شمرد (O(n²)). اکنون Bufferها جمع و یک‌بار decode می‌شوند.
- **scrypt همزمان:** `scryptSync` حلقهٔ رویداد را هنگام login/register مسدود می‌کرد. به `scrypt` ناهمزمان با همان پارامترها (هش‌های موجود سازگارند) تغییر یافت و برای جلوگیری از ثبت‌نام تکراری همزمان، یکتایی ایمیل پس از هش دوباره بررسی می‌شود.
- **Sessionها:** تعداد sessionهای فعال هر حساب به ۲۰ محدود شد تا با loginهای مکرر بی‌نهایت رشد نکند.
- **Rate limit پشت proxy:** با `TRUST_PROXY=true` از `X-Forwarded-For` استفاده می‌شود؛ قبلاً همهٔ کاربران پشت Caddy/nginx یک IP مشترک (IP پروکسی) داشتند.
- **انباشت Jobها:** jobهای پایان‌یافته پس از `JOB_RETENTION_HOURS` (پیش‌فرض ۱۶۸ ساعت) حذف می‌شوند.
- **مسیر `/mcp`:** تطبیق با `pathname` انجام می‌شود تا query string باعث ۴۰۴ نشود. **Shutdown:** پیش از خروج منتظر پایان نوشتن‌های در جریان می‌ماند.
- **CI:** `cancel-in-progress` در workflow دیپلوی Worker روی `false` تنظیم شد تا push بعدی وسط migration/deploy آن را نیمه‌کاره لغو نکند.

محدودیت: در این محیط نصب وابستگی‌های فرانت‌اند ممکن نبود، پس تست‌های Vitest/ساخت Vite اجرا نشدند (فقط تغییرات backend/CI اعمال شد و typecheck کامل باید در CI اجرا شود). تست backend برای `coarena.ai` به DNS واقعی نیاز دارد و بدون اینترنت با ۴۰۰ شکست می‌خورد.

## اصلاح خطای 503 میزبان MiaRouter (۱۴ دسامبر ۲۰۲۶)

**گزارش کاربر:** `server — 503: MiaRouter is temporarily unable to serve this request. Please try again shortly. (request id: 20261214161928357635347965124bdyGj1DS9p)`

**علت ریشه‌ای:** پاسخ 503 از خود درگاه MiaRouter آمده و متن آن بدون تغییر از `toApiError` عبور کرده بود. در کد اپلیکیشن چهار نقص باعث می‌شد این خطا بدون تلاش مجدد مؤثر یا جایگزینی مدل به کاربر برسد:

1. **Failover برای چت ساده هرگز اجرا نمی‌شد.** `chat.ts` در `converse(...)` هیچ `fallbackKey` نمی‌فرستاد و `ProviderConn.fallbackModel` (که در Providers قابل انتخاب است) هیچ مصرف‌کنندهٔ زمان اجرا نداشت. فقط `agent.fallbackModelKey` منتقل می‌شد. طبق مستندات خطاهای MiaRouter، راه‌حل توصیه‌شده برای 502/503 «انتخاب مدل سالم دیگر یا تلاش دوبارهٔ محدود» است.
2. **سقف retry ثابت بود.** چت `retries: 2` را ثابت می‌فرستاد و `callOnce` مقدار `Math.min(conn.retries, o.retries)` را می‌گرفت؛ پس تنظیم Retries ارائه‌دهنده بیش از ۲ اعمال نمی‌شد و مقدار کمتر از ۲ (خاموش‌کردن retry) در چت نادیده گرفته می‌شد.
3. **`withRetry` فقط 502/503/504 را دوباره تلاش می‌کرد** (نه 500/529) و فاصلهٔ انتظار ۰٫۶ و ۱٫۲ ثانیه‌ای برای قطعی گذرای درگاه کوتاه بود. `request_id` ساختاریافته نیز در `ApiError` حفظ نمی‌شد.
4. **job runner بک‌اند متن خطای ارائه‌دهنده را دور می‌ریخت.** `provider-network.mjs` بدنهٔ پاسخ غیر 2xx را پیش از خواندن نابود می‌کرد و `server.mjs` / `worker.mjs` فقط `Provider returned HTTP <status>.` را ثبت می‌کردند؛ retry نیز برای خطاهای دائمی 4xx انجام می‌شد.

**اصلاحات:**

- `src/core/providers/adapters.ts`: افزودن `requestId` به `ApiError` و `describeError`؛ استخراج request id از هدر (`x-request-id`/`request-id`/`x-amzn-requestid`)، فیلد JSON (`request_id`/`requestId`/`id`) یا متن پیام `(request id: …)` بدون تکرار آن در پیام؛ retry برای 500/502/503/504/529 پیش از دریافت پاسخ؛ backoff نمایی با jitter از ~۱ ثانیه و سقف ۱۵ ثانیه (Retry-After همچنان اولویت دارد و سقف ۳۰ ثانیه دارد)؛ عدم retry هنگام abort.
- `src/core/runtime.ts`: خواندن `fallbackModel` تنظیم‌شدهٔ ارائه‌دهنده به‌عنوان fallback پیش‌فرض وقتی فراخوان `fallbackKey` نداده است (با بررسی فعال بودن، کلید و تأیید policy ارائه‌دهندهٔ fallback)؛ هنگام شکست fallback نیز خطای اصلی و request id آن حفظ و خطای fallback به آن اضافه می‌شود؛ در حلقهٔ ابزار پس از failover روی همان مدل جایگزین می‌ماند و هشدار `Failed over to …` یک بار ثبت می‌شود؛ موفقیت/شکست واقعی فراخوانی‌ها وضعیت سلامت ارائه‌دهنده (`status`/`lastError`) را به‌روز می‌کند تا نشانگر FAILED در InstrumentStrip و برچسب Providers واقعی بماند (خطاهای `aborted`، `invalid_config`، `bad_request` و `not_found` وضعیت ارائه‌دهنده را تغییر نمی‌دهند).
- `src/core/deps.ts`, `src/state/store.ts`: افزودن `markProvider` به تزریق وابستگی‌ها که فقط وقتی وضعیت/آخرین خطا تغییر کند state را به‌روز می‌کند (بدون نوشتن اضافی در هر درخواست).
- `src/state/chat.ts`: حذف `retries: 2` ثابت تا تنظیم Retries ارائه‌دهنده (پیش‌فرض ۲) ملاک باشد؛ fallback از تنظیم ارائه‌دهنده به‌طور خودکار برای چت ساده و planner اعمال می‌شود.
- `backend/provider-network.mjs`: خواندن محدود حداکثر ۱۶ KiB از بدنهٔ پاسخ‌های 4xx/5xx (بدون دنبال‌کردن redirect و بدون تغییر رفتار 3xx) و برگرداندن هدرها؛ تابع مشترک `providerErrorMessage` که پیام خود ارائه‌دهنده و request id را نگه می‌دارد.
- `backend/server.mjs`, `backend/cloudflare/worker.mjs`: استفاده از `providerErrorMessage` در job runner؛ خطاهای 4xx غیرگذرا (به‌جز 408/409/429) دیگر تا ۳ بار در صف تکرار نمی‌شوند و خطاهای 5xx مانند 503 همچنان با تأخیر کوتاه retry می‌شوند؛ متن خطا و request id در `job.error` و پاسخ `GET /v1/jobs/:id` باقی می‌ماند.

**تست‌های جدید:** `core.test.ts` (حفظ پیام و request id در 503، استخراج از هدر/فیلد/متن بدون تکرار، retry برای 500/503/529، عدم retry برای 400/401/404، سقف backoff)؛ `failover.test.ts` (استفادهٔ خودکار از Fallback model ارائه‌دهنده، نادیده‌گرفتن fallback غیرفعال/بی‌کلید/بدون تأیید policy، حفظ خطای اصلی وقتی fallback هم شکست می‌خورد، ماندن روی مدل جایگزین در ادامهٔ حلقهٔ ابزار)؛ `provider-network.test.mjs` (بدنهٔ خطای درگاه، هدر request id، سقف ۱۶ KiB، متن ساده و Retry-After)؛ `worker.test.mjs` (retry صف برای 503 با پیام و request id در `job.error`، پاک‌شدن کلید پس از شکست نهایی، عدم retry برای 401).

**محدودیت:** درگاه MiaRouter از این محیط sandbox قابل اتصال مستقیم نبود (خطای TLS در curl)؛ رفتار با fetch شبیه‌سازی‌شده و سرور محلی تست شد، نه تماس واقعی با MiaRouter.

**اعتبارسنجی:** frontend **۲۷ فایل / ۲۶۷ تست موفق**؛ backend **۸ تست موفق**؛ `tsc --noEmit`، `i18n:check` (۹۶۴ کلید، پوشش کامل) و `npm run build` موفق.

## جایگزینی خودکار ارائه‌دهنده هنگام قطعی MiaRouter (۱۴ دسامبر ۲۰۲۶)

**گزارش دوم کاربر:** همان خطای `server — 503: MiaRouter is temporarily unable to serve this request…` ادامه داشت.

**بررسی:** استقرار درست بود (workflowهای Worker و Pages پس از merge موفق؛ `defaultFallbackKey` و failover در `origin/main` هست) و خطا از خود درگاه MiaRouter می‌آید. صفحهٔ قیمت‌گذاری MiaRouter در زمان بررسی هر ۱۰ مدل فهرست‌شده را **Down** نشان می‌داد؛ یعنی قطعی سمت ارائه‌دهنده است. اما اصلاح قبلی فقط وقتی کمک می‌کرد که کاربر از پیش **Fallback model** را در Providers انتخاب کرده باشد؛ اگر انتخاب نشده باشد (حالت پیش‌فرض) خطا عیناً برمی‌گشت، حتی اگر ارائه‌دهندهٔ سالم دیگری مثل Coarena پیکربندی شده باشد.

**اصلاحات:**

- `src/core/runtime.ts`: تابع `failoverCandidates(modelKey, fallbackKey, needsImg, est)` — اگر fallback انتخاب‌شدهٔ کاربر (پارامتر فراخوان یا Fallback model ارائه‌دهنده) وجود داشته باشد فقط همان بررسی و استفاده می‌شود؛ اگر هیچ fallbackی تنظیم نشده باشد و `settings.autoFallback` خاموش نباشد، حداکثر ۲ مدل chat قابل‌استفاده از **ارائه‌دهندهٔ دیگر** (نه همان درگاه خراب) با ترتیب: ارائه‌دهندهٔ بدون وضعیت `error`، مدل پیش‌فرض ارائه‌دهنده، ردهٔ بالاتر، کلید مدل انتخاب می‌شود. شرایط توانمندی (context window ≥ est×۱٫۲ و imageInput در صورت وجود تصویر) و فعال‌بودن/کلید/policy رعایت می‌شود. `callModel` روی همهٔ کاندیدها به‌ترتیب تلاش می‌کند، با خطای non-failover (۴xx درخواستی) روی fallback زود متوقف می‌شود، و اگر هیچ جایگزینی نبود یا همه شکست خوردند خطای اصلی و request id حفظ و به آن راهنمای دقیق (`No alternative model could take over…` یا فهرست fallbackهای شکست‌خورده) اضافه می‌شود. گزینهٔ `noFallback` به `CallOpts` اضافه شد تا «Test model» فقط مدل انتخاب‌شده را بسنجد.
- `src/state/actions.ts`: `testModel` با `noFallback: true` تا نتیجهٔ تست، سلامت مدل را با جواب مدل دیگری اشتباه نگیرد.
- `src/core/types.ts`, `src/state/store.ts`: افزودن `Settings.autoFallback` (پیش‌فرض `true`).
- `src/views/SettingsView.tsx`: کلید «جایگزینی خودکار ارائه‌دهنده» در بخش بهینه‌سازی توکن.
- `src/core/i18n.ts`: ترجمهٔ فارسی سه کلید جدید (پوشش کامل: ۹۹۸ کلید استفاده‌شده).
- `src/core/__tests__/failover.test.ts`: ۶ تست جدید — failover خودکار به ارائه‌دهندهٔ دیگر روی 503، هرگز ماندن روی همان ارائه‌دهندهٔ خراب، ترجیح ارائه‌دهندهٔ سالم/مدل پیش‌فرض، انحصاری‌بودن fallback انتخابی کاربر و احترام به خاموش‌کردن `autoFallback`، عدم failover با `noFallback` (Test model) و روی خطای ۴xx، و رد کردن مدل‌های نامناسب (بدون vision یا context کم).

**اعتبارسنجی:** frontend **۲۷ فایل / ۲۷۵ تست موفق**؛ backend **۹ تست موفق**؛ `tsc --noEmit`، `i18n:check` (۹۹۸ کلید، پوشش کامل) و `npm run build` موفق.

**راهنمای کاربر:** خطای 503 از MiaRouter است و مدل‌های آن در زمان بررسی همه Down بودند. برای عبور از آن: (۱) در **Providers** مدل chat را از ارائه‌دهندهٔ سالم دیگری انتخاب کنید یا (۲) **Fallback model** را روی مدل ارائه‌دهندهٔ دیگری بگذارید، یا (۳) با کلید «جایگزینی خودکار ارائه‌دهنده» (پیش‌فرض روشن) در Settings → Token optimisation، برنامه خودش روی ارائه‌دهندهٔ سالم دیگر امتحان می‌کند. برای پیگیری نزد پشتیبانی MiaRouter، `request id: 20261214161928357635347965124bdyGj1DS9p` را بدهید.

## اصلاح خطای 500 درگاه‌های سخت‌گیر در حالت JSON (۱۴ دسامبر ۲۰۲۶)

**گزارش کاربر:** `server - 500: 请求参数有误:开启 JSON 输出时,消息里必须 出现 json 这个词,请在提示词里写上json,或关闭 JSON 输…`

**علت ریشه‌ای:** در حالت خروجی JSON (`json: true` — برنامه‌ریز پژوهش و برنامه‌ریز خودکار ایجنت‌ها) برنامه `response_format: { type: "json_object" }` می‌فرستاد، اما پرامپت فقط «JSON» با حروف بزرگ داشت. بعضی درگاه‌ها (از جمله درگاه‌های چینی) وجود کلمهٔ دقیقاً `json` با حروف کوچک در پیام‌ها را الزامی می‌دانند و در غیر این صورت خطای 500 برمی‌گردانند. از طرف دیگر `classify()` هر 5xx را `server` می‌گرفت؛ پس این خطای «شکل درخواست» بی‌جهت retry می‌شد، ارائه‌دهنده را error علامت می‌زد و failover را فعال می‌کرد.

**اصلاحات:**

- `src/core/providers/adapters.ts`:
  - `REQUEST_VALIDATION_MESSAGE`: تشخیص پیام‌های «خطای اعتبارسنجی درخواست» (چینی/انگلیسی) در پاسخ‌های 5xx و دسته‌بندی آن‌ها به‌جای `server` به‌عنوان `bad_request` (بدون علامت‌زدن سلامت ارائه‌دهنده و بدون retry/failover بی‌فایده).
  - `withJsonMention()`: وقتی JSON mode فعال است و پرامپت کلمهٔ `json` را ندارد (مستقل از بزرگی/کوچکی حروف)، یک جملهٔ «Respond with a single valid json object and nothing else.» به system prompt (یا پیام آخر کاربر اگر system نباشد) اضافه می‌شود. اگر پرامپت از قبل `json` دارد دست نمی‌خورد.
  - `chat()`: اگر درگاه باز هم JSON mode را رد کرد (`JSON_WORD_REQUIRED`) یک‌بار بدون JSON mode دوباره تلاش می‌کند (پارسورها JSON داخل متن/کدبلاک را می‌پذیرند)؛ و اگر درگاه پارامتر اختیاری‌ای مثل `reasoning_effort`، `response_format` یا `stream_options` را با خطای `bad_request` رد کند، یک‌بار با حذف آن پرچم‌های اختیاری دوباره تلاش می‌کند.
- `src/core/research.ts` و `src/state/chat.ts`: پرامپت‌های برنامه‌ریز پژوهش و برنامه‌ریز خودکار ایجنت به‌صراحت `json` با حروف کوچک دارند.
- تست‌ها: در `core.test.ts` سه تست جدید — افزودن `json` به پرامپت فقط وقتی لازم است (بدون تغییر پرامپت دارای `json` و بدون افکت وقتی JSON mode خواسته نشده)، دسته‌بندی 500 اعتبارسنجی به‌عنوان `bad_request` و تلاش دوباره بدون JSON mode، و تلاش دوباره بدون پرچم‌های اختیاری (`reasoning_effort`).

**اعتبارسنجی:** frontend **۲۷ فایل / ۲۷۸ تست موفق**؛ backend ۹ تست موفق؛ `tsc --noEmit`، `i18n:check` (۹۹۸ کلید) و `npm run build` موفق.

## تعمیر بک‌اند پس از ادغام «اجرای سمت‌سرور ایجنت» (۱۴ دسامبر ۲۰۲۶)

PR جداگانه‌ای که روی main ادغام شد (`Complete server-side agent execution`) فایل `apps/nexus/backend/server.mjs` را خراب گذاشته بود: بلوک‌های مسیر `/v1/server/config` و `/health` همراه با `return` در سطح ماژول (خارج از هندلر HTTP) قرار گرفته بودند، تعریف `serverConfig`/`loadServerConfig` بعد از اولین استفاده آمده بود و دو regex با اسلش دوبار-escape شده (`SyntaxError: Invalid regular expression flags`) بودند. نتیجه: بک‌اند حتی parse نمی‌شد و استقرار Cloudflare Worker شکست می‌خورد.

**اصلاح:** تعریف `SERVER_CONFIG_FILE`/`serverConfig`/`loadServerConfig`/`persistServerConfig` به کنار سایر state ماژول منتقل شد و مسیر `/v1/server/config` (فقط با توکن سرویس) داخل هندلر `http.createServer` قرار گرفت؛ مسیر `/health` تکراری حذف شد (نسخهٔ داخل هندلر که تست‌ها انتظارش را دارند باقی است)؛ regexهای `/v1/runs/:id` و `/v1/server/config` اصلاح شدند. تست‌های بک‌اند دوباره ۹/۹ سبز شد.
