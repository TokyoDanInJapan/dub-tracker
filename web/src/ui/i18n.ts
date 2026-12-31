// Interface language. The English text is the key, and a missing translation falls back to it.
// The language is read once at start-up, and changing it reloads the page (the song is autosaved
// first), so no part of the interface has to rebuild itself in the new language.
import { JA } from "./i18n/ja.ts";

export type Lang = "en" | "ja";
export const LANG_KEY = "dubtracker.lang";
export const LANGS: readonly (readonly [Lang, string])[] = [["en", "English"], ["ja", "日本語"]];

function initialLang(): Lang {
  if (typeof window === "undefined") return "en"; // Node tools and tests run in English
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === "en" || saved === "ja") return saved;
  } catch { /* storage blocked, or no localStorage outside a browser */ }
  return typeof navigator !== "undefined" && navigator.language?.startsWith("ja") ? "ja" : "en";
}

export const lang: Lang = initialLang();

/**
 * Translates `en`, then fills its {name} placeholders from `vars`. Always pass the English text as a
 * literal, so that the completeness test in i18n.test.ts can find it.
 */
export function t(en: string, vars?: Record<string, string | number>): string {
  const s = lang === "ja" ? JA[en] ?? en : en;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
