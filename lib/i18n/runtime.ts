"use client";

import {
  DEFAULT_LOCALE,
  LOCALES,
  type Locale,
  translations,
  type TranslationKey,
} from "./translations";

const STORAGE_KEY = "locale";

function readLocale(): Locale {
  if (typeof window === "undefined") {
    return DEFAULT_LOCALE;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw && (LOCALES as readonly string[]).includes(raw)) {
      return raw as Locale;
    }
  } catch {
    // ignore
  }
  return DEFAULT_LOCALE;
}

// For call sites that live outside the React tree (module-level handlers,
// artifact client toasts, etc.) where useI18n() isn't available. Always
// resolves against the current locale at call time.
export function tr(key: TranslationKey): string {
  return translations[readLocale()][key] ?? key;
}
