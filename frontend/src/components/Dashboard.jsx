import LanguageSwitcher from './LanguageSwitcher'
import { useLanguage } from '../languages/LanguageContext'

const MODULES = ['risk', 'traffic', 'environment', 'emergency']

function Dashboard({ setActiveModule }) {
  const { t } = useLanguage()

  return (
    <div className="dashboard-page">
      <LanguageSwitcher className="dashboard-language" />
      <div className="dashboard-overlay">
        <div className="dashboard-content">
          <h1>{t('appName')}</h1>
          <p>{t('dashboard.subtitle')}</p>

          <div className="module-grid">
            {MODULES.map((module) => (
              <button key={module} onClick={() => setActiveModule(module)}>
                <h2>{t(`dashboard.${module}.title`)}</h2>
                <p>{t(`dashboard.${module}.text`)}</p>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export default Dashboard
