import { LOCALES, useI18n, type Locale } from '../i18n/i18n';
import { Icon } from './Icon';

export function LanguagePicker() {
  const { locale, setLocale, t } = useI18n();
  return (
    <label className="lang" title={t('language')}>
      <Icon name="globe" />
      <select value={locale} onChange={(e) => setLocale(e.target.value as Locale)} aria-label={t('language')}>
        {(Object.keys(LOCALES) as Locale[]).map((code) => <option key={code} value={code}>{LOCALES[code].name}</option>)}
      </select>
    </label>
  );
}
