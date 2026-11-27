const COLOR = { safe: "var(--safe)", mixed: "var(--caution)", risk: "var(--danger)" };
export const LEVEL_TEXT = { safe: "Low risk", mixed: "Moderate risk", risk: "High risk" };
export const levelColor = (l) => COLOR[l] || COLOR.safe;

// The score from 0 to 100 drawn as a ring. Higher is safer.
export default function SafetyRing({ score, level, size = 54 }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={`Safety score ${score} out of 100, ${LEVEL_TEXT[level]}`}>
      <svg viewBox="0 0 48 48" width={size} height={size}>
        <circle cx="24" cy="24" r={r} fill="none" stroke="var(--line)" strokeWidth="5" />
        <circle cx="24" cy="24" r={r} fill="none" stroke={levelColor(level)} strokeWidth="5" strokeLinecap="round"
          strokeDasharray={`${(c * score) / 100} ${c}`} transform="rotate(-90 24 24)" />
      </svg>
      <span>{score}</span>
    </div>
  );
}
