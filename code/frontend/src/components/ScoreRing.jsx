import { LEVEL_COLOR } from "../lib/nav.js";

/** Circular safety score: the arc fills in proportion to the score and is coloured by risk level. */
export default function ScoreRing({ score, level, size = 52 }) {
  const stroke = Math.max(4, size / 10);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const color = LEVEL_COLOR[level] || LEVEL_COLOR.mixed;
  return (
    <div className="score-ring" style={{ width: size, height: size }} role="img" aria-label={`Safety score ${score} out of 100`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e9e6da" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${(c * score) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <span style={{ fontSize: size * 0.34 }}>{score}</span>
    </div>
  );
}
