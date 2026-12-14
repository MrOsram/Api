/* Launcher behaviour: EN / FA language switch + persisted preference.
   No dependencies — this page must load instantly on a slow phone. */

const STRINGS = {
  en: {
    eyebrow: "ONE WORKSPACE · NO BACKEND",
    title: "Nexus",
    lede: "A complete, offline-capable multi-agent AI console. Keys, chats, graphs and instruments stay in your browser.",
    open: "Open Nexus",
    hint: "Tip: on a phone, add this page to your home screen — Nexus is full-screen and touch-ready.",
    foot: "Bring your own API keys · nothing leaves your device",
    "nexus.sub": "Multi-agent AI workspace",
    "nexus.best": "Best for: writing, coding and research with a model picker on every chat.",
    "cmp.1k": "Models",
    "cmp.1v": "20+ providers, a picker on every chat, automatic routing when you want it",
    "cmp.2k": "Instruments",
    "cmp.2v": "Live tokens, cost, context pressure and provider health in one strip",
    "cmp.3k": "Privacy",
    "cmp.3v": "Keys, chats and graphs stay in this browser. Nothing is uploaded.",
    "nexus.f1": "Model picker per chat, agent and run · 20+ providers",
    "nexus.f2": "Agent Studio, graph orchestrator with approval gates",
    "nexus.f3": "Token budgeting, research pipelines, media generation",
    "nexus.f4": "Instrument strip, execution traces, honest tool registry",
    "nexus.f5": "AES-GCM key vault · English + Persian (RTL)",
  },
  fa: {
    eyebrow: "یک فضا · بدون بک‌اند",
    title: "نکسوس",
    lede: "یک کنسول کامل و آفلاین‌پذیرِ چندعاملهٔ هوش مصنوعی. کلیدها، گفتگوها، گراف‌ها و ابزارهای سنجش در مرورگر خودت می‌مانند.",
    open: "باز کردن نکسوس",
    hint: "نکته: روی گوشی این صفحه را به صفحهٔ اصلی اضافه کن — نکسوس کاملاً تمام‌صفحه و لمسی است.",
    foot: "کلید API خودت را بیاور · هیچ داده‌ای از دستگاهت خارج نمی‌شود",
    "nexus.sub": "فضای کار چندعاملهٔ هوش مصنوعی",
    "nexus.best": "مناسب برای: نوشتن، کدنویسی و پژوهش با انتخاب مدل در هر گفتگو.",
    "cmp.1k": "مدل‌ها",
    "cmp.1v": "بیش از ۲۰ سرویس‌دهنده، انتخاب مدل در هر گفتگو و مسیریابی خودکار وقتی بخواهی",
    "cmp.2k": "ابزارهای سنجش",
    "cmp.2v": "توکن، هزینه، فشار بافت و سلامت سرویس‌دهنده‌ها به‌صورت زنده در یک نوار",
    "cmp.3k": "حریم خصوصی",
    "cmp.3v": "کلیدها، گفتگوها و گراف‌ها در همین مرورگر می‌مانند. چیزی آپلود نمی‌شود.",
    "nexus.f1": "انتخاب مدل برای هر گفتگو، عامل و اجرا · بیش از ۲۰ سرویس‌دهنده",
    "nexus.f2": "استودیوی عامل‌ها و ارکستراتور گراف با دروازهٔ تأیید",
    "nexus.f3": "بودجهٔ توکن، خط لولهٔ پژوهش و تولید رسانه",
    "nexus.f4": "نوار سنجش، رد اجرا و فهرست صادقانهٔ ابزارها",
    "nexus.f5": "گاوصندوق کلید AES-GCM · انگلیسی + فارسی (راست‌به‌چپ)",
  },
};

const STORE_KEY = "workspaces.lang";

function detect() {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved === "fa" || saved === "en") return saved;
  } catch {
    /* private mode / storage disabled — fall through to navigator hint */
  }
  const nav = (navigator.language || "en").toLowerCase();
  return nav.startsWith("fa") || nav.startsWith("ar") ? "fa" : "en";
}

function apply(lang) {
  const dict = STRINGS[lang] || STRINGS.en;
  const root = document.documentElement;
  root.lang = lang;
  root.dir = lang === "fa" ? "rtl" : "ltr";

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    const value = dict[key];
    if (!value) return;
    el.textContent = value;
  });

  // The CTA keeps the product name; only the verb is translated.
  document.querySelectorAll('a.cta[href$="/nexus/"]').forEach((a) => setCta(a, dict.open, "Nexus"));

  const badge = document.querySelector("[data-lang-current]");
  if (badge) badge.textContent = lang === "fa" ? "فا" : "EN";

  const btn = document.getElementById("lang");
  if (btn) btn.setAttribute("aria-label", lang === "fa" ? "Switch to English" : "تغییر به فارسی");
}

function setCta(anchor, verb, name) {
  const svg = anchor.querySelector("svg");
  // Rebuild as [text, svg] without trusting any markup from outside this file.
  anchor.textContent = "";
  anchor.append(document.createTextNode(`${verb} ${name}`));
  if (svg) anchor.append(svg);
}

const initial = detect();
apply(initial);

document.getElementById("lang")?.addEventListener("click", () => {
  const next = document.documentElement.lang === "fa" ? "en" : "fa";
  apply(next);
  try {
    localStorage.setItem(STORE_KEY, next);
  } catch {
    /* ignore — preference is best effort */
  }
});

// Keyboard: the whole card is one link target, so Enter/Space on a focused card opens it.
document.querySelectorAll("article.card").forEach((card) => {
  const href = card.querySelector('a.cta[href]')?.getAttribute("href");
  if (!href) return;
  card.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      window.location.assign(href);
    }
  });
});
