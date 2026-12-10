import { describe, expect, it } from 'vitest';
import { isolateForBidi, textDirection } from './locale-meta.js';

describe('textDirection', () => {
  it('returns ltr for European LTR locales', () => {
    expect(textDirection('en')).toBe('ltr');
    expect(textDirection('de')).toBe('ltr');
    expect(textDirection('fr')).toBe('ltr');
    expect(textDirection('pt-BR')).toBe('ltr');
  });

  it('returns ltr for CJK locales (LTR despite the writing system being more complex)', () => {
    expect(textDirection('ja')).toBe('ltr');
    expect(textDirection('ko')).toBe('ltr');
    expect(textDirection('zh-Hans')).toBe('ltr');
  });

  it('returns rtl for Arabic, Hebrew, Persian, Urdu', () => {
    expect(textDirection('ar')).toBe('rtl');
    expect(textDirection('he')).toBe('rtl');
    expect(textDirection('fa')).toBe('rtl');
    expect(textDirection('ur')).toBe('rtl');
  });

  it('honors the primary subtag so regional variants of RTL locales are detected', () => {
    expect(textDirection('ar-EG')).toBe('rtl');
    expect(textDirection('AR-SA')).toBe('rtl');
  });

  it('defaults unknown locales to ltr (safe fallback)', () => {
    expect(textDirection('xx')).toBe('ltr');
    expect(textDirection('made-up')).toBe('ltr');
  });
});

describe('isolateForBidi', () => {
  it('returns the display unchanged for LTR locales', () => {
    expect(isolateForBidi('wenn', 'de')).toBe('wenn');
    expect(isolateForBidi('もし', 'ja')).toBe('もし'); // Japanese is LTR
  });

  it('wraps the display with FSI/PDI markers for RTL locales', () => {
    const result = isolateForBidi('إذا', 'ar');
    expect(result.startsWith('⁨')).toBe(true);
    expect(result.endsWith('⁩')).toBe(true);
    expect(result.length).toBe('إذا'.length + 2);
  });

  it('wraps Hebrew, Persian, and Urdu displays consistently', () => {
    for (const locale of ['he', 'fa', 'ur']) {
      const wrapped = isolateForBidi('test', locale);
      expect(wrapped.startsWith('⁨')).toBe(true);
      expect(wrapped.endsWith('⁩')).toBe(true);
    }
  });
});
