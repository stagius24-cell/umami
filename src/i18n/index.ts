import type { UiLanguage } from '@shared/types/domain';
import { en, type TranslationDict } from './en';
import { vi } from './vi';

export type { TranslationDict };

export function getTranslations(lang: UiLanguage): TranslationDict {
  return lang === 'vi' ? vi : en;
}
