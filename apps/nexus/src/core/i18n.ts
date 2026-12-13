import type { Lang } from "./types";

// English strings are their own keys; only translations are listed. Missing keys fall back to English.
const fa: Record<string, string> = {
  Chat: "گفتگو", Agents: "ایجنت‌ها", "Agent Graph": "گراف ایجنت", Providers: "ارائه‌دهندگان", Research: "پژوهش", Repository: "مخزن", Media: "رسانه", "Skills & Tools": "مهارت‌ها و ابزارها",
  Usage: "مصرف", Settings: "تنظیمات", Projects: "پروژه‌ها", "New chat": "گفتگوی جدید", "New project": "پروژه جدید", "Recent chats": "گفتگوهای اخیر", Send: "ارسال", Stop: "توقف",
  "Type a message…": "پیام خود را بنویسید…", Model: "مدل", Provider: "ارائه‌دهنده", Reasoning: "استدلال", Mode: "حالت", Auto: "خودکار", "Auto (smart routing)": "خودکار (مسیریابی هوشمند)",
  Save: "ذخیره", Cancel: "لغو", Delete: "حذف", Edit: "ویرایش", Duplicate: "تکثیر", Add: "افزودن", Close: "بستن", Copy: "کپی", Copied: "کپی شد", Search: "جستجو", Run: "اجرا",
  Appearance: "ظاهر", Theme: "پوسته", Dark: "تیره", Light: "روشن", Language: "زبان", Accent: "رنگ تاکیدی", Density: "تراکم", "Font size": "اندازه قلم", Compact: "فشرده", Comfortable: "راحت",
  "Add provider": "افزودن ارائه‌دهنده", "API key": "کلید API", "Test connection": "تست اتصال", "Fetch models": "دریافت مدل‌ها", "Base URL": "نشانی پایه", Enabled: "فعال", Models: "مدل‌ها",
  "Create agent": "ساخت ایجنت", Templates: "قالب‌ها", Tools: "ابزارها", Skills: "مهارت‌ها", Memory: "حافظه", Limits: "محدودیت‌ها", Permissions: "دسترسی‌ها", Identity: "هویت", Intelligence: "هوش",
  Instructions: "دستورالعمل‌ها", "System prompt": "پرامپت سیستم", Name: "نام", Description: "توضیح", Role: "نقش", Category: "دسته", Temperature: "دما", "Max output tokens": "حداکثر توکن خروجی",
  "Run graph": "اجرای گراف", Objective: "هدف", "Token usage": "مصرف توکن", "Total cost": "هزینه کل", Today: "امروز", Estimated: "تخمینی", Actual: "واقعی",
  Approve: "تأیید", Deny: "رد", "Approval required": "نیازمند تأیید", Lock: "قفل", Unlock: "بازکردن قفل", Export: "خروجی", Import: "ورودی", "Context usage": "مصرف زمینه", Activity: "فعالیت",
  Attachments: "پیوست‌ها", "Image generation": "تولید تصویر", "Video generation": "تولید ویدئو", Generate: "تولید", Prompt: "پرامپت", Unknown: "نامشخص", Unavailable: "ناموجود",
  "Deep research": "پژوهش عمیق", Report: "گزارش", Sources: "منابع", "Add repository": "افزودن مخزن", Branch: "شاخه", Files: "فایل‌ها", Index: "ایندکس", Diff: "تفاوت‌ها",
  "Session only": "فقط نشست", "Encrypted vault": "گاوصندوق رمزنگاری‌شده", Passphrase: "گذرواژه", "Welcome": "خوش آمدید", Browser: "مرورگر", Regenerate: "تولید دوباره",
  "Add your first provider to start chatting": "برای شروع، اولین ارائه‌دهنده را اضافه کنید", Workspace: "فضای کار", Data: "داده‌ها", Privacy: "حریم خصوصی",
};
const dicts: Record<Lang, Record<string, string>> = { en: {}, fa };
export const translate = (lang: Lang, k: string) => dicts[lang][k] ?? k;
export const dirOf = (lang: Lang) => (lang === "fa" ? "rtl" : "ltr");
