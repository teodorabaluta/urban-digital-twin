import { useCallback, useEffect, useMemo, useState } from 'react'
import { LanguageContext } from './LanguageContext'
import { LANGUAGES, translations } from './translations'

const STORAGE_KEY = 'language'
const DEFAULT_LANGUAGE = import.meta.env.VITE_DEFAULT_LANGUAGE

function getInitialLanguage() {
  const stored = localStorage.getItem(STORAGE_KEY)
  if (LANGUAGES.includes(stored)) return stored
  if (LANGUAGES.includes(DEFAULT_LANGUAGE)) return DEFAULT_LANGUAGE
  return 'en'
}

function lookup(dictionary, key) {
  return key
    .split('.')
    .reduce((value, part) => (value == null ? value : value[part]), dictionary)
}

export default function LanguageProvider({ children }) {
  const [lang, setLang] = useState(getInitialLanguage)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, lang)
    document.documentElement.lang = lang
    document.title = translations[lang].appName
  }, [lang])

  // Falls back to English, then to the key itself, if a translation is missing
  const t = useCallback(
    (key, params = {}) => {
      const text =
        lookup(translations[lang], key) ?? lookup(translations.en, key)
      if (typeof text !== 'string') return key
      return text.replace(/\{(\w+)\}/g, (_, name) => params[name] ?? '')
    },
    [lang],
  )

  const value = useMemo(() => ({ lang, setLang, t }), [lang, t])

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  )
}
