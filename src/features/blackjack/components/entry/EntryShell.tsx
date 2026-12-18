'use client';

import type { ReactNode } from 'react';
import LanguageToggle from '@/features/blackjack/components/LanguageToggle';
import { useLanguage } from '@/shared/i18n/useLanguage';
import packageInfo from '../../../../../package.json';

export default function EntryShell({ children, balance }: { children: ReactNode; balance?: number }) {
  const { language, setLanguage, t } = useLanguage();
  return (
    <main className="entry-screen">
      <header className="entry-header">
        {balance !== undefined && (
          <p className="entry-balance">
            <span className="entry-chip" aria-hidden="true" />
            <span className="sr-only">{t.common.balance}</span>
            <strong>{new Intl.NumberFormat(language).format(balance)}</strong> {t.entry.chips}
          </p>
        )}
        <LanguageToggle language={language} onToggle={() => setLanguage(language === 'es' ? 'en' : 'es')} className="entry-language" />
      </header>
      <div className="entry-stage">
        <h1 className="entry-art"><span className="sr-only">Blackjack Online</span></h1>
        <section className="entry-panel">{children}</section>
      </div>
      <div className="entry-suits" aria-hidden="true">♠ <span>♥</span> ♣ <span>♦</span></div>
      <span className="entry-version">v{packageInfo.version}</span>
    </main>
  );
}
