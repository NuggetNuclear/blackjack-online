// Stagger two curtains of tokens. Leave the hands and the controls unobstructed.
const drops = Array.from({ length: 20 }, (_, index) => ({
  left: (index % 2 ? 70 : 1) + (index * 13) % 29,
  delay: (index * 73) % 900,
  duration: 1450 + (index * 157) % 900,
  suit: ['♣', '♥', '♠', '♦'][index % 4],
}));

export function MoneyRain({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div className="token-rain" aria-hidden>
      {drops.map(({ left, delay, duration, suit }) => (
        <span key={left} style={{ left: left + '%', animationDelay: delay + 'ms', animationDuration: duration + 'ms' }}>
          <i>{suit}</i>
        </span>
      ))}
    </div>
  );
}

export function LoseVignette({ active }: { active: boolean }) {
  return active ? <div className="loss-shade" aria-hidden /> : null;
}
