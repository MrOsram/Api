/* Launcher behaviour: EN / FA language switch + persisted preference.
   No dependencies — this page must load instantly on a slow phone. */

const STRINGS = {
  en: {
    eyebrow: "TWO BUILDS · ONE REPO",
    title: "Choose your workspace",
    lede: "Both are complete, offline-capable multi-agent AI consoles. Keys, chats and graphs stay in your browser. Pick a model to open it — you can always come back here.",
    open: "Open",
    hint: "Tip: on a phone, add this page to your home screen — both workspaces are full-screen and touch-ready.",
    foot: "Bring your own API keys · nothing leaves your device",
    "nexus.sub": "Multi-agent AI workspace",
    "nexus.f1": "Model picker per chat, agent and run · 20+ providers",
    "nexus.f2": "Agent Studio, graph orchestrator with approval gates",
    "nexus.f3": "Token budgeting, research pipelines, media generation",
    "nexus.f4": "AES-GCM key vault · English + Persian (RTL)",
    "astra.sub": "Multi-agent control console",
    "astra.f1": "Instrument strip: live tokens, cost and provider health",
    "astra.f2": "Graph canvas, wire nodes, run logs and validation",
    "astra.f3": "Vellum / ink-board themes, compact density",
    "astra.f4": "English + Persian (RTL) · keyboard-first console",
  },
  fa: {
    eyebrow: "دو نسخه · یک مخزن",
    title: "فضای کارت را انتخاب کن",
    lede: "هر دو، کنسول‌های کامل و آفلاین‌پذیرِ چندعاملهٔ هوش مصنوعی هستند. کلیدها، گفتگوها و گراف‌ها در مرورگر خودت می‌مانند. یکی را انتخاب کن تا باز شود — هر وقت بخواهی می‌توانی به این صفحه برگردی.",
    open: "باز کن",
    hint: "نکته: روی گوشی این صفحه را به صفحهٔ اصلی اضافه کن — هر دو فضا کاملاً تمام‌صفحه و لمسی هستند.",
    foot: "کلید API خودت را بیاور · هیچ داده‌ای از دستگاهت خارج نمی‌شود",
    "nexus.sub": "فضای کار چندعاملهٔ هوش مصنوعی",
    "nexus.f1": "انتخاب مدل برای هر گفتگو، عامل و اجرا · بیش از ۲۰ سرویس‌دهنده",
    "nexus.f2": "استودیوی عامل‌ها و ارکستراتور گراف با دروازهٔ تأیید",
    "nexus.f3": "بودجهٔ توکن، خط لولهٔ پژوهش و تولید رسانه",
    "nexus.f4": "گاوصندوق کلید AES-GCM · انگلیسی + فارسی (راست‌به‌چپ)",
    "astra.sub": "کنسول کنترل چندعامله",
    "astra.f1": "نوار ابزار: توکن، هزینه و سلامت سرویس‌دهنده به‌صورت زنده",
    "astra.f2": "بوم گراف، سیم‌کشی گره‌ها، گزارش اجرا و اعتبارسنجی",
    "astra.f3": "پوسته‌های کاغذی / تخته‌سیاه، چیدمان فشرده",
    "astra.f4": "انگلیسی + فارسی (راست‌به‌چپ) · کنسول مبتنی بر صفحه‌کلید",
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

  // CTA labels: "Open Nexus" / "Open Astra" keep their product name.
  document.querySelectorAll('a.cta[href$="/nexus/"]').forEach((a) => setCta(a, dict.open, "Nexus"));
  document.querySelectorAll('a.cta[href$="/astra/"]').forEach((a) => setCta(a, dict.open, "Astra"));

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
