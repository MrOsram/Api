import type { Lang } from "./types";

/**
 * English strings are their own keys; only translations are listed here.
 * Missing keys fall back to English, so a gap degrades gracefully.
 *
 * Conventions
 *  - Persian uses the Persian comma «،» and the Arabic-Persian question mark «؟».
 *  - Product names (Aroman, Astra, GitHub, OpenAI…) and protocol names stay Latin.
 *  - Technical nouns that Persian practitioners use in English keep the Latin word
 *    with a Persian gloss the first time (e.g. «توکن» is used throughout, never "Token").
 */
const fa: Record<string, string> = {
  /* ---------------- shell & navigation ---------------- */
  Chat: "گفتگو",
 Agents: "ایجنت‌ها",
 "Agent Graph": "گراف ایجنت",
 Research: "پژوهش",

  Repository: "مخزن",
 Media: "رسانه",
 "Skills & Tools": "مهارت‌ها و ابزارها",
 Usage: "مصرف",
 Settings: "تنظیمات",

  Projects: "پروژه‌ها",
  Workspace: "فضای کار",
  Studio: "استودیو",
  System: "سیستم",
  Project: "پروژه",
 Main: "اصلی",
 "Skip to content": "پرش به محتوا",
 "Search (Ctrl+K)": "جستجو (Ctrl+K)",
 "Search chats": "جستجوی گفتگوها",
 "Search agents": "جستجوی ایجنت‌ها",

  "Search models…": "جستجوی مدل‌ها…",
 "Search code": "جستجوی کد",
 "Find in page": "جستجو در صفحه",
 "Find in page…": "جستجو در صفحه…",

  "Find text": "جستجوی متن",
 "Find node": "یافتن گره",
 "Find node…": "یافتن گره…",
 "Filter…": "پالایش…",

  "Filter files": "پالایش فایل‌ها",
 "Filter files…": "پالایش فایل‌ها…",
 "Filter models": "پالایش مدل‌ها",

  "Filter by role": "پالایش بر اساس نقش",
 "All categories": "همهٔ دسته‌ها",
 "All roles": "همهٔ نقش‌ها",

  "No match": "بدون نتیجه",
 "Ctrl K": "Ctrl K",
 "Ctrl Z": "Ctrl Z",


  
  /* ---------------- connections ---------------- */
  "A GitHub token is present from Settings but has not been verified. Connecting will replace it with a scoped, verified connection.": "یک توکن GitHub از تنظیمات وجود دارد اما تأیید نشده است. اتصال، آن را با یک اتصال تأییدشده و محدود به همین پروژه جایگزین می‌کند.",
  "A pre-filled token page is the closest a static app can get: same permission screen, no secret, no server.": "صفحهٔ توکنِ از پیش پرشده نزدیک‌ترین چیزی است که یک اپ ایستا می‌تواند داشته باشد: همان صفحهٔ مجوز، بدون کلید محرمانه و بدون سرور.",
  "A tiny OAuth relay: one serverless function holds the client secret, swaps the code for a token, and forwards requests. The UI for it already exists on this page — only that endpoint is missing.": "یک واسط کوچک OAuth: یک تابع بدون‌سرور که کلید محرمانه را نگه می‌دارد، کد را با توکن عوض می‌کند و درخواست‌ها را عبور می‌دهد. رابط کاربری‌اش همین‌جا آماده است — فقط همان نقطه‌پایان کم است.",
  "API requests per hour after connecting": "درخواست API در ساعت پس از اتصال",
  "Access level": "سطح دسترسی",
  "Accounts are per project and verified against GitHub before they are stored. One click grants the exact permissions.": "حساب‌ها مربوط به هر پروژه‌اند و پیش از ذخیره با GitHub تأیید می‌شوند. یک کلیک دقیقاً همان دسترسی‌های لازم را می‌دهد.",
  "Add PR permission": "افزودن دسترسی PR",
  "Agents get repo_search, repo_tree and repo_read_file for this project.": "ایجنت‌های این پروژه به repo_search، repo_tree و repo_read_file دسترسی می‌گیرند.",
  "Agents will be able to:": "ایجنت‌ها قادر خواهند بود:",
  "Also detach the repository?": "مخزن هم جدا شود؟",
  "An OAuth app exchanges the authorization code on a server using a client secret. A static page has no server, and GitHub's login endpoints send no CORS headers, so the exchange cannot happen in the browser. Shipping the client secret in the page would hand it to every visitor.": "اپ OAuth کد مجوز را روی سرور و با کلید محرمانه مبادله می‌کند. صفحهٔ ایستا سرور ندارد و نقطه‌پایان‌های ورود GitHub هدرهای CORS نمی‌فرستند؛ پس این مبادله در مرورگر ممکن نیست. گذاشتن کلید محرمانه در صفحه یعنی دادن آن به همهٔ بازدیدکنندگان.",
  "Approval stays": "تأییدها پابرجاست",
  "Attach": "اتصال",
  "Attach repository": "اتصال مخزن",
  "Back to one-click grant": "بازگشت به مجوز یک‌کلیکی",
  "Check access": "بررسی دسترسی",
  "Choose the repositories, press “Generate token”.": "مخزن‌ها را انتخاب کنید و «Generate token» را بزنید.",
  "Connect GitHub": "اتصال GitHub",
  "Connect GitHub to list private repositories. Public ones can be attached without an account from the Repository view.": "برای فهرست مخزن‌های خصوصی GitHub را وصل کنید. مخزن‌های عمومی را می‌توان بدون حساب از بخش مخزن اضافه کرد.",
  "Connect an account to use private repositories, higher rate limits and pull requests.": "برای استفاده از مخزن‌های خصوصی، سقف درخواست بالاتر و درخواست‌های Pull، یک حساب وصل کنید.",
  "Connected": "متصل شد",
  "Connected now as {account} — connecting again replaces the stored credential and keeps the repository.": "اکنون با {account} متصل است — اتصال دوباره اعتبار ذخیره‌شده را جایگزین می‌کند و مخزن را نگه می‌دارد.",
  "Connections": "اتصال‌ها",
  "Could not attach: {message}": "اتصال ممکن نشد: {message}",
  "Designed for CLIs: the code exchange endpoint still requires CORS, which GitHub does not send.": "برای ابزارهای خط فرمان ساخته شده: نقطه‌پایان مبادلهٔ کد هنوز CORS می‌خواهد که GitHub نمی‌فرستد.",
  "Details": "جزئیات",
  "Device flow": "جریان دستگاه",
  "Device login page": "صفحهٔ ورود دستگاه",
  "Disconnect": "قطع اتصال",
  "Done": "انجام شد",
  "Each tile says honestly whether a browser-only page can connect it. “Needs relay” ones stay listed with the reason — no button that fails halfway.": "هر کارت صادقانه می‌گوید آیا یک صفحهٔ فقط‌مرورگری می‌تواند آن را وصل کند. موارد «نیازمند واسط» با دلیلشان فهرست می‌شوند — نه دکمه‌ای که نیمه‌کاره شکست بخورد.",
  "GitHub": "GitHub",
  "GitHub answered {message}": "پاسخ GitHub: {message}",
  "GitHub connected": "GitHub وصل شد",
  "GitHub disconnected": "GitHub قطع شد",
  "GitHub verified the token for {account}.": "GitHub توکن را برای {account} تأیید کرد.",
  "GitHub's API allows browser calls (CORS *), so a credential you generate on GitHub works directly from this page. GitHub's own login endpoints do not allow them, which is why the grant is a pre-filled token page rather than a server-mediated sign-in. Every credential stays in this browser and every write still needs your approval.": "API گیت‌هاب فراخوانی از مرورگر را مجاز می‌کند (CORS *)، بنابراین اعتباری که در GitHub می‌سازید مستقیماً از همین صفحه کار می‌کند. نقطه‌پایان‌های ورود خود GitHub چنین اجازه‌ای نمی‌دهند و به همین دلیل مجوزدهی یک صفحهٔ توکنِ از پیش پرشده است، نه ورودِ با واسطهٔ سرور. هر اعتبار در همین مرورگر می‌ماند و هر نوشتن همچنان تأیید شما را می‌خواهد.",
  "Grant access on GitHub": "دادن دسترسی در GitHub",
  "How the one-click grant works (and why not OAuth)": "مجوز یک‌کلیکی چگونه کار می‌کند (و چرا OAuth نه)",
  "How this stays backend-free": "چگونه بدون بک‌اند می‌ماند",
  "I already have a token": "از قبل توکن دارم",
  "If you do operate a server": "اگر خودتان سرور دارید",
  "Load my repositories": "بارگذاری مخزن‌های من",
  "Manage": "مدیریت",
  "More services": "سرویس‌های بیشتر",
  "Never exported; excluded from workspace exports.": "هرگز برون‌بری نمی‌شود؛ از خروجی فضای کار کنار گذاشته می‌شود.",
  "No repository attached to this project yet — add one in Repository, or let a tool ask for it.": "هنوز مخزنی به این پروژه متصل نیست — از بخش مخزن یکی اضافه کنید یا اجازه دهید یک ابزار آن را بخواهد.",
  "Not connectable from this page": "از این صفحه قابل اتصال نیست",
  "OAuth Apps on GitHub": "اپ‌های OAuth در GitHub",
  "One-click here": "یک‌کلیک اینجا",
  "Open GitHub with the permissions already filled in.": "GitHub را با دسترسی‌های از پیش پرشده باز کنید.",
  "Open Repository": "باز کردن مخزن",
  "Paste": "چسباندن",
  "Paste the token GitHub shows you": "توکنی را که GitHub نشان می‌دهد بچسبانید",
  "Paste the token here — it is checked against GitHub before anything is saved.": "توکن را اینجا بچسبانید — پیش از هر ذخیره‌سازی با GitHub بررسی می‌شود.",
  "Patching asks for approval; the PR is opened only after you confirm.": "وصله‌گذاری تأیید می‌خواهد؛ Pull Request فقط پس از تأیید شما باز می‌شود.",
  "Private repos": "مخزن‌های خصوصی",
  "Re-check": "بررسی دوباره",
  "Read-only: no branch, commit or pull request can be created.": "فقط‌خواندنی: هیچ شاخه، کامیت یا Pull Requestی ساخته نمی‌شود.",
  "Register an OAuth app, enable device flow, and add one tiny endpoint that performs the code exchange. Then this dialog can show a real “Sign in” button — the account record, chips and approval gate already exist.": "یک اپ OAuth ثبت کنید، جریان دستگاه را فعال کنید و یک نقطه‌پایان کوچک برای مبادلهٔ کد اضافه کنید. آن وقت این پنجره می‌تواند یک دکمهٔ واقعی «ورود» نشان دهد — رکورد حساب، برچسب‌ها و دروازهٔ تأیید از قبل وجود دارند.",
  "Reopen the grant page": "بازگشایی صفحهٔ مجوز",
  "Repository access": "دسترسی به مخزن",
  "Repository actions still ask for your approval before any write.": "کارهای مخزن پیش از هر نوشتن همچنان تأیید شما را می‌خواهند.",
  "Repository attached": "مخزن متصل شد",
  "Repository attached — but this account cannot read it": "مخزن متصل شد — اما این حساب نمی‌تواند آن را بخواند",
  "Repository: add private repositories, browse, search, compare and index them.": "مخزن: افزودن مخزن‌های خصوصی، مرور، جستجو، مقایسه و نمایه‌سازی آن‌ها.",
  "Stored in this browser only (memory by default, encrypted vault if you enabled it).": "فقط در همین مرورگر ذخیره می‌شود (به‌طور پیش‌فرض در حافظه؛ اگر گاوصندوق را فعال کرده باشید، رمزنگاری‌شده).",
  "That does not look like a GitHub token. Copy the whole value shown after “Generate token”.": "این شبیه توکن GitHub نیست. کل مقدار نمایش‌داده‌شده پس از «Generate token» را کپی کنید.",
  "The account can read this repository": "این حساب می‌تواند این مخزن را بخواند",
  "This account cannot read that repository": "این حساب نمی‌تواند آن مخزن را بخواند",
  "Token is scoped to this project only. Never exported.": "توکن فقط به این پروژه محدود است. هرگز برون‌بری نمی‌شود.",
  "Use owner/name or a GitHub URL.": "از owner/name یا نشانی GitHub استفاده کنید.",
  "Verified": "تأییدشده در",
  "Verified accounts agents can use — per project, stored in this browser": "حساب‌های تأییدشده‌ای که ایجنت‌ها می‌توانند استفاده کنند — برای هر پروژه، ذخیره‌شده در همین مرورگر",
  "Verified · {account}": "تأیید شد · {account}",
  "Verify & connect": "تأیید و اتصال",
  "What this unlocks": "این اتصال چه چیزی را باز می‌کند",
  "What would make it possible": "چه چیزی آن را ممکن می‌کند",
  "Where it goes": "کجا ذخیره می‌شود",
  "Why not “Sign in with GitHub”?": "چرا «ورود با GitHub» نه؟",
  "Yes, detach": "بله، جدا شود",
  "checked against GitHub before saving": "پیش از ذخیره با GitHub بررسی می‌شود",
  "connected": "متصل",
  "every write still asks you first": "هر نوشتن همچنان اول از شما می‌پرسد",
  "needs relay": "نیازمند واسط",
  "no access": "بدون دسترسی",
  "not checked": "بررسی‌نشده",
  "not connected": "متصل نیست",
  "rate limit unavailable": "سقف درخواست در دسترس نیست",
  "read & PR": "خواندن و PR",
  "read access to only the repositories you pick on GitHub": "دسترسی خواندن فقط به مخزن‌هایی که در GitHub انتخاب می‌کنید",
  "read ✓": "خواندن ✓",
  "selected": "انتخاب‌شده",
  "stored — not verified": "ذخیره‌شده — تأییدنشده",
  "supported": "پشتیبانی‌شده",
  "the token is scoped to this project only.": "توکن فقط به همین پروژه محدود است.",
  "unrecognised format": "قالب ناشناخته",
  "write ✓": "نوشتن ✓",
  "“Sign in with GitHub” needs a backend — this is why": "«ورود با GitHub» به بک‌اند نیاز دارد — دلیلش این است",
  "fine-grained token": "توکن ریزدانه",
  "classic token": "توکن کلاسیک",
  "OAuth token": "توکن OAuth",
  "Read & open pull requests": "خواندن و باز کردن Pull Request",
  "Read repository contents. Every write stays impossible.": "خواندن محتوای مخزن. هر نوشتنی ناممکن می‌ماند.",
  "Adds one approved write: a branch and a PR for a patch you approve.": "یک نوشتنِ تأییدشده اضافه می‌کند: شاخه و PR برای وصله‌ای که تأیید می‌کنید.",
  "GitHub rejected this token (401 bad credentials). Copy it again from GitHub — it may be truncated, expired or revoked.": "GitHub این توکن را رد کرد (۴۰۱ اعتبارنامهٔ نامعتبر). دوباره از GitHub کپی کنید — شاید ناقص، منقضی یا لغو شده باشد.",
  "permissions verified per repository": "مجوزها برای هر مخزن به‌صورت جداگانه تأیید می‌شوند",
  "repository contents · read": "محتوای مخزن · خواندن",
  "repository contents · write": "محتوای مخزن · نوشتن",
  "pull requests · open": "درخواست‌های Pull · باز کردن",
  "write access · checked at each write": "دسترسی نوشتن · هنگام هر نوشتن بررسی می‌شود",

  "Manage connection": "مدیریت اتصال",
  "Verified accounts are created in Connections.": "حساب‌های تأییدشده در بخش «اتصال‌ها» ساخته می‌شوند.",

    "No account connected": "حسابی متصل نیست",

    "The credential is memory-only: it disappears on reload. Enable the encrypted vault in Settings to keep this connection.": "این اعتبار فقط در حافظه است و با بازبارگذاری از بین می‌رود. برای نگه‌داشتن این اتصال، گاوصندوق رمزنگاری‌شده را در تنظیمات فعال کنید.",
  "Encrypted into your vault and saved in this browser.": "در گاوصندوق شما رمزنگاری و در همین مرورگر ذخیره می‌شود.",
  "Kept in memory for this session — enable the encrypted vault in Settings to keep it after a reload.": "فقط در حافظهٔ همین نشست نگه داشته می‌شود — برای ماندن پس از بازبارگذاری، گاوصندوق رمزنگاری‌شده را در تنظیمات فعال کنید.",
  "This credential lives in memory only and disappears on reload. Enable the encrypted vault in Settings to keep the connection.": "این اعتبار فقط در حافظه است و با بازبارگذاری از بین می‌رود. برای نگه‌داشتن اتصال، گاوصندوق رمزنگاری‌شده را در تنظیمات فعال کنید.",
  "Access to {repo} is checked automatically.": "دسترسی به {repo} به‌صورت خودکار بررسی می‌شود.",

    "Keep secrets after reload": "نگه‌داشتن کلیدها پس از بازبارگذاری",
  "On: encrypted with your passphrase and stored in IndexedDB. Off: memory only — closing the tab deletes every key.": "روشن: با گذرواژهٔ شما رمزنگاری و در IndexedDB ذخیره می‌شود. خاموش: فقط حافظه — بستن برگه همهٔ کلیدها را پاک می‌کند.",

    "5,000 requests/hour instead of 60, and private repositories become readable.": "۵٬۰۰۰ درخواست در ساعت به‌جای ۶۰، و مخزن‌های خصوصی خواندنی می‌شوند.",
  "Access is verified at once — a repository the account cannot see is reported, not assumed.": "دسترسی همان لحظه بررسی می‌شود — مخزنی که حساب نمی‌بیند گزارش می‌شود، نه فرض.",
  "Account": "حساب",
  "After you connect, the agent can do the work itself.": "پس از اتصال، خود ایجنت کار را انجام می‌دهد.",
  "External accounts": "حساب‌های بیرونی",
  "Grant": "اعطا",
  "Live connection": "اتصال زنده",
  "Memory-only credential: it is gone after a reload.": "اعتبار فقط در حافظه: پس از بازبارگذاری از بین می‌رود.",
  "One verified credential per project. The agent reads code, searches it, proposes patches and opens pull requests — inside the limits you granted, never past them.": "برای هر پروژه یک اعتبار تأییدشده. ایجنت کد را می‌خواند، جستجو می‌کند، وصله پیشنهاد می‌دهد و Pull Request باز می‌کند — فقط در محدوده‌ای که اجازه داده‌اید و هرگز فراتر از آن.",
  "Only chunks relevant to a question are sent to a model — never the whole repository.": "فقط بخش‌های مرتبط با پرسش به مدل فرستاده می‌شود — هرگز کل مخزن.",
  "Open a pull request from an approved patch — the agent cannot merge.": "باز کردن Pull Request از وصلهٔ تأییدشده — ایجنت نمی‌تواند ادغام کند.",
  "Private": "خصوصی",
  "Pull requests": "درخواست‌های Pull",
  "Rate limit": "سقف درخواست",
  "Rate limit + identity": "سقف درخواست و هویت",
  "Read any file, tree and branch on the repositories you select.": "خواندن هر فایل، درخت و شاخه در مخزن‌هایی که انتخاب می‌کنید.",
  "Repository contents": "محتوای مخزن",
  "Scopes": "محدوده‌ها",
  "The file tree is fetched, then indexing keeps unchanged files in the local cache.": "درخت فایل‌ها واکشی می‌شود و نمایه‌سازی فایل‌های بدون تغییر را در کش محلی نگه می‌دارد.",
  "Token type": "نوع توکن",
  "What happens after you attach": "پس از اتصال چه می‌شود",
  "What the agent may do": "ایجنت چه کارهایی می‌تواند بکند",
  "account connected": "حساب متصل",
  "every write asks approval": "هر نوشتن تأیید می‌خواهد",
  "no account yet": "هنوز حسابی نیست",
  "not reported by fine-grained tokens": "توکن‌های ریزدانه آن را گزارش نمی‌کنند",
  "on every write": "روی هر نوشتن",
  "repositories you pick": "مخزن‌هایی که انتخاب می‌کنید",
  "requests left this hour": "درخواست باقی‌مانده در این ساعت",
  "requests per hour": "درخواست در ساعت",
  "talks straight to api.github.com": "مستقیم با api.github.com صحبت می‌کند",
  "verified before storing": "پیش از ذخیره تأیید می‌شود",

    /* ---------------- common actions ---------------- */
  Save: "ذخیره",
 Cancel: "لغو",
 Delete: "حذف",
 Edit: "ویرایش",
 Duplicate: "تکثیر",
 Add: "افزودن",
 Close: "بستن",

  Copy: "کپی",
 "Copy result": "کپی نتیجه",
 Copied: "کپی شد",
 Run: "اجرا",
 Open: "باز کردن",

  Discard: "دور ریختن",
 Restore: "بازگرداندن",
 Resume: "ادامه",
 Confirm: "تأیید",

  Download: "دانلود",
 Import: "ورودی",
 Export: "خروجی",
 "Export workspace": "خروجی فضای کار",
 "Export this project": "خروجی این پروژه",

  "Import file": "فایل ورودی",
 Regenerate: "تولید دوباره",
 Send: "ارسال",
 Stop: "توقف",
 "Not now": "اکنون نه",

  "Save key": "ذخیرهٔ کلید",
 Remove: "حذف",
 Review: "بازبینی",
 Compare: "مقایسه",
 Generate: "تولید",

  Try: "امتحان",
 "Zoom in": "بزرگ‌نمایی",
 "Zoom out": "کوچک‌نمایی",
 "Auto-layout": "چیدمان خودکار",

  "Add all to canvas": "افزودن همه به بوم",
 "Group selected": "گروه‌بندی انتخاب‌شده",
 "Duplicate selected": "تکثیر انتخاب‌شده",

  "Delete selected": "حذف انتخاب‌شده",
 "Add sub-agent to selected": "افزودن زیرایجنت به انتخاب‌شده",
 Ungroup: "حذف گروه",

  "Remove connection": "حذف اتصال",
 "Remove model": "حذف مدل",
 "Delete conversation": "حذف گفتگو",
 "Delete report": "حذف گزارش",
 "Delete all keys": "حذف همهٔ کلیدها",

  "Disable vault": "غیرفعال کردن گاوصندوق",
 "Erase everything": "پاک کردن همه‌چیز",
 "Cancel job": "لغو کار",

  "Cancel run": "لغو اجرا",
 Undo: "بازگرداندن",
 Redo: "ازنو",
 "Undo (Ctrl+Z)": "بازگرداندن (Ctrl+Z)",


  /* ---------------- settings & appearance ---------------- */
  Appearance: "ظاهر",
 Theme: "پوسته",
 Dark: "تیره",
 Light: "روشن",
 Language: "زبان",
 Accent: "رنگ تاکیدی",

  "Custom accent": "رنگ تاکیدی سفارشی",
 Density: "تراکم",
 "Font size": "اندازه قلم",
 Compact: "فشرده",
 Comfortable: "راحت",

  "Reduce motion": "کاهش حرکت",
 Enabled: "فعال",
 Enable: "فعال‌سازی",
 Disabled: "غیرفعال",
 On: "روشن",
 Off: "خاموش",

  English: "انگلیسی",
 Persian: "فارسی",
 "Persian (RTL)": "فارسی (راست‌به‌چپ)",
 Loading: "در حال بارگذاری",

  "Saving…": "در حال ذخیره…",
 "Data": "داده‌ها",
 Privacy: "حریم خصوصی",

  "Lock": "قفل",
 "Unlock": "بازکردن قفل",
 Authentication: "احراز هویت",
 Passphrase: "گذرواژه",

  "New passphrase": "گذرواژهٔ جدید",
 "Repeat passphrase": "تکرار گذرواژه",

  "Enter your passphrase to decrypt API keys. They stay in memory only.":
    "گذرواژهٔ خود را برای رمزگشایی کلیدهای API وارد کنید. کلیدها فقط در حافظه می‌مانند.",

  "Continue without keys": "ادامه بدون کلیدها",
 "Workspace locked": "فضای کار قفل است",

  "Session only": "فقط نشست",
 "Encrypted vault": "گاوصندوق رمزنگاری‌شده",

  "Honest limits of a frontend-only app": "محدودیت‌های صادقانهٔ یک برنامهٔ فقط‑فرانت‌اند",


  /* ---------------- models & providers ---------------- */
  Model: "مدل",
 Models: "مدل‌ها",
 Provider: "ارائه‌دهنده",
 Reasoning: "استدلال",
 Mode: "حالت",
 Auto: "خودکار",

  "Auto (smart routing)": "خودکار (مسیریابی هوشمند)",
 "Cheapest capable model per task": "ارزان‌ترین مدل توانمند برای هر کار",

  "Auto-routing: the cheapest capable model is chosen per message.":
    "مسیریابی خودکار: برای هر پیام ارزان‌ترین مدل توانمند انتخاب می‌شود.",
 "Smart model routing": "مسیریابی هوشمند مدل",
 "Prefer cheap": "ترجیح ارزان‌تر",

  "Prefer cheaper tier": "ترجیح ردهٔ ارزان‌تر",
 "Preferred providers (for auto-routing)": "ارائه‌دهندگان ترجیحی (برای مسیریابی خودکار)",

  "Add provider": "افزودن ارائه‌دهنده",
 "API key": "کلید API",
 "API key (optional now)": "کلید API (اکنون اختیاری)",

  "Test connection": "تست اتصال",
 "Fetch models": "دریافت مدل‌ها",
 "Base URL": "نشانی پایه",
 "Provider name": "نام ارائه‌دهنده",

  "Default model": "مدل پیش‌فرض",
 "Fallback model (used only if capable)": "مدل جایگزین (فقط در صورت توانمندی)",

  "Provider default": "پیش‌فرض ارائه‌دهنده",
 "Chat endpoint": "نقطهٔ پایانی گفتگو",
 "Responses endpoint": "نقطهٔ پایانی Responses",

  "Messages endpoint": "نقطهٔ پایانی Messages",
 "Models endpoint": "نقطهٔ پایانی مدل‌ها",
 "Request format": "قالب درخواست",

  "Protocol override": "بازنویسی پروتکل",
 "OpenAI Chat Completions": "OpenAI Chat Completions",

  "OpenAI Responses": "OpenAI Responses",
 "Anthropic Messages": "Anthropic Messages",

  "Custom header": "هدر سفارشی",
 "Custom headers (JSON)": "هدرهای سفارشی (JSON)",
 "Header name": "نام هدر",

  "Headers (JSON)": "هدرها (JSON)",
 "Authorization: Bearer": "Authorization: Bearer",
 CORS: "CORS",
 "CORS:": "CORS:",

  "Max-tokens parameter": "پارامتر max_tokens",
 "Request usage in streams": "درخواست مصرف در استریم‌ها",

  "Retries (429/5xx before response)": "تلاش‌های مجدد (429/5xx پیش از پاسخ)",
 "Timeout (s)": "زمان‌سنجی (ثانیه)",

  "Max concurrent requests": "حداکثر درخواست هم‌زمان",
 Temperature: "دما",
 "Quality tier (1 cheap … 4 frontier)": "ردهٔ کیفیت (۱ ارزان … ۴ پیشرو)",

  "The model is not marked": "مدل علامت‌گذاری نشده است",
 "This model is not marked as an image model.": "این مدل به‌عنوان مدل تصویر علامت‌گذاری نشده است.",

  "Add model id (e.g. gpt-6.3-astra)": "شناسهٔ مدل را اضافه کنید (مثلاً gpt-6.3-astra)",

 Unavailable: "ناموجود",
 None: "هیچ",
 "No limit": "بدون سقف",
 Manual: "دستی",

  "Model to test": "مدل برای تست",
 "Get a key:": "دریافت کلید:",
 "Loaded": "بارگذاری شد",


  /* ---------------- chat & composer ---------------- */
  "Type a message…": "پیام خود را بنویسید…",
  "Enter to send · Shift+Enter for newline · / commands · @ agents": "Enter برای ارسال · Shift+Enter برای خط جدید · دستورات با / · ایجنت‌ها با @",
 Message: "پیام",
 "Attach files": "پیوست فایل",
 "Attach files or images": "پیوست فایل یا تصویر",

  "Attached files": "فایل‌های پیوست",
 "Clear conversation": "پاک کردن گفتگو",
 "Start the conversation below.": "گفتگو را از پایین شروع کنید.",

  "Context": "زمینه",
  Canvas: "بوم",
  Image: "تصویر",
  Video: "ویدیو",
  Audio: "صدا",
  Library: "کتابخانه",
  Reports: "گزارش‌ها",
  "Execution log": "لاگ اجرا",
 "Context usage": "مصرف زمینه",
 "Context panel": "پنل زمینه",
 "Toggle context panel": "نمایش/پنهان پنل زمینه",

  "Toggle sidebar (Ctrl+B)": "نمایش/پنهان نوار کنار (Ctrl+B)",
 "Open context column": "باز کردن ستون زمینه",

  "Open menu": "باز کردن منو",
 "No model selected.": "مدلی انتخاب نشده.",
 "Selected model": "مدل انتخاب‌شده",

  "Active agent": "ایجنت فعال",
 "Select or create an agent": "یک ایجنت انتخاب یا بسازید",

  "No agents in this project.": "در این پروژه ایجنتی نیست.",
 "Conversation title": "عنوان گفتگو",
 "Conversation memory": "حافظهٔ گفتگو",

  "No memory": "بدون حافظه",
 "Efforts": "سطوح تلاش",
 "Reasoning efforts (comma separated)": "سطوح تلاش استدلال (با کاما جدا کنید)",

  "Max output": "حداکثر خروجی",
 "Max output tokens": "حداکثر توکن خروجی",
 "Context window (tokens)": "پنجرهٔ زمینه (توکن)",

  "Context budget (tokens)": "بودجهٔ زمینه (توکن)",
 "Context token budget": "بودجهٔ توکن زمینه",
 "Token budget": "بودجهٔ توکن",

  "Price in/out": "قیمت ورودی/خروجی",
 "Input price / 1M tokens (USD)": "قیمت ورودی / ۱M توکن (دلار)",

  "Output price / 1M tokens (USD)": "قیمت خروجی / ۱M توکن (دلار)",
 "Cached input price / 1M": "قیمت ورودی کش‌شده / ۱M",

  "Sample questions": "پرسش‌های نمونه",
 "What do you want to find out?": "می‌خواهید چه چیزی را بفهمید؟",

  "Review the authentication flow for security issues…": "جریان احراز هویت را از نظر امنیتی بازبینی کن…",

  "Welcome": "خوش آمدید",
 "New chat": "گفتگوی جدید",
 "New project": "پروژهٔ جدید",
 "Recent chats": "گفتگوهای اخیر",

  "No conversations yet": "هنوز گفتگویی نیست",
 "Add your first provider to start chatting": "برای شروع، اولین ارائه‌دهنده را اضافه کنید",


  /* ---------------- agents ---------------- */
  "Create agent": "ساخت ایجنت",
 Templates: "قالب‌ها",
 Tools: "ابزارها",
 Skills: "مهارت‌ها",
 Memory: "حافظه",

  Limits: "محدودیت‌ها",
 Permissions: "دسترسی‌ها",
 Identity: "هویت",
 Intelligence: "هوش",
 Instructions: "دستورالعمل‌ها",

  "System prompt": "پرامپت سیستم",
 Name: "نام",
 Description: "توضیح",
 Role: "نقش",
 Category: "دسته",

  "Display name": "نام نمایشی",
 "Description (shown to the model)": "توضیح (که به مدل نشان داده می‌شود)",

  "Agent templates": "قالب‌های ایجنت",
 "Browse templates": "مرور قالب‌ها",
 "No provider": "بدون ارائه‌دهنده",

  "Objectives": "اهداف",
 "Constraints": "محدودیت‌ها",
 "Preferred output format": "قالب خروجی ترجیحی",

  "Restricted tools (never allowed for this agent)": "ابزارهای ممنوع (هرگز برای این ایجنت مجاز نیست)",

  "Required tools (comma separated ids)": "ابزارهای الزامی (شناسه‌ها با کاما)",
 "Declared permissions": "دسترسی‌های اعلام‌شده",

  "Read only": "فقط خواندن",
 "Require approval": "نیازمند تأیید",
 "Require approval for every tool call": "تأیید برای هر فراخوانی ابزار",

  "Max parallel agents (default)": "حداکثر ایجنت هم‌زمان (پیش‌فرض)",
 "Assign to agents": "تخصیص به ایجنت‌ها",

  "Avatar": "آواتار",
 "Color": "رنگ",
 "Kind": "نوع",
 "Version": "نسخه",
 "Version history": "تاریخچهٔ نسخه",

  "Attach to project": "پیوست به پروژه",
 "Edit / assign": "ویرایش / تخصیص",
 "No agents yet": "هنوز ایجنتی نیست",

  "Agent": "ایجنت",
 "Approval": "تأیید",
 "Approval required": "نیازمند تأیید",
 Approve: "تأیید",
 Deny: "رد",


  /* ---------------- graph ---------------- */
  "Run graph": "اجرای گراف",
 Objective: "هدف",
 "Objective for the team": "هدف تیم",

  "What should the agents accomplish together?": "ایجنت‌ها با هم چه کاری باید انجام دهند؟",

  "New connection type": "نوع اتصال جدید",
 "Max parallel": "حداکثر هم‌زمانی",
 "Max feedback loops": "حداکثر حلقهٔ بازخورد",

  "Drag to connect": "برای اتصال بکشید",
 "Group name": "نام گروه",
 Minimap: "نقشهٔ کوچک",

  "Condition keyword (matches decision/summary)": "کلیدواژهٔ شرط (با تصمیم/خلاصه تطبیق می‌یابد)",

  "Your agent canvas is empty": "بوم ایجنت شما خالی است",
 "No agent runs yet. Build a graph and run it from":
    "هنوز اجرایی ثبت نشده است. یک گراف بسازید و از",

  "Final result": "نتیجهٔ نهایی",
 Execution: "اجرا",
 Parameters: "پارامترها",

  "Parameters (comma separated)": "پارامترها (با کاما جدا کنید)",
 "Repeat": "تکرار",
 "On-demand": "درخواستی",
 "Trigger-based": "مبتنی بر محرک",


  /* ---------------- research / repo / media ---------------- */
 Report: "گزارش",
 Sources: "منابع",
 "Add repository": "افزودن مخزن",
 Branch: "شاخه",

  Files: "فایل‌ها",
 Index: "ایندکس",
 "Diff": "تفاوت‌ها",
 "Recent commits": "کامیت‌های اخیر",
 "Research question": "پرسش پژوهش",

  "Research agents (parallel)": "ایجنت‌های پژوهش (موازی)",
 "Web search provider": "ارائه‌دهندهٔ جستجوی وب",

  "Third-party page reader (r.jina.ai)": "خوانندهٔ صفحهٔ شخص ثالث (r.jina.ai)",
 "Read page content": "خواندن محتوای صفحه",

  "Extract links": "استخراج پیوندها",
 "No saved reports": "گزارشی ذخیره نشده",
 "No repository attached": "مخزنی متصل نیست",

  "GitHub token": "توکن GitHub",
 "GitHub token loaded": "توکن GitHub بارگذاری شد",

  "No token — public repos only, 60 API req/h": "بدون توکن — فقط مخزن‌های عمومی، ۶۰ درخواست در ساعت",

  "Private repos: add a fine-grained, read-only token in Settings.":
    "مخزن‌های خصوصی: یک توکن دقیق و فقط‑خواندنی در تنظیمات اضافه کنید.",

  "GitHub: owner/repo/path/SKILL.md or https URL": "GitHub: owner/repo/path/SKILL.md یا نشانی https",

  "Skill URL": "نشانی مهارت",
 "Skill files are treated as": "فایل‌های مهارت این‌گونه تلقی می‌شوند",

  "Built-in repository analyst": "تحلیل‌گر مخزن توکار",
 "Proposed change — nothing is written until you approve":
    "تغییر پیشنهادی — تا شما تأیید نکنید چیزی نوشته نمی‌شود",
 "Download .patch": "دانلود .patch",

  "File to patch (for “Propose patch”)": "فایل برای وصله (برای «پیشنهاد وصله»)",
 "Screenshots — unavailable": "اسکرین‌شات — در دسترس نیست",

 "Image model": "مدل تصویر",
 "Video model": "مدل ویدئو",

  "Speech-to-text model": "مدل تبدیل گفتار به متن",
 "Text-to-speech model": "مدل تبدیل متن به گفتار",

  "Choose image model": "انتخاب مدل تصویر",
 "Choose video model": "انتخاب مدل ویدئو",
 "Generate video": "تولید ویدئو",

  "Image generation": "تولید تصویر",
 "Video generation": "تولید ویدئو",
 Prompt: "پرامپت",
 "Negative prompt (appended as “avoid”)": "پرامپت منفی (به‌صورت «اجتناب» افزوده می‌شود)",

  "Aspect ratio / resolution": "نسبت تصویر / رزولوشن",
 "Resolution / aspect": "رزولوشن / نسبت تصویر",

  "Duration (s)": "مدت (ثانیه)",
 "Reference image": "تصویر مرجع",
 "Reference image (image-to-image)": "تصویر مرجع (تصویر به تصویر)",

  "Reference image (image-to-video, optional)": "تصویر مرجع (تصویر به ویدئو، اختیاری)",
 "Use as reference": "استفاده به‌عنوان مرجع",

  "Video reference": "مرجع ویدئو",
 "Text to speak": "متن برای خواندن",
 "Speak": "خواندن",
 Variations: "تنوع‌ها",

  "Library is empty": "کتابخانه خالی است",
 "Audio file": "فایل صوتی",
 Transcription: "رونویسی",
 Voice: "صدا",

  "Images": "تصاویر",
 "Media Studio": "استودیوی رسانه",
 "No data": "داده‌ای نیست",


  /* ---------------- tools & skills ---------------- */
  "Add tool": "افزودن ابزار",
 "Custom HTTP tool": "ابزار HTTP سفارشی",
 "Custom HTTP tools": "ابزارهای HTTP سفارشی",

  "Tool name (snake_case)": "نام ابزار (snake_case)",
 "Body template": "قالب بدنه",
 "URL": "نشانی",

  "Method": "متد",
 "POST": "POST",
 "Connection": "اتصال",
 "Dependencies (other skills)": "وابستگی‌ها (مهارت‌های دیگر)",

  "No skills yet": "هنوز مهارتی نیست",
 "New skill": "مهارت جدید",
 "Recent tool calls": "فراخوانی‌های اخیر ابزار",

  "No tool executions yet": "هنوز ابزاری اجرا نشده",

  "No providers yet. Add one in Providers.": "هنوز ارائه‌دهنده‌ای نیست. یکی در «ارائه‌دهندگان» اضافه کنید.",

  "No providers": "بدون ارائه‌دهنده",
 "No model selected": "مدلی انتخاب نشده",


  /* ---------------- usage ---------------- */
  "Token usage": "مصرف توکن",
 "Total cost": "هزینهٔ کل",
 Today: "امروز",
 Estimated: "تخمینی",
 Actual: "واقعی",

  "Token optimisation": "بهینه‌سازی توکن",
 "Smart routing": "مسیریابی هوشمند",
 "Daily budget": "بودجهٔ روزانه",

  "Project budget": "بودجهٔ پروژه",
 "Project token budget (total)": "بودجهٔ توکن پروژه (کل)",

  "Budget (USD, blocks when exceeded)": "بودجه (دلار، در صورت عبور مسدود می‌شود)",
 "By provider": "بر اساس ارائه‌دهنده",

  "By model": "بر اساس مدل",
 "By project": "بر اساس پروژه",
 "By agent": "بر اساس ایجنت",
 "By activity": "بر اساس فعالیت",

  "No usage recorded yet": "هنوز مصرفی ثبت نشده",
 "Max/run": "حداکثر در هر اجرا",
 Cache: "کش",
 "Cached": "کش‌شده",

  "Input": "ورودی",
 "Output": "خروجی",
 "Cost": "هزینه",


  /* ---------------- project & memory ---------------- */
  "Project name": "نام پروژه",
 "Project instructions (sent to every agent and chat in this project)":
    "دستورالعمل‌های پروژه (به هر ایجنت و گفتگو در این پروژه ارسال می‌شود)",

  "Project memory": "حافظهٔ پروژه",
 "Project memory (one fact per line)": "حافظهٔ پروژه (هر واقعیت در یک خط)",

  "Memory rules": "قواعد حافظه",
 "Persistent local memory": "حافظهٔ محلی پایدار",

  "LLM summaries": "خلاصه‌های مدل",
 "LLM-refined summaries": "خلاصه‌های پالایش‌شده با مدل",

  "Reuse identical results": "استفادهٔ دوباره از نتایج یکسان",
 "Custom instructions": "دستورالعمل‌های سفارشی",

  "Custom mode": "حالت سفارشی",
 "System prompt for the Custom mode": "پرامپت سیستم برای حالت سفارشی",

  "Task / instructions": "کار / دستورالعمل",
 "Scope": "دامنه",
 "Primary": "اصلی",
 "Secondary": "ثانویه",


  /* ---------------- command palette & recovery ---------------- */
  "Command palette": "پالت فرمان‌ها",
 "Search commands": "جستجوی فرمان",
 "Search or jump to…": "جستجو یا پرش به…",

  "Search views, chats, agents, actions…": "جستجوی نماها، گفتگوها، ایجنت‌ها و کارها…",
 "Nothing matches": "چیزی پیدا نشد",

  "to move": "برای حرکت",
 "to run": "برای اجرا",
 results: "نتیجه",
 "Go to": "برو به",
 Actions: "کارها",

  "Switch to light theme": "تغییر به پوستهٔ روشن",
 "Switch to dark theme": "تغییر به پوستهٔ تیره",

  "Hide sidebar": "پنهان کردن نوار کنار",
 "Show sidebar": "نمایش نوار کنار",

  Retry: "تلاش دوباره",
 "Check providers": "بررسی ارائه‌دهندگان",
 "Error copied": "خطا کپی شد",

  "Undo last delete": "بازگرداندن آخرین حذف",
 "Nothing to undo": "چیزی برای بازگرداندن نیست",

  "Could not reach the provider": "دسترسی به ارائه‌دهنده ممکن نشد",

  "Check the key, the base URL and that the provider allows browser calls (CORS).":
    "کلید، نشانی پایه و اینکه ارائه‌دهنده فراخوانی از مرورگر (CORS) را مجاز می‌داند بررسی کنید.",


  /* ---------------- misc / long-standing ---------------- */
  Custom: "سفارشی",
 "Default": "پیش‌فرض",
 "Advanced": "پیشرفته",
 "General": "عمومی",
 "About": "درباره",

  "Retention": "نگهداری",
 "Data retention": "نگهداری داده",
 "Provider health": "سلامت ارائه‌دهنده",

  "Last error": "آخرین خطا",
 "Recent activity": "فعالیت اخیر",
 "Activity": "فعالیت",

  "Read-only by default. Writes need explicit approval.": "پیش‌فرض فقط خواندنی. نوشتن نیازمند تأیید صریح است.",

  "You will be asked to acknowledge this before the provider can be used.":
    "پیش از استفاده از این ارائه‌دهنده باید آن را تأیید کنید.",

  "Browser": "مرورگر",
 "Providers": "ارائه‌دهندگان",
 "Search": "جستجو",

  /* ---------------- additions ---------------- */
  "A static web app cannot drive Chromium. Reading uses": "یک اپ وبِ استاتیک نمی‌تواند Chromium را اجرا کند. خواندن از",
  "Acknowledge & enable": "تأیید و فعال‌سازی",
  "Actual (provider-reported)": "واقعی (اعلام‌شده توسط سرویس‌دهنده)",
  "Add OpenAI, Anthropic, Gemini, DeepSeek, Mistral, xAI, Qwen, OpenRouter, MiaRouter, Coarena or any compatible endpoint.": "OpenAI، Anthropic، Gemini، DeepSeek، Mistral، xAI، Qwen، OpenRouter، MiaRouter، Coarena یا هر نقطه‌ی پایانی سازگار را اضافه کنید.",
  "Add agents from the left list, then drag from a node's right port to another node to connect them.": "از فهرست سمت راست ایجنت اضافه کنید، سپس از درگاه سمت چپ هر گره به گرهٔ دیگر بکشید تا به هم متصل شوند.",
  "Agent graph canvas. Drag nodes, connect ports, Delete removes selection.": "بوم گراف ایجنت. گره‌ها را جابه‌جا کنید، درگاه‌ها را وصل کنید، کلید Delete انتخاب را حذف می‌کند.",
  "Attach a repository to let agents search, read and review code with local, incremental indexing.": "یک مخزن متصل کنید تا ایجنت‌ها با نمایه‌سازی محلی و افزایشی، کد را جستجو، مطالعه و بازبینی کنند.",
  "Attach to this project (all its agents)": "اتصال به این پروژه (همهٔ ایجنت‌های آن)",
  "Automatic (in graph runs)": "خودکار (در اجرای گراف)",
  "Browser automation (Chromium/CDP, screenshots, form filling):": "اتوماسیون مرورگر (Chromium/CDP، اسکرین‌شات، پر کردن فرم):",
  "Capabilities (Unknown is never treated as supported)": "توانمندی‌ها (وضعیت «نامشخص» هرگز پشتیبانی‌شده تلقی نمی‌شود)",
  "Choose the cheapest capable model per task when a message/agent has no fixed model": "برای هر کار، ارزان‌ترین مدل توانمند را انتخاب کن؛ هرگاه پیام یا ایجنت مدل ثابت ندارد",
  "Create a skill, import a Markdown/JSON file, or pull one from a GitHub repository.": "یک مهارت بسازید، فایل Markdown/JSON وارد کنید یا از یک مخزن GitHub دریافت کنید.",
  "Create branch + PR (asks approval)": "ساخت شاخه + PR (با تأیید شما)",
  "Custom rules": "قواعد سفارشی",
  "Daily spending limit (USD)": "سقف هزینهٔ روزانه (دلار)",
  "Daily usage (14 days)": "مصرف روزانه (۱۴ روز)",
  "Describe what this agent should remember (injected with project memory).": "بنویسید این ایجنت چه چیزهایی را به یاد بسپارد (همراه حافظهٔ پروژه تزریق می‌شود).",
  "ESC": "ESC",
  "Each agent has its own model, tools, memory, limits and permissions.": "هر ایجنت مدل، ابزارها، حافظه، محدودیت‌ها و دسترسی‌های خودش را دارد.",
  "Enable vault (min 8 chars)": "فعال‌سازی گاوصندوق (حداقل ۸ نویسه)",
  "Estimated (no usage reported)": "تخمینی (مصرفی گزارش نشده)",
  "Every model call is logged locally with input, output, cached tokens and cost.": "هر فراخوانی مدل با ورودی، خروجی، توکن‌های کش‌شده و هزینه به‌صورت محلی ثبت می‌شود.",
  "Every tool call (arguments, output, errors, duration) is logged here.": "هر فراخوانی ابزار (آرگومان‌ها، خروجی، خطاها، مدت زمان) اینجا ثبت می‌شود.",
  "Everything you generate is saved locally.": "همه‌چیز به‌صورت محلی ذخیره می‌شود.",
  "Fit": "جای‌گیری",
  "Global (available everywhere)": "سراسری (در همه‌جا در دسترس)",
  "Import skill file": "ورود فایل مهارت",
  "Index more (600)": "نمایه‌سازی بیشتر (۶۰۰)",
  "Injected into the agent's prompt (max ~1800 chars used). Skills are guidance only and never grant permissions.": "در پرامپت ایجنت تزریق می‌شود (حداکثر حدود ۱۸۰۰ نویسه استفاده می‌شود). مهارت‌ها فقط راهنما هستند و هرگز دسترسی نمی‌دهند.",
  "No": "خیر",
  "No providers yet": "هنوز سرویس‌دهنده‌ای نیست",
  "No skills yet — create or import one in Skills & Tools.": "هنوز مهارتی نیست — در «مهارت‌ها و ابزارها» یکی بسازید یا وارد کنید.",
  "Only efforts the model really supports, e.g. low,medium,high,xhigh,max": "فقط سطح‌های تلاشی که مدل واقعاً پشتیبانی می‌کند، مثلاً low,medium,high,xhigh,max",
  "Only relevant chunks are sent to the model (retrieved from the local index), never the whole repository.": "فقط بخش‌های مرتبط به مدل فرستاده می‌شود (بازیابی از نمایهٔ محلی)، هرگز کل مخزن.",
  "Open URL": "باز کردن نشانی",
  "Opt-in. Lets agents read pages blocked by CORS — the URL is sent to Jina.": "اختیاری. به ایجنت‌ها اجازه می‌دهد صفحه‌هایی را که CORS مسدود کرده بخوانند — نشانی به Jina فرستاده می‌شود.",
  "Propose patch (diff only)": "پیشنهاد وصله (فقط diff)",
  "Read-only (blocks every tool that writes)": "فقط‌خواندنی (هر ابزاری که می‌نویسد مسدود می‌شود)",
  "Reader": "خواننده",
  "Reports are saved automatically after each run.": "گزارش‌ها پس از هر اجرا خودکار ذخیره می‌شوند.",
  "Requests only — the agent must already have these tools enabled.": "فقط درخواست است — ایجنت باید از پیش این ابزارها را فعال داشته باشد.",
  "Routes simple work one tier lower": "کارهای ساده را یک سطح پایین‌تر مسیریابی می‌کند",
  "Save & resend": "ذخیره و ارسال دوباره",
  "Scheduled (active session)": "زمان‌بندی‌شده (نشست فعال)",
  "Search, browser & GitHub": "جستجو، مرورگر و GitHub",
  "Select a file to view it (read-only).": "یک فایل انتخاب کنید تا نمایش داده شود (فقط‌خواندنی).",
  "Spends a few tokens on a cheap model to improve condensed history (off = free local summaries)": "چند توکن روی یک مدل ارزان خرج می‌کند تا تاریخچهٔ فشرده بهتر شود (خاموش = خلاصه‌های محلی و رایگان)",
  "Start from a template (Research, Coding, Reviewer, QA…) or build one from scratch.": "از یک قالب شروع کنید (پژوهش، کدنویسی، بازبین، تضمین کیفیت…) یا از صفر بسازید.",
  "Switches layout direction (RTL/LTR) too": "جهت چیدمان (راست‌به‌چپ/چپ‌به‌راست) را هم عوض می‌کند",
  "Symbol, concept or file name (local index)": "نماد، مفهوم یا نام فایل (نمایهٔ محلی)",
  "Sync:": "همگام‌سازی:",
  "Tabs / clicks / forms (CDP) — unavailable": "تب‌ها / کلیک‌ها / فرم‌ها (CDP) — در دسترس نیست",
  "Tavily": "Tavily",
  "Tavily key": "کلید Tavily",
  "Use": "استفاده",
  "Use a model ID not listed (e.g. gpt-6.3-astra)": "از شناسهٔ مدلی خارج از فهرست استفاده کنید (مثلاً gpt-6.3-astra)",
  "Uses POST /images/generations (and /images/edits with a reference). Needs a provider that offers image models.": "از POST /images/generations (و با تصویر مرجع /images/edits) استفاده می‌کند. به سرویس‌دهنده‌ای نیاز دارد که مدل تصویر ارائه دهد.",
  "Voice output": "خروجی صوتی",
  "Wikipedia": "ویکی‌پدیا",
  "Yes": "بله",
  "always asks": "همیشه می‌پرسد",
  "read-only": "فقط‌خواندنی",
  "Every write stops at the approval card first; nothing changes on GitHub without a click.": "هر نوشتن ابتدا در کارت تأیید متوقف می‌شود؛ بدون کلیک شما هیچ چیز در گیت‌هاب تغییر نمی‌کند.",
  "Re-test write": "آزمایش دوبارهٔ نوشتن",
  "Add write access": "افزودن دسترسی نوشتن",
  "Agents get the read tools: files, search, commits, comparisons, pull request and Action status.": "عامل‌ها ابزارهای خواندن را می‌گیرند: فایل‌ها، جست‌وجو، کامیت‌ها، مقایسه، درخواست‌های ادغام و وضعیت Actions.",
  "Allow with approval": "اجازه با تأیید",
  "Allow writes": "اجازهٔ نوشتن",
  "Full access": "دسترسی کامل",
  "GitHub has no URL parameter for Gists, so after the page opens tick Account permissions → Gists → Read and write. Without it, gist_create is the one tool that fails.": "گیت‌هاب برای گیست‌ها پارامتر آدرس ندارد؛ پس از باز شدن صفحه، بخش دسترسی‌های حساب ← Gists ← «خواندن و نوشتن» را تیک بزنید. بدون آن فقط ابزار ساخت گیست کار نمی‌کند.",
  "Installed on {n} agent(s) in this project — the tools are on the agents, not only in the catalogue.": "روی {n} عامل این پروژه نصب شد — ابزارها روی خودِ عامل‌ها هستند، نه فقط در فهرست.",
  "Permissions GitHub will ask for": "دسترسی‌هایی که گیت‌هاب می‌پرسد",
  "Read works, but GitHub does not report push access for this account on the repository.": "خواندن کار می‌کند، اما گیت‌هاب برای این حساب دسترسی push روی مخزن گزارش نمی‌کند.",
  "Read-only: every write is refused before a request leaves the page.": "فقط‌خواندنی: هر نوشتن پیش از خروج درخواست از صفحه رد می‌شود.",
  "Read-only: no branch, commit, pull request, issue or release can be created — the client refuses before a request is sent.": "فقط‌خواندنی: هیچ شاخه، کامیت، درخواست ادغام، ایشو یا ریلیزی ساخته نمی‌شود — کلاینت پیش از ارسال درخواست رد می‌کند.",
  "Reads permissions.push — no request that changes anything is sent.": "فقط permissions.push را می‌خواند — هیچ درخواست تغییردهنده‌ای ارسال نمی‌شود.",
  "Repository writes still ask for your approval before anything changes on GitHub.": "نوشتن‌ها روی مخزن همچنان پیش از هر تغییر در گیت‌هاب تأیید شما را می‌خواهند.",
  "Repository: browse, search, compare and index private repositories.": "مخزن: مرور، جست‌وجو، مقایسه و ایندکس مخزن‌های خصوصی.",
  "Test read + write": "آزمایش خواندن + نوشتن",
  "These agents carry the GitHub write tools, but their own permissions refuse them. Allowing writes keeps the approval card in front of every change.": "این عامل‌ها ابزارهای نوشتن گیت‌هاب را دارند، اما اجازه‌های خودشان آن‌ها را رد می‌کند. با اجازهٔ نوشتن، کارت تأیید پیش از هر تغییر می‌ماند.",
  "This connection can read but not write. “Add write access” opens GitHub with every write permission pre-filled — the repository stays attached.": "این اتصال می‌تواند بخواند اما نه بنویسد. «افزودن دسترسی نوشتن» گیت‌هاب را با همهٔ دسترسی‌های نوشتن از پیش پر باز می‌کند — مخزن وصل می‌ماند.",
  "Token kind": "نوع توکن",
  "Widen it any time with “Add write access” in Connections; nothing has to be re-created.": "هر زمان با «افزودن دسترسی نوشتن» در اتصال‌ها آن را گسترش دهید؛ چیزی نیاز به ساخت دوباره ندارد.",
  "Write confirmed on {repo} — GitHub reports push access.": "نوشتن برای {repo} تأیید شد — گیت‌هاب دسترسی push را گزارش می‌کند.",
  "Write tools are installed but blocked": "ابزارهای نوشتن نصب شده‌اند اما مسدودند",
  "Write tools on this project's agents: branch, commit, delete file, open/review/merge PR, issue, dispatch, tag, release, gist.": "ابزارهای نوشتن روی عامل‌های این پروژه: شاخه، کامیت، حذف فایل، بازکردن/بازبینی/ادغام PR، ایشو، اجرای ورک‌فلو، تگ، ریلیز، گیست.",
  "classic PAT": "توکن کلاسیک",
  "fine-grained (recommended)": "fine-grained (پیشنهادی)",
  "no write": "بدون نوشتن",
  "read": "خواندن",
  "tick by hand": "دستی تیک بزنید",
  "“{agent}” may now write to GitHub — each change still asks first.": "«{agent}» اکنون می‌تواند در گیت‌هاب بنویسد — هر تغییر همچنان اول می‌پرسد.",
  "full write access": "دسترسی کامل نوشتن",
  "write": "نوشتن",
  "Read": "خواندن",
  "Branches & commits": "شاخه‌ها و کامیت‌ها",
  "Create a branch, commit a file, delete a non-default branch.": "ساخت شاخه، کامیت فایل، حذف شاخهٔ غیرپیش‌فرض.",
  "Open, review and merge — each one behind an approval card.": "بازکردن، بازبینی و ادغام — هرکدام پشت کارت تأیید.",
  "Issues": "ایشوها",
  "Open, comment and close issues.": "بازکردن، نظر دادن و بستن ایشو.",
  "Actions & releases": "Actions و ریلیزها",
  "Trigger a workflow run, tag a commit, publish a release.": "اجرای ورک‌فلو، تگ کامیت، انتشار ریلیز.",
  "Gists": "گیست‌ها",
  "Create secret (unlisted) gists. Needs the account permission GitHub cannot pre-fill.": "ساخت گیست مخفی (غیرفهرست‌شده). نیازمند دسترسی حساب که گیت‌هاب نمی‌تواند پیش‌پر کند.",
  "Grant full access on GitHub": "اعطای دسترسی کامل در گیت‌هاب",
  "Branches, commits, file deletes, pull requests (open, review, merge), issues, tags, releases, workflow runs and gists.": "شاخه‌ها، کامیت‌ها، حذف فایل، PRها (بازکردن، بازبینی، ادغام)، ایشوها، تگ‌ها، ریلیزها، اجرای ورک‌فلو و گیست‌ها.",
  "Every write still stops at the approval card first, showing the exact call and its parameters.": "هر نوشتن ابتدا در کارت تأیید متوقف می‌شود و فراخوانی و پارامترهای دقیق را نشان می‌دهد.",
  "One repository at a time, per-permission, expiring in 90 days.": "هر بار یک مخزن، دانه‌به‌دانه، با انقضای ۹۰ روزه.",
  "One token for every repository you can reach, with the repo, workflow and gist scopes.": "یک توکن برای همهٔ مخزن‌هایی که می‌بینید، با scopeهای repo، workflow و gist.",
  "Read-only": "فقط‌خواندنی",
  "Browse, search, read and compare. Nothing on GitHub can change.": "مرور، جست‌وجو، خواندن و مقایسه. هیچ چیز در گیت‌هاب تغییر نمی‌کند.",
  "Everything read-only does, plus branches, commits, pull requests, issues, Actions, releases and gists — each one behind an approval.": "هر چه فقط‌خواندنی دارد، به‌علاوه شاخه‌ها، کامیت‌ها، PRها، ایشوها، Actions، ریلیزها و گیست‌ها — هرکدام پشت یک تأیید.",
  "writes": "می‌نویسد",
  "https only. Calls always need your approval and are subject to the target's CORS policy.": "فقط https. فراخوانی‌ها همیشه نیازمند تأیید شما هستند و تابع سیاست CORS مقصد‌اند.",
  "owner/name or https://github.com/owner/name": "owner/name یا https://github.com/owner/name",
  "e.g. Markdown with sections; JSON; bullet list": "مثلاً Markdown با بخش‌ها؛ JSON؛ فهرست گلوله‌ای",
  "e.g. gpt-4o-mini-tts": "مثلاً gpt-4o-mini-tts",
  "e.g. whisper-1": "مثلاً whisper-1",
  "sk-…": "sk-…",
  "src/index.ts": "src/index.ts",
  "model-id": "شناسهٔ-مدل",
  "reference": "مرجع",
  "stream usage": "مصرف جریانی",
  "dash ids": "شناسه‌های خط‌تیره‌ای",

  /* ---------------- additions 2 ---------------- */
  "actual": "واقعی",
  "approval": "تأیید",
  "args": "آرگومان‌ها",
  "capabilities unknown": "توانمندی‌ها نامشخص",
  "cost": "هزینه",
  "estimated": "تخمینی",
  "fetch": "واکشی",
  "imported · untrusted": "واردشده · نامطمئن",
  "in chat.": "در گفتگو.",
  "input": "ورودی",
  "json": "JSON",
  "key loaded": "کلید بارگذاری شد",
  "local-first": "محلی‌محور",
  "no key": "بدون کلید",
  "no key in memory": "کلیدی در حافظه نیست",
  "none. Use export/import.": "هیچ‌کدام. از برون‌بری/درون‌بری استفاده کنید.",
  "not readable": "خوانا نیست",
  "or": "یا",
  "output": "خروجی",
  "policy not acknowledged": "سیاست تأیید نشده",
  "reasoning": "استدلال",
  "summary active": "خلاصه فعال",
  "tools": "ابزارها",
  "understanding": "درک",
  "untrusted input": "ورودی نامطمئن",
  "vision": "بینایی",

  /* ---------------- toasts ---------------- */
  "Keep at least one project": "حداقل یک پروژه باید باقی بماند",
  "Restored": "بازیابی شد",
  "Token budget warning": "هشدار بودجهٔ توکن",
  "Conversation is short; nothing to summarise": "گفتگو کوتاه است؛ چیزی برای خلاصه‌سازی نیست",
  "Summarised {n} earlier messages": "{n} پیام پیشین خلاصه شد",
  "“{title}” deleted": "«{title}» حذف شد",
  "Pull request #{n} created": "درخواست ادغام #{n} ساخته شد",
  "Imported “{name}” as untrusted guidance — review it before assigning": "«{name}» به‌عنوان راهنمای نامطمئن وارد شد — پیش از واگذاری آن را بازبینی کنید",
  "That connection already exists": "این اتصال از قبل وجود دارد",
  "Describe the objective first": "ابتدا هدف را توصیف کنید",
  "Repository indexed locally": "مخزن به‌صورت محلی نمایه شد",
  "Saved": "ذخیره شد",
  "Deleted": "حذف شد",
  "Headers must be JSON": "هدرها باید JSON باشند",
  "Model added": "مدل اضافه شد",
  "Provider added": "سرویس‌دهنده اضافه شد",
  "Vault enabled — keys are now saved encrypted": "گاوصندوق فعال شد — کلیدها اکنون رمزگذاری‌شده ذخیره می‌شوند",
  "All keys deleted": "همهٔ کلیدها حذف شدند",
  "Choose a model first": "ابتدا یک مدل انتخاب کنید",
  "Choose an image": "یک تصویر انتخاب کنید",
  "API key stored for this session": "کلید API برای این نشست ذخیره شد (گاوصندوق رمزگذاری‌شده)",
  "API key stored for this session (encrypted vault)": "کلید API برای این نشست ذخیره شد (گاوصندوق رمزگذاری‌شده)",

  /* ---------------- additions 3 ---------------- */
  "ctx": "زمینه",
  "ctx unknown": "زمینه نامشخص",
  "Unknown": "نامشخص",
  "context": "زمینه",
  "{n} tasks": "{n} کار",

  /* ---------------- additions 4 ---------------- */
  "Switch language": "تغییر زبان",

  /* ---------------- additions 5 ---------------- */
  "Video generation runs as an asynchronous job (submit → poll → download) via the provider's": "تولید ویدیو به‌صورت یک کار ناهمگام (ثبت ← پیگیری ← دانلود) از طریق",
  "API (OpenAI-style, e.g. Sora). Providers without that API are not supported — nothing is simulated.": "API ارائه‌دهنده انجام می‌شود (سبک OpenAI، مثلاً Sora). ارائه‌دهندگانی که این API را ندارند پشتیبانی نمی‌شوند — هیچ‌چیز شبیه‌سازی نمی‌شود.",
  "No Aroman server exists: keys and data stay in this browser. Calls are made directly from your browser, so a provider must allow": "هیچ سرور Aroman وجود ندارد: کلیدها و داده‌ها در همین مرورگر می‌مانند. فراخوانی‌ها مستقیم از مرورگر شما انجام می‌شود، پس ارائه‌دهنده باید",
  "for browser clients. If a connection fails with a network/CORS error, that provider does not support direct browser access.": "را برای کلاینت‌های مرورگری مجاز کند. اگر اتصال با خطای شبکه/CORS شکست بخورد، آن ارائه‌دهنده دسترسی مستقیم از مرورگر را پشتیبانی نمی‌کند.",
  "I understand that requests and responses sent to this provider are retained by it, and I will not send private or confidential data.": "می‌دانم که درخواست‌ها و پاسخ‌های ارسالی به این ارائه‌دهنده نزد خودش نگهداری می‌شوند و داده‌های خصوصی یا محرمانه ارسال نخواهم کرد.",
  "← Back to chat": "← بازگشت به گفتگو",
  "Create agents first (Agents → Templates).": "ابتدا ایجنت بسازید (ایجنت‌ها ← قالب‌ها).",
  "Run history appears here: per-agent status, model, tokens, tool calls and approvals. Failed runs can be resumed.": "تاریخچه اجرا اینجا نمایش داده می‌شود: وضعیت هر ایجنت، مدل، توکن‌ها، فراخوانی ابزارها و تأییدها. اجراهای ناموفق قابل ادامه هستند.",
  "Templates are copied; edit everything afterwards.": "قالب‌ها کپی می‌شوند؛ بعد از آن همه‌چیز را ویرایش کنید.",
  "Content produced by models, web pages or repositories can never approve actions by itself. Only you can.": "محتوایی که مدل‌ها، صفحه‌های وب یا مخزن‌ها تولید می‌کنند هرگز نمی‌تواند خودش کنشی را تأیید کند. فقط شما می‌توانید.",
  "Index the repository first. Search is local (BM25 + symbol boost) — nothing is sent to a model.": "ابتدا مخزن را نمایه کنید. جستجو محلی است (BM25 + تقویت نماد) — هیچ‌چیز به مدل فرستاده نمی‌شود.",
  "choose branch…": "انتخاب شاخه…",
  "working…": "در حال کار…",
  "Requests are blocked once the last 24 h exceed this amount. Per-provider budgets are in Providers.": "پس از عبور هزینهٔ ۲۴ ساعت گذشته از این مبلغ، درخواست‌ها مسدود می‌شوند. بودجهٔ هر ارائه‌دهنده در بخش ارائه‌دهندگان است.",
  "Manage tools & skills →": "مدیریت ابزارها و مهارت‌ها ←",
  "Use a fine-grained token limited to the repositories you need: “Contents: read” (add “write” + “Pull requests” only if you want to open PRs — each write still asks for approval).": "از یک توکن ریزدانه که به مخزن‌های موردنیاز محدود شده استفاده کنید: «Contents: read» (تنها اگر می‌خواهید PR بسازید، «write» و «Pull requests» را اضافه کنید — هر نوشتن باز هم تأیید می‌خواهد).",
  "By default API keys exist only in memory and vanish on reload. You can persist them encrypted (PBKDF2 → AES-GCM) with a passphrase that is never stored. Local encryption cannot protect against malicious scripts running in this page — keep the site origin clean.": "به‌طور پیش‌فرض کلیدهای API فقط در حافظه‌اند و با بازخوانی پاک می‌شوند. می‌توانید آن‌ها را رمزگذاری‌شده (PBKDF2 ← AES-GCM) با عبارت عبوری که هرگز ذخیره نمی‌شود نگه دارید. رمزگذاری محلی در برابر اسکریپت‌های مخرب اجراشده در همین صفحه محافظت نمی‌کند — مبدأ سایت را پاکیزه نگه دارید.",
  "Exports never contain API keys, GitHub or search tokens. There is no sync: move your workspace between devices with export/import.": "برون‌بری‌ها هرگز کلید API، توکن GitHub یا توکن جستجو را در بر نمی‌گیرند. همگام‌سازی وجود ندارد: فضای کار را با برون‌بری/درون‌بری بین دستگاه‌ها جابه‌جا کنید.",
  "Token counts without provider usage data are estimates and are labelled as such.": "شمارش توکن بدون دادهٔ مصرف ارائه‌دهنده تخمینی است و همان‌طور برچسب می‌خورد.",
  "Only Wikipedia is searched until you add a Tavily key in Settings → Search. Results from a single source cannot be cross-verified.": "تا زمانی که کلید Tavily را در تنظیمات ← جستجو اضافه نکنید، فقط ویکی‌پدیا جستجو می‌شود. نتایج یک منبع واحد را نمی‌توان به‌صورت متقابل راستی‌آزمایی کرد.",
  "Keys live in memory for this session only. Enable the encrypted vault in Settings → Privacy to keep them across reloads.": "کلیدها فقط برای این نشست در حافظه می‌مانند. برای نگه‌داشتن آن‌ها پس از بازخوانی، گاوصندوق رمزگذاری‌شده را در تنظیمات ← حریم خصوصی فعال کنید.",
  "No models. Press “Fetch models” or add an ID manually.": "هیچ مدلی نیست. «واکشی مدل‌ها» را بزنید یا یک شناسه به‌صورت دستی اضافه کنید.",
  "Convert “.” to “-” in model ids": "تبدیل «.» به «-» در شناسهٔ مدل‌ها",
  ", or use": ", یا از",

  /* ---------------- additions 6 ---------------- */
  ": happens in Chat — attach a file to a model that declares the capability (shown as badges in the model picker).": "‏: در گفتگو انجام می‌شود — فایلی را به مدلی پیوست کنید که این توانمندی را اعلام کرده است (در انتخاب‌گر مدل با نشان نمایش داده می‌شود).",
  "and therefore only works for sites that allow CORS (or through the opt-in reader in Settings). For real automation, a future optional extension or a browser-automation provider API would be required.": "و بنابراین فقط برای سایت‌هایی کار می‌کند که CORS را مجاز می‌کنند (یا از طریق خوانندهٔ اختیاری در تنظیمات). برای اتوماسیون واقعی، یک افزونهٔ اختیاری یا API اتوماسیون مرورگر لازم است.",
  "providers that do not allow browser requests cannot be called directly (no proxy is included on purpose).": "ارائه‌دهندگانی که درخواست‌های مرورگری را مجاز نمی‌کنند مستقیماً قابل فراخوانی نیستند (هیچ پراکسی‌ای عمداً گنجانده نشده است).",
  "— a web page cannot control tabs. Page reading works via fetch (CORS-limited) or the optional reader.": "— یک صفحهٔ وب نمی‌تواند تب‌ها را کنترل کند. خواندن صفحه با fetch (محدود به CORS) یا خوانندهٔ اختیاری کار می‌کند.",
  "Image, audio and video": "تصویر، صدا و ویدیو",
  ": they are stored as text, HTML is stripped, they can only add prompt guidance, and installing one never grants tool access. Permissions stay under the Permission Manager.": "‏: به‌صورت متن ذخیره می‌شوند، HTML حذف می‌شود، فقط می‌توانند راهنمای پرامپت اضافه کنند و نصب یکی هرگز دسترسی ابزار نمی‌دهد. دسترسی‌ها زیر نظر مدیر دسترسی می‌مانند.",
  "agents in this project · no artificial limit": "ایجنت در این پروژه · بدون سقف مصنوعی",
  "read-only by default": "پیش‌فرض فقط‌خواندنی",
  "Connect GitHub repositories (public, or private with your token)": "اتصال مخزن‌های GitHub (عمومی، یا خصوصی با توکن شما)",
  "Search provider:": "ارائه‌دهندهٔ جستجو:",
  "Wikipedia (limited)": "ویکی‌پدیا (محدود)",

  /* ---------------- additions 7 ---------------- */
  "Actual figures come from provider usage reports; estimates are labelled": "ارقام واقعی از گزارش‌های مصرف ارائه‌دهنده می‌آیند؛ تخمین‌ها برچسب می‌خورند",
  "Bring your own API keys · requests go straight from your browser to the provider": "کلیدهای API خودتان را بیاورید · درخواست‌ها مستقیم از مرورگر شما به ارائه‌دهنده می‌روند",
  "Everything is stored locally in this browser": "همه‌چیز به‌صورت محلی در همین مرورگر ذخیره می‌شود",
  "Extend agents with reusable instructions and governed tools": "ایجنت‌ها را با دستورهای قابل استفادهٔ مجدد و ابزارهای تحت نظارت گسترش دهید",
  "Image, video and audio through your connected providers": "تصویر، ویدیو و صدا از طریق ارائه‌دهندگان متصل شما",

  /* ---------------- additions 8 ---------------- */
  "Collapse group": "بستن گروه",
  "Configure": "پیکربندی",
  "Expand group": "باز کردن گروه",
  "Less": "بستن",
  "Paste API key": "کلید API را بچسبانید",
  "Saved:": "ذخیره‌شده:",
  "Switch repository": "تغییر مخزن",
  "URL template — use {param}": "قالب نشانی — از {param} استفاده کنید",
  "Unlocking…": "در حال باز کردن…",
  "agents": "ایجنت",
  "more": "مورد دیگر",
  "— paste to replace": "— برای جایگزینی بچسبانید",
  "high risk": "ریسک بالا",
  "medium risk": "ریسک متوسط",
  "low risk": "ریسک پایین",
  /* ---------------- additions 9 ---------------- */
  "Show {count} earlier messages": "{count} پیام پیشین را نشان بده",
  "Something broke in this view": "در این نمای چیزی خراب شد",
  "Your workspace and keys are untouched — nothing was lost. Reload to continue.":
    "فضای کاری و کلیدهای شما دست‌نخورده‌اند — چیزی از دست نرفت. برای ادامه، صفحه را دوباره بارگذاری کنید.",
  "Reload": "بارگذاری دوباره",
  "Error details": "جزئیات خطا",
  /* ---------------- additions 12 (Astra merge) ---------------- */
  "SAVING": "در حال ذخیره",
  "SAVED": "ذخیره شد",
  "LOCAL": "محلی",
  "TOK IN": "توکن ورودی",
  "TOK OUT": "توکن خروجی",
  "CACHED": "کش‌شده",
  "COST": "هزینه",
  "CTX": "بافت",
  "PROVIDERS LIVE": "سرویس‌دهندهٔ فعال",
  "KEYS IN RAM": "کلید در حافظه",
  "FAILED": "ناموفق",
  "Local-first · no backend": "محلی‌محور · بدون بک‌اند",
  "Writes to this browser only. Click to flush now.": "فقط در همین مرورگر ذخیره می‌شود. برای ذخیرهٔ فوری کلیک کنید.",
  "Execution trace": "رد اجرا",
  "step": "گام",
  "steps": "گام",
  "route": "مسیر",
  "Tool registry": "فهرست ابزارها",
  "Every tool states where it can run. Tools this page cannot run stay listed with the reason — nothing is simulated.":
    "هر ابزار اعلام می‌کند کجا می‌تواند اجرا شود. ابزارهایی که این صفحه نمی‌تواند اجرا کند با دلیل در فهرست می‌مانند — هیچ‌چیز شبیه‌سازی نمی‌شود.",
  "native": "بومی",
  "provider": "از سرویس‌دهنده",
  "provider-backed": "از سرویس‌دهنده",
  "network-limited": "محدود به شبکه",
  "unavailable": "غیرقابل استفاده",
  "manifest": "شناسنامه",
  "hide": "بستن",
  "limitation": "محدودیت:",
  "parameters": "پارامترها",
  "Diagnose": "تشخیص",
  "Status": "وضعیت",
  "Plan a product launch": "برنامه‌ریزی برای عرضهٔ محصول",
  "Explain a concept": "توضیح یک مفهوم",
  "Deep research": "پژوهش عمیق",
  "Review my code": "بازبینی کد من",
  "/plan Plan the launch of a developer tool in 6 weeks": "/plan عرضهٔ یک ابزار توسعه‌دهنده را در ۶ هفته برنامه‌ریزی کن",
  "Explain how CRDTs work, with a short example": "توضیح بده CRDT‌ها چگونه کار می‌کنند، با یک مثال کوتاه",
  "/research What are the trade-offs of local-first software?": "/research مزایا و معایب نرم‌افزار محلی‌محور چیست؟",
  "/code Review this function for bugs:": "/code این تابع را از نظر باگ بررسی کن:",
  "That would create a cycle. Use a Feedback edge for loops.": "این کار یک حلقه ایجاد می‌کند. برای حلقه‌ها از یال Feedback استفاده کنید.",
  /* ---------------- additions 11 ---------------- */
  "Personal": "شخصی",
  "The workspace could not be opened": "فضای کاری باز نشد",
  "This browser refused access to local storage. Private windows and blocked site data both cause this; your existing data is not deleted.":
    "این مرورگر اجازهٔ دسترسی به حافظهٔ محلی را نداد. حالت ناشناس و مسدود بودن داده‌های سایت هر دو این را ایجاد می‌کنند؛ داده‌های فعلی شما پاک نمی‌شوند.",
  "Try again": "دوباره تلاش کنید",
  /* ---------------- additions 10 ---------------- */
  "{done}/{total} tasks · {tokens} tok · {cost}": "{done}/{total} کار · {tokens} توکن · {cost}",
  "running": "در حال اجرا",
  "queued": "در نوبت",
  "planning": "در حال برنامه‌ریزی",
  "tool": "ابزار",
  "waiting approval": "در انتظار تأیید",
  "completed": "انجام‌شده",
  "failed": "ناموفق",
  "cancelled": "لغوشده",
  "skipped": "ردشده",
  "partial": "ناقص",
  "synthesis": "جمع‌بندی",
  "tok": "توکن",
  "loop": "دور",
  "~{count} tokens in conversation": "~{count} توکن در گفتگو",
  "budget {count}": "سقف {count}",
  "Project usage: {count} tokens (no budget set)": "مصرف پروژه: {count} توکن (سقفی تعیین نشده)",
  "History condensed: {count} older messages are replaced by a recoverable summary.":
    "تاریخ فشرده شد: {count} پیام قدیمی‌تر با یک خلاصهٔ قابل‌بازیابی جایگزین شده‌اند.",
  "Local-first multi-agent workspace": "فضای کاری چند‌ایجنتِ محلی‌محور",
  "Bring your own API keys; nothing leaves your browser except calls to the providers you choose.":
    "کلیدهای API خودتان را بیاورید؛ هیچ‌چیز از مرورگر شما خارج نمی‌شود جز فراخوانی ارائه‌دهنده‌هایی که خودتان انتخاب می‌کنید.",
  "OpenAI, Anthropic, Gemini, DeepSeek, Mistral, xAI, Qwen, OpenRouter, MiaRouter, Coarena, local models, or any custom endpoint.":
    "OpenAI، Anthropic، Gemini، DeepSeek، Mistral، xAI، Qwen، OpenRouter، MiaRouter، Coarena، مدل‌های محلی یا هر نقطه‌پایان سفارشی.",
  "Verification": "راستی‌آزمایی",
  "issue(s)": "مورد",
  "pass": "قبول",
  "warn": "هشدار",
  "fail": "ناموفق",
  "plan": "برنامه",
  "verify": "راستی‌آزمایی",
  "skill": "مهارت",
  "built in": "درون‌ساخت",
  /* ---------------- skill runner ---------------- */
  "Clear": "پاک کردن",
  "Each step goes through the same permission gate as a normal tool call, and write steps ask first.": "هر گام از همان دروازهٔ مجوز عبور می‌کند که یک فراخوانی عادی ابزار، و گام‌های نوشتنی اول اجازه می‌گیرند.",
  "Preview plan": "پیش‌نمایش برنامه",
  "Run steps": "اجرای گام‌ها",
  "Running…": "در حال اجرا…",
  "Skill run finished": "اجرای مهارت تمام شد",
  "This is a display limit, not a ban: a request that names a tool explicitly still gets it.": "این یک سقف نمایش است، نه ممنوعیت: درخواستی که نام ابزار را صریح بیاورد باز هم همان ابزار را می‌گیرد.",
  "Tool schemas per request": "شِمای ابزار در هر درخواست",
  /* ---------------- installed library ---------------- */
  "I have read this skill and I want to install it with the steps it declares.": "این مهارت را خوانده‌ام و می‌خواهم با همان گام‌هایی که اعلام کرده نصبش کنم.",
  "Install skill": "نصب مهارت",
  "Installed tools": "ابزارهای نصب‌شده",
  "Loaded at level 2 when the skill activates: summary plus playbook. References load only when a step asks for them.": "در سطح ۲ و هنگام فعال‌شدن مهارت بارگذاری می‌شود: خلاصه به‌همراه راهنمای اجرا. مراجع تنها وقتی گامی به آن‌ها نیاز داشته باشد بارگذاری می‌شوند.",
  "Skills add knowledge and executable steps. Import a SKILL.md file or a whole folder — references/ and scripts/ come with it — then assign it to an agent or a project.": "مهارت‌ها دانش و گام‌های اجرایی اضافه می‌کنند. یک فایل SKILL.md یا کل پوشه را درون‌ریزی کنید — پوشه‌های references/ و scripts/ هم همراه می‌آیند — و بعد به یک ایجنت یا پروژه تخصیصش دهید.",
  "These are implemented in this build. A tool that needs a key says which key; nothing here is a placeholder.": "این‌ها در همین نسخه پیاده‌سازی شده‌اند. ابزاری که کلید می‌خواهد، می‌گوید کدام کلید؛ هیچ‌کدام جای‌نگهدار نیست.",
  "built-in skills": "مهارت‌های درون‌ساخت",
  "key": "کلید",
  "Self-contained SKILL.md skills with four-level disclosure": "مهارت‌های خودبسندهٔ SKILL.md با افشای چهارسطحی",
  /* ---------------- tool & skills ecosystem ---------------- */
  "Skills library": "کتابخانهٔ مهارت‌ها",
  "Tool catalog": "کاتالوگ ابزارها",
  "Routing": "مسیریابی",
  "Evaluation": "ارزیابی",
  "SKILL.md": "SKILL.md",
  "Progressive disclosure": "افشای تدریجی",
  "tokens at rest": "توکن در حالت سکون",
  "Only level 1 is always present. A large library costs almost nothing until a skill matches the task.": "تنها سطح ۱ همیشه حاضر است. یک کتابخانهٔ بزرگ تا وقتی مهارتی با وظیفه جور نشود، تقریباً هیچ هزینه‌ای ندارد.",
  "New from SKILL.md": "ساخت از SKILL.md",
  "Import folder / files": "درون‌ریزی پوشه / فایل",
  "Import skill folder": "درون‌ریزی پوشهٔ مهارت",
  "Search skills": "جستجوی مهارت‌ها",
  "Import a SKILL.md file or folder. Nothing is enabled until you review it.": "یک فایل یا پوشهٔ SKILL.md درون‌ریزی کنید. تا بازبینی نکنید، هیچ‌چیز فعال نمی‌شود.",
  "Skills are portable: export the whole library or one skill as SKILL.md so it can be versioned in git.": "مهارت‌ها قابل‌حمل‌اند: کل کتابخانه یا یک مهارت را به‌صورت SKILL.md برون‌بری کنید تا در git نسخه‌بندی شود.",
  "Copy library as SKILL.md": "رونوشت کتابخانه به‌صورت SKILL.md",
  "Library copied as SKILL.md": "کتابخانه به‌صورت SKILL.md رونوشت شد",
  "Inspect skill": "بازرسی مهارت",
  "Install (disabled until reviewed)": "نصب (تا بازبینی غیرفعال است)",
  "risk": "ریسک",
  "tokens": "توکن",
  "executable step(s)": "گام اجرایی",
  "Triggers": "محرک‌ها",
  "Requires tools": "ابزارهای لازم",
  "Blocked": "مسدود",
  "What this skill does that you should know": "آنچه این مهارت می‌کند و باید بدانید",
  "Missing dependencies": "وابستگی‌های نبود",
  "Dependency cycle": "چرخهٔ وابستگی",
  "Install order": "ترتیب نصب",
  "Executable steps (kept inert until you approve)": "گام‌های اجرایی (تا تأیید شما بی‌اثر می‌مانند)",
  "I have read this skill. I understand it is untrusted guidance, that installing it grants no permissions, and that its steps stay disabled until I enable them.": "این مهارت را خوانده‌ام. می‌دانم راهنمای غیرقابل‌اعتماد است، نصبش هیچ مجوزی نمی‌دهد و گام‌هایش تا فعال‌نکردن غیرفعال می‌مانند.",
  "untrusted": "غیرقابل‌اعتماد",
  "enabled": "فعال",
  "disabled": "غیرفعال",
  "triggers": "محرک‌ها",
  "assigned to": "تخصیص‌یافته به",
  "not assigned to any agent": "به هیچ ایجنتی تخصیص نیافته",
  "References": "مراجع",
  "Steps": "گام‌ها",
  "Assign to project": "تخصیص به پروژه",
  "Uninstall": "حذف نصب",
  "This skill ships no reference file. Level 3 stays empty.": "این مهارت فایل مرجعی ندارد. سطح ۳ خالی می‌ماند.",
  "Reference file": "فایل مرجع",
  "No executable step. This skill is pure guidance.": "گام اجرایی ندارد؛ این مهارت صرفاً راهنماست.",
  "needs approval": "نیازمند تأیید",
  "inert": "بی‌اثر",
  "Installed “{name}” — review and enable it before use": "«{name}» نصب شد — پیش از استفاده بازبینی و فعالش کنید",
  "Discovery": "کشف",
  "Activation": "فعال‌سازی",
  "loaded": "بارگذاری‌شده",
  "Name, description and triggers only. ~60 tokens per skill.": "فقط نام، توضیح و محرک‌ها. حدود ۶۰ توکن برای هر مهارت.",
  "Summary and playbook for the skills that match the task.": "خلاصه و راهنمای اجرا برای مهارت‌هایی که با وظیفه جور می‌شوند.",
  "One reference file, fetched only when a step needs it.": "یک فایل مرجع، تنها وقتی گامی به آن نیاز دارد.",
  "Executable steps. Each needs inspection, approval and a permission check.": "گام‌های اجرایی. هرکدام بازرسی، تأیید و بررسی مجوز می‌خواهد.",
  "Honest capability report": "گزارش صادقانهٔ توانمندی‌ها",
  "needs a connection": "نیازمند اتصال",
  "deliberately not installed": "آگاهانه نصب نشده",
  "A capability is only counted as connected when its provider key or model is present. Everything else lists the connection it needs — a green badge over a tool that invents data would be worse than a gap.": "یک توانمندی تنها وقتی «متصل» شمرده می‌شود که کلید یا مدل ارائه‌دهنده‌اش موجود باشد. بقیه اتصال لازم را نام می‌برند — نشان سبز روی ابزاری که داده می‌سازد از یک شکاف بدتر است.",
  "All": "همه",
  "Search capabilities": "جستجوی توانمندی‌ها",
  "Try a different family or search term.": "خانواده یا عبارت دیگری را امتحان کنید.",
  "needs a key": "نیازمند کلید",
  "not installed": "نصب نشده",
  "requires": "نیازمند",
  "What this page will not do": "آنچه این صفحه انجام نمی‌دهد",
  "It will not run a headless browser, spawn a local process, or call an API that blocks cross-origin requests from a page. Those need a server or an extension, and saying so is more useful than a button that fails.": "مرورگر بی‌رابط اجرا نمی‌کند، فرایند محلی نمی‌سازد و API‌ای را که درخواست cross-origin از صفحه را مسدود می‌کند صدا نمی‌زند. این‌ها به سرور یا افزونه نیاز دارند و گفتنش از دکمه‌ای که شکست می‌خورد سودمندتر است.",
  "Twelve families, with what runs here and what would be needed": "دوازده خانواده، با آنچه اینجا اجرا می‌شود و آنچه لازم است",
  "protocol": "پروتکل",
  "browser": "مرورگر",
  "search": "جستجو",
  "code": "کد",
  "docs": "اسناد",
  "memory": "حافظه",
  "ui": "رابط",
  "eval": "ارزیابی",
  "security": "امنیت",
  "media": "رسانه",
  "workflow": "گردش کار",
  "Routing & selection": "مسیریابی و انتخاب",
  "Seven stages, ten rules, and the weights that decide": "هفت مرحله، ده قاعده و وزن‌هایی که تصمیم می‌گیرند",
  "Policy": "سیاست",
  "Tester": "آزمایشگر",
  "Rules": "قواعد",
  "Routing policy": "سیاست مسیریابی",
  "active": "فعال",
  "max agents": "حداکثر ایجنت",
  "cheap model preferred": "مدل ارزان ترجیح دارد",
  "yes": "بله",
  "no": "خیر",
  "Ranking weights": "وزن‌های رتبه‌بندی",
  "Hard constraints run before ranking, so a cheap tool never wins by being cheap when it cannot do the job.": "قیدهای سخت پیش از رتبه‌بندی اعمال می‌شوند، پس ابزار ارزان هرگز فقط به‌خاطر ارزانی برنده نمی‌شود وقتی از عهدهٔ کار برنمی‌آید.",
  "Reset to policy defaults": "بازگردانی به پیش‌فرض سیاست",
  "The seven stages": "هفت مرحله",
  "Try a request": "یک درخواست را امتحان کنید",
  "Runs the real classifier and ranker — no model call, no cost.": "طبقه‌بند و رتبه‌بند واقعی را اجرا می‌کند — بدون فراخوانی مدل و بدون هزینه.",
  "e.g. Read the attached repo and explain why the build fails": "مثلاً مخزن پیوست را بخوان و بگو چرا بیلد شکست می‌خورد",
  "Classification": "طبقه‌بندی",
  "complexity": "پیچیدگی",
  "needs freshness": "نیازمند دادهٔ تازه",
  "high accuracy": "دقت بالا",
  "Selected": "انتخاب‌شده",
  "No tool. This is a valid outcome, not a failure.": "بدون ابزار. این یک نتیجهٔ معتبر است، نه شکست.",
  "Rejected": "رد‌شده",
  "fires": "فعال می‌شود",
  "quiet": "بی‌اثر",
  "Ten selection rules": "ده قاعدهٔ انتخاب",
  "Encoded in code, not in the prompt: a rule in a prompt is a suggestion, a rule in code is a constraint.": "در کد نوشته شده‌اند، نه در پرامپت: قاعده در پرامپت پیشنهاد است و قاعده در کد قید.",
  "Economy": "اقتصادی",
  "Balanced": "متعادل",
  "Quality": "کیفیت",
  "Do the job at the lowest cost; accept slower or narrower tools.": "کار را با کمترین هزینه انجام بده؛ ابزار کندتر یا محدودتر را بپذیر.",
  "The default trade-off between quality, cost and privacy.": "توازن پیش‌فرض میان کیفیت، هزینه و حریم خصوصی.",
  "Prefer the stronger tool and model even when it costs more.": "ابزار و مدل قوی‌تر را حتی با هزینهٔ بیشتر ترجیح بده.",
  "Keep data local; third-party services need explicit approval.": "داده محلی بماند؛ سرویس‌های ثالث تأیید صریح می‌خواهند.",
  "Measured locally, from real calls — no telemetry": "سنجیده‌شده به‌صورت محلی و از فراخوانی‌های واقعی — بدون تله‌متری",
  "Tool health": "سلامت ابزارها",
  "tools used": "ابزار استفاده‌شده",
  "Copy as CSV": "رونوشت به‌صورت CSV",
  "No calls recorded yet": "هنوز فراخوانی‌ای ثبت نشده",
  "Run an agent that uses a tool; its calls, durations and failures appear here.": "ایجنی را با یک ابزار اجرا کنید؛ فراخوانی‌ها، مدت‌ها و شکست‌ها اینجا می‌آیند.",
  "calls": "فراخوانی",
  "success": "موفق",
  "denied": "رد‌شده",
  "avg ms": "میانگین میلی‌ثانیه",
  "Auto-flagged tools": "ابزارهای نشانه‌گذاری‌شده",
  "Each flag comes with the action to take: unused, unreliable, noisy, expensive or duplicate.": "هر نشانه با اقدام لازم می‌آید: بی‌استفاده، غیرقابل‌اتکا، پرنویز، گران یا تکراری.",
  "Nothing flagged — either the tools are healthy or they have not been used enough to judge.": "چیزی نشانه‌گذاری نشد — یا ابزارها سالم‌اند یا هنوز به‌قدر کافی استفاده نشده‌اند.",
  "Selection accuracy": "دقت انتخاب",
  "Run cases": "اجرای موارد",
  "Cases — one per line, as request => tool,tool (empty after => means no tool)": "موارد — هر خط یکی، به‌شکل درخواست => ابزار،ابزار (خالی بعد از => یعنی بدون ابزار)",
  "correct": "درست",
  "unnecessary invocations": "فراخوانی‌های بی‌لزوم",
  "unused": "بی‌استفاده",
  "unreliable": "غیرقابل‌اتکا",
  "noisy": "پرنویز",
  "expensive": "گران",
  "duplicate": "تکراری",
  "No tool if model knowledge suffices": "بدون ابزار وقتی دانش مدل کافی است",
  "No search when freshness is not needed": "بدون جستجو وقتی دادهٔ تازه لازم نیست",
  "No crawl for a single page": "بدون خزش برای یک صفحه",
  "No whole-repo read for one file": "بدون خواندن کل مخزن برای یک فایل",
  "One agent by default": "به‌طور پیش‌فرض یک ایجنت",
  "Parallel only for independent work": "موازی فقط برای کارهای مستقل",
  "Sequential when steps depend on each other": "ترتیبی وقتی گام‌ها به هم وابسته‌اند",
  "Cheapest sufficient model": "ارزان‌ترین مدل کافی",
  "Do not re-run a still-valid tool result": "اجرای دوبارهٔ نتیجهٔ معتبرِ ابزار ممنوع",
  "Confirm destructive / irreversible actions": "تأیید کنش‌های مخرب / بازگشت‌ناپذیر",
  "Capability": "توانمندی",
  "Start from a preset": "شروع از یک پیش‌تنظیم",
  "Presets set every capability at once; you can adjust them below.": "پیش‌تنظیم‌ها همهٔ توانمندی‌ها را یک‌جا تعیین می‌کنند؛ پایین می‌توانید تغییرشان دهید.",
  "Enforced by the runtime, not by the prompt. A read-only agent cannot be escalated by delegation.": "در زمان اجرا اعمال می‌شود، نه در پرامپت. ایجنت فقط‌خواندنی با واگذاری ارتقا نمی‌یابد.",
};

const dicts: Record<Lang, Record<string, string>> = { en: {}, fa };
/**
 * The language the chrome is currently rendered in. Formatters and background
 * helpers cannot read the store, so they resolve digits through this. It is
 * updated on every `translate` call, which happens on each render of any
 * localized component — cheap and always current.
 */
let activeLang: Lang = "en";
export const activeLangOf = () => activeLang;
export const setActiveLang = (lang: Lang) => { activeLang = lang; };

export const translate = (lang: Lang, k: string) => {
  activeLang = lang;
  return dicts[lang][k] ?? k;
};

/** Persian-Arabic digits, so readouts match the language of the interface. */
export const digits = (value: string, lang: Lang = activeLang) =>
  lang === "fa" ? value.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]) : value;
export const dirOf = (lang: Lang) => (lang === "fa" ? "rtl" : "ltr");

/**
 * Template-aware translation: looks the English template up as a key, then
 * substitutes `{name}` placeholders. Persian sentences may reorder the
 * placeholders, which a simple split/join cannot express.
 */
export function tp(lang: Lang, template: string, values: Record<string, string | number>): string {
  const out = translate(lang, template);
  return out.replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));
}

/**
 * Seeded record names are stored in English; translate them at render time so
 * a renamed project keeps exactly what the user typed.
 */
export const seededName = (lang: Lang, name: string) =>
  name === "Personal" ? dicts[lang][name] ?? name : name;

/** Locale used for dates and numbers; Persian renders its own digits. */
export const localeOf = (lang: Lang) => (lang === "fa" ? "fa-IR" : "en-US");
