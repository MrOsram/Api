export type Lang = 'en' | 'fa';

const D: Record<string, [string, string]> = {
  /* shell */
  'app.name': ['Astra Workbench', 'کارگاه آسترا'],
  'nav.chat': ['Chat', 'گفتگو'],
  'nav.agents': ['Agents', 'ایجنت‌ها'],
  'nav.graph': ['Graph', 'گراف'],
  'nav.providers': ['Providers', 'ارائه‌دهندگان'],
  'nav.models': ['Models', 'مدل‌ها'],
  'nav.ops': ['Token & Tools', 'توکن و ابزارها'],
  'nav.connect': ['Connections', 'اتصال‌ها'],
  'nav.settings': ['Settings', 'تنظیمات'],
  'view.agents': ['Agent registry', 'دفتر ایجنت‌ها'],
  'view.graph': ['Agent graph', 'گراف ایجنت‌ها'],
  'view.providers': ['Provider registry', 'دفتر ارائه‌دهندگان'],
  'view.ops': ['Token engine & toolchain', 'موتور توکن و ابزارها'],
  'view.connect': ['Connections', 'اتصال‌ها'],
  'view.settings': ['Settings', 'تنظیمات'],
  'view.studio': ['Studio', 'استودیو'],
  'view.integration': ['Integration', 'یکپارچه‌سازی'],
  'view.optimisation': ['Optimisation', 'بهینه‌سازی'],
  'view.external': ['External systems', 'سیستم‌های خارجی'],
  'view.configuration': ['Configuration', 'پیکربندی'],
  'view.orchestration': ['Orchestration', 'هماهنگ‌سازی'],
  'ui.new': ['New', 'جدید'],
  'ui.save': ['Save', 'ذخیره'],
  'ui.cancel': ['Cancel', 'لغو'],
  'ui.delete': ['Delete', 'حذف'],
  'ui.add': ['Add', 'افزودن'],
  'ui.test': ['Test connection', 'تست اتصال'],
  'ui.export': ['Export', 'خروجی'],
  'ui.import': ['Import', 'ورودی'],
  'ui.search': ['Search', 'جستجو'],
  'ui.close': ['Close', 'بستن'],
  'ui.run': ['Run', 'اجرا'],
  'ui.stop': ['Stop', 'توقف'],
  'ui.retry': ['Retry', 'تلاش مجدد'],
  'ui.none': ['None', 'هیچ'],
  'ui.unknown': ['Unknown', 'نامشخص'],
  'ui.enable': ['Enable', 'فعال'],
  'ui.lock': ['Lock workspace', 'قفل فضای کار'],
  'ui.unlock': ['Unlock', 'بازکردن'],
  'ui.approve': ['Approve', 'تأیید'],
  'ui.deny': ['Deny', 'رد'],
  'ui.open': ['Open', 'باز کردن'],
  'ui.copy': ['Copy', 'کپی'],
  'ui.edit': ['Edit', 'ویرایش'],
  'ui.duplicate': ['Duplicate', 'تکثیر'],
  'ui.back': ['Back', 'بازگشت'],

  /* chat */
  'chat.placeholder': ['Message, /command or @agent…', 'پیام، /دستور یا @ایجنت…'],
  'chat.empty.title': ['Console ready', 'کنسول آماده است'],
  'chat.empty.body': ['Add your own API key under Providers, pick a model, then start. Everything stays on this device.', 'کلید API خود را در بخش ارائه‌دهندگان وارد کنید، مدل را انتخاب کنید و شروع کنید. همه‌چیز روی همین دستگاه می‌ماند.'],
  'chat.mode': ['Mode', 'حالت'],
  'chat.nokey.title': ['No credential for this provider', 'اعتبارنامه‌ای برای این ارائه‌دهنده نیست'],
  'chat.nokey.body': ['Add an API key before sending. Keys stay in memory for this session only.', 'پیش از ارسال، کلید API اضافه کنید. کلیدها فقط در حافظه همین نشست می‌مانند.'],
  'chat.regenerate': ['Regenerate', 'بازتولید'],
  'chat.editmsg': ['Edit message', 'ویرایش پیام'],
  'chat.est': ['estimated', 'تخمینی'],

  /* providers */
  'prov.title': ['Provider registry', 'دفتر ارائه‌دهندگان'],
  'prov.subtitle': ['Your keys, your endpoints, your models — no shared credential ships with this app.', 'کلیدها، نشانی‌ها و مدل‌های شما — هیچ کلید مشترکی همراه این برنامه نیست.'],
  'prov.add': ['Add provider', 'افزودن ارائه‌دهنده'],
  'prov.key': ['API key', 'کلید API'],
  'prov.keyhint': ['Stored in session memory only', 'فقط در حافظه نشست'],
  'prov.nokey': ['No key in memory', 'کلیدی در حافظه نیست'],
  'prov.builtins': ['Built-ins', 'از پیش تعریف‌شده'],
  'prov.custom': ['Custom (OpenAI / Anthropic / any REST)', 'سفارشی (OpenAI / Anthropic / هر REST)'],
  'prov.retention': ['Data retention', 'نگهداری داده'],
  'prov.usage': ['Usage', 'مصرف'],
  'prov.lasterror': ['Last error', 'آخرین خطا'],
  'prov.default': ['Default model', 'مدل پیش‌فرض'],
  'prov.fallback': ['Fallback model', 'مدل جایگزین'],
  'prov.budget': ['Budget (USD)', 'بودجه (دلار)'],
  'prov.discover': ['Sync models', 'همگام‌سازی مدل‌ها'],

  /* models */
  'model.title': ['Model capability registry', 'دفتر قابلیت مدل‌ها'],
  'model.subtitle': ['Every field is either documented, user-entered, or explicitly unknown. Nothing is guessed.', 'هر فیلد یا مستندشده است، یا توسط کاربر، یا صراحتاً نامشخص. هیچ‌چیز حدس زده نمی‌شود.'],
  'model.add': ['Add / override model', 'افزودن یا بازنویسی مدل'],
  'model.doc': ['documented', 'مستندشده'],
  'model.user': ['user', 'کاربر'],
  'model.unknown': ['unknown', 'نامشخص'],
  'model.filter': ['Filter by provider or capability…', 'بر اساس ارائه‌دهنده یا قابلیت…'],

  /* agents */
  'agt.title': ['Agent Studio', 'استودیوی ایجنت'],
  'agt.subtitle': ['No artificial cap. A hundred agents is a configuration problem, not a design limit.', 'هیچ سقف مصنوعی نیست. صد ایجنت یک مسئله پیکربندی است، نه محدودیت طراحی.'],
  'agt.templates': ['Templates', 'قالب‌ها'],
  'agt.create': ['New agent', 'ایجنت جدید'],
  'agt.count': ['agents', 'ایجنت'],
  'agt.search': ['Search agents…', 'جستجوی ایجنت…'],

  /* graph */
  'graph.title': ['Agent graph', 'گراف ایجنت‌ها'],
  'graph.run': ['Run graph', 'اجرای گراف'],
  'graph.validate': ['Validate', 'اعتبارسنجی'],
  'graph.empty': ['Drop agents on the canvas, then drag from a port to wire them.', 'ایجنت‌ها را روی بوم بگذارید و از درگاه‌ها به هم وصل کنید.'],
  'graph.edges': ['Edge type', 'نوع یال'],
  'graph.minimap': ['Minimap', 'نقشه کوچک'],

  /* ops */
  'ops.title': ['Token engine', 'موتور توکن'],
  'ops.input': ['Input', 'ورودی'],
  'ops.output': ['Output', 'خروجی'],
  'ops.cached': ['Cached', 'کش‌شده'],
  'ops.cost': ['Cost', 'هزینه'],
  'ops.budget': ['Context budget', 'بودجه زمینه'],
  'ops.routing': ['Smart routing', 'مسیریابی هوشمند'],
  'ops.tools': ['Tool registry', 'دفتر ابزارها'],
  'ops.skills': ['Skills', 'مهارت‌ها'],

  /* connect */
  'cn.github': ['GitHub', 'گیت‌هاب'],
  'cn.repo': ['Repository', 'مخزن'],
  'cn.research': ['Research', 'پژوهش'],
  'cn.media': ['Media studio', 'استودیوی رسانه'],
  'cn.ro': ['Read-only by default. Writes need explicit approval.', 'پیش‌فرض فقط خواندنی. نیازمند تأیید صریح.'],
  'cn.unavailable': ['Unavailable in a plain web page', 'در یک صفحه وب ساده در دسترس نیست'],
};

export function tr(lang: Lang, key: string): string {
  const row = D[key];
  if (!row) return key;
  return lang === 'fa' ? row[1] : row[0];
}

/** Directional helpers — Persian flips the whole layout. */
export function dirOf(lang: Lang): 'rtl' | 'ltr' { return lang === 'fa' ? 'rtl' : 'ltr'; }
