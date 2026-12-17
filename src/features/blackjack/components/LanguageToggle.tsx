'use client';

import { Language } from '@/shared/i18n/useLanguage';

interface LanguageToggleProps {
  language: Language;
  onToggle: () => void;
  className?: string;
}

export default function LanguageToggle({
  language,
  onToggle,
  className = '',
}: LanguageToggleProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`lang-toggle ${className}`.trim()}
      title={language === 'en' ? 'Cambiar a Español' : 'Switch to English'}
      aria-label={language === 'en' ? 'Switch language to Spanish' : 'Switch language to English'}
    >
      <span aria-hidden="true" data-current={language === 'en'}>EN</span>
      <span aria-hidden="true" data-current={language === 'es'}>ES</span>
    </button>
  );
}
