import { describe, expect, it } from 'vitest';
import { detectLocale, LOCALES, translator } from './i18n';
import { en } from './locales/en';

describe('i18n', () => {
  it('picks the first supported browser language', () => {
    expect(detectLocale(['pt-BR', 'en'])).toBe('pt');
    expect(detectLocale(['nl-NL', 'de-CH'])).toBe('de');
    expect(detectLocale(['nl'])).toBe('en');
    expect(detectLocale([])).toBe('en');
  });

  it('interpolates parameters', () => {
    expect(translator('fr')('gyro.found', { count: 12 })).toBe('Gyro · 12 mesures');
    expect(translator('en')('export.all', { duration: '00:10.0' })).toBe('Everything (00:10.0)');
  });

  it('every locale translates every key, with the same placeholders', () => {
    const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const [code, { messages }] of Object.entries(LOCALES)) {
      for (const key of Object.keys(en) as Array<keyof typeof en>) {
        expect(messages[key], `${code}.${key}`).toBeTruthy();
        expect(placeholders(messages[key]), `${code}.${key}`).toBe(placeholders(en[key]));
      }
    }
  });
});
