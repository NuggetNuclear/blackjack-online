'use client';

interface ChipProps {
  value: number;
  onClick?: () => void;
  disabled?: boolean;
  label?: string;
}

const DARK_INK = new Set([1, 5000]);
const DENOMINATIONS = [5000, 500, 100, 25, 5, 1] as const;
const MAX_VISIBLE_CHIPS = 7;

export function chipLabel(value: number): string {
  return value >= 1000 ? `${value / 1000}K` : String(value);
}

function chipClass(value: number): string {
  return `chip chip-${value}${DARK_INK.has(value) ? ' chip--ink-dark' : ''}`;
}

export default function Chip({ value, onClick, disabled, label }: ChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={chipClass(value)}
      aria-label={label ?? `$${value}`}
    >
      <span className="chip__label" aria-hidden="true">{chipLabel(value)}</span>
    </button>
  );
}

/** Breaks a wager into casino denominations, largest first. */
function breakdown(total: number): number[] {
  const chips: number[] = [];
  let remaining = total;
  for (const denom of DENOMINATIONS) {
    while (remaining >= denom && chips.length < 40) {
      chips.push(denom);
      remaining -= denom;
    }
  }
  return chips;
}

/** A physical chip pile sitting inside a betting circle. */
export function ChipStack({ total, small = false }: { total: number; small?: boolean }) {
  const chips = total > 0 ? breakdown(total).slice(0, MAX_VISIBLE_CHIPS) : [];
  const step = small ? 3 : 4;

  return (
    <div className={`bet-spot${small ? ' bet-spot--sm' : ''}`}>
      {chips.length > 0 && (
        <>
          <div className="chip-stack" style={{ transform: `translateY(${((chips.length - 1) * step) / 2}px)` }}>
            {chips.toReversed().map((denom, index) => (
              <span
                key={`${denom}-${index}`}
                className={`${chipClass(denom)} animate-chip-slide`}
                style={{
                  bottom: `${index * step}px`,
                  zIndex: index,
                  animationDelay: `${index * 0.04}s`,
                  animationFillMode: 'backwards',
                }}
              />
            ))}
          </div>
          <span className="bet-spot__amount">${total.toLocaleString()}</span>
        </>
      )}
    </div>
  );
}
