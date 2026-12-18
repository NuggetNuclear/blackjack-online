import { useLanguage } from '@/shared/i18n/useLanguage';

export default function TableSurface({ showRules, insurance }: { showRules: boolean; insurance: boolean }) {
  const { t } = useLanguage();
  return (
    <div className="casino-surface">
      <div className="stage-paint" aria-hidden />
      {showRules && (
        <svg className="felt-print" viewBox="0 0 800 212">
          <defs>
            <path id="felt-arc-outer" d="M 30 12 Q 400 150 770 12" />
            <path id="felt-arc-middle" d="M 70 81 Q 400 189 730 81" />
            <path id="felt-arc-inner" d="M 110 140 Q 400 220 690 140" />
          </defs>
          <text className="felt-title">
            <textPath href="#felt-arc-outer" startOffset="50%" textAnchor="middle">✦ {t.table.blackjackPays} ✦</textPath>
          </text>
          <text>
            <textPath href="#felt-arc-middle" startOffset="50%" textAnchor="middle">{t.table.dealerStands}</textPath>
          </text>
          {insurance && <text>
            <textPath href="#felt-arc-inner" startOffset="50%" textAnchor="middle">{t.table.insurancePays}</textPath>
          </text>}
        </svg>
      )}
    </div>
  );
}
