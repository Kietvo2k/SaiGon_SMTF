import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { baseMessages, type Lang, type MessageTable } from './messages';

export type { Lang, MessageTable } from './messages';

const STORAGE_KEY = 'smtf.lang';

// Nguồn ngoài (ví dụ chuỗi sinh từ catalog ở lát sau) được hook đọc trực tiếp mỗi lần gọi t.
export type MessageSource = Partial<Record<Lang, MessageTable>> | ((lang: Lang) => MessageTable | undefined);

let externalSource: MessageSource | null = null;

export function setMessageSource(source: MessageSource | null): void {
  externalSource = source;
}

function readExternal(lang: Lang): MessageTable {
  if (!externalSource) return {};
  if (typeof externalSource === 'function') {
    try {
      return externalSource(lang) ?? {};
    } catch {
      return {};
    }
  }
  return externalSource[lang] ?? {};
}

export type Translate = (key: string, vars?: Record<string, string | number>) => string;

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>, overrides?: MessageTable): string {
  const table = { ...baseMessages[lang], ...readExternal(lang), ...overrides };
  let text = table[key] ?? baseMessages.vi[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${name}\\}`, 'g'), String(value));
    }
  }
  return text;
}

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  messages?: MessageTable;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'vi',
  setLang: () => {},
  toggleLang: () => {}
});

function initialLang(fallback?: Lang): Lang {
  if (fallback) return fallback;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'vi' || saved === 'en') return saved;
  } catch {
    /* bộ nhớ bị chặn: dùng mặc định */
  }
  return 'vi';
}

interface I18nProviderProps {
  children: ReactNode;
  initialLang?: Lang;
  messages?: MessageTable;
  source?: MessageSource;
}

export function I18nProvider({ children, initialLang: fallbackLang, messages, source }: I18nProviderProps) {
  const [lang, setLangState] = useState<Lang>(() => initialLang(fallbackLang));

  if (source !== undefined) setMessageSource(source);

  useEffect(() => {
    try {
      document.documentElement.lang = lang;
    } catch {
      /* không có DOM */
    }
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* bộ nhớ bị chặn */
    }
  }, [lang]);

  const setLang = useCallback((next: Lang) => setLangState(next), []);
  const toggleLang = useCallback(() => setLangState(current => (current === 'vi' ? 'en' : 'vi')), []);
  const value = useMemo(() => ({ lang, setLang, toggleLang, messages }), [lang, setLang, toggleLang, messages]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT() {
  const { lang, setLang, toggleLang, messages } = useContext(I18nContext);
  const t = useCallback<Translate>(
    (key, vars) => translate(lang, key, vars, messages),
    [lang, messages]
  );
  return { t, lang, setLang, toggleLang };
}
