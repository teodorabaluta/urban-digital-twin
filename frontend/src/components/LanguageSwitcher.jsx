import { useLanguage } from '../languages/LanguageContext'
import { LANGUAGES } from '../languages/translations'

function LanguageSwitcher({ className = '' }) {
  const { lang, setLang, t } = useLanguage()

  return (
    <div
      className={`language-switcher ${className}`}
      role="group"
      aria-label={t('language')}
    >
      {LANGUAGES.map((code) => (
        <button
          key={code}
          type="button"
          className={code === lang ? 'active' : ''}
          aria-pressed={code === lang}
          onClick={() => setLang(code)}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  )
}

export default LanguageSwitcher
