/** Shared furniture for the entry, waiting room and live table. No game state. */

const TRAY_CHIPS = ['#e2a92b', '#7c3aed', '#1f2937', '#16924c', '#16924c', '#d0213a', '#d0213a', '#e8e4da'];

interface TableSurfaceProps {
  /** Curved felt printing, outer arc first. Omit for a plain felt. */
  print?: readonly [string, string, string];
  /** Hide the printing (e.g. when peers crowd the felt on phones). */
  printHidden?: boolean;
  /** Dealer chip tray and card shoe. */
  furniture?: boolean;
}

export default function TableSurface({ print, printHidden = false, furniture = false }: TableSurfaceProps) {
  return (
    <div className="casino-surface" aria-hidden="true">
      <div className="casino-surface__floor" />
      <div className="casino-surface__rim">
        <div className="casino-surface__felt">
          {print && !printHidden && <FeltPrint lines={print} />}
        </div>
      </div>
      {furniture && (
        <>
          <div className="chip-tray">
            {TRAY_CHIPS.map((color, index) => (
              <span key={index} style={{ '--c': color }} />
            ))}
          </div>
          <div id="card-shoe" className="card-shoe">
            <div className="card-shoe__body" />
            <div className="card-shoe__card" />
            <div className="card-shoe__lip" />
          </div>
        </>
      )}
    </div>
  );
}

function FeltPrint({ lines }: { lines: readonly [string, string, string] }) {
  const [outer, middle, inner] = lines;
  return (
    <svg className="felt-print" viewBox="0 0 800 230" role="presentation">
      <defs>
        <path id="felt-arc-outer" d="M 30 20 Q 400 210 770 20" />
        <path id="felt-arc-middle" d="M 90 78 Q 400 236 710 78" />
        <path id="felt-arc-inner" d="M 165 122 Q 400 252 635 122" />
        <linearGradient id="felt-ink" x1="0" x2="1">
          <stop offset="0" stopColor="#facc15" stopOpacity=".2" />
          <stop offset=".5" stopColor="#fde047" stopOpacity=".42" />
          <stop offset="1" stopColor="#facc15" stopOpacity=".2" />
        </linearGradient>
      </defs>
      <text fill="url(#felt-ink)" fontSize="30" fontWeight="700">
        <textPath href="#felt-arc-outer" startOffset="50%" textAnchor="middle">{outer}</textPath>
      </text>
      <text fill="#fde047" fillOpacity=".26" fontSize="17" fontWeight="700">
        <textPath href="#felt-arc-middle" startOffset="50%" textAnchor="middle">{middle}</textPath>
      </text>
      <text fill="#fde047" fillOpacity=".2" fontSize="14" fontWeight="700">
        <textPath href="#felt-arc-inner" startOffset="50%" textAnchor="middle">◆ {inner} ◆</textPath>
      </text>
    </svg>
  );
}
