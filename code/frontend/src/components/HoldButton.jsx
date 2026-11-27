import { useEffect, useRef, useState } from "react";

// A button that only fires after being held, so it cannot be triggered by accident in a pocket.
export default function HoldButton({ onComplete, ms = 3000, disabled = false, className = "", children, hint }) {
  const [progress, setProgress] = useState(0);
  const timer = useRef(null);
  const stop = () => { clearInterval(timer.current); timer.current = null; setProgress(0); };
  const start = () => {
    if (disabled || timer.current) return;
    const t0 = Date.now();
    timer.current = setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / ms);
      setProgress(p);
      if (p >= 1) { stop(); onComplete(); }
    }, 40);
  };
  useEffect(() => () => clearInterval(timer.current), []);
  return (
    <button
      type="button" className={`hold ${className}`} disabled={disabled}
      onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => (e.key === " " || e.key === "Enter") && !e.repeat && start()} onKeyUp={stop} onBlur={stop}
    >
      <span>{children}</span>
      {hint && <small>{hint}</small>}
      <i className="hold-bar" style={{ width: `${progress * 100}%` }} />
    </button>
  );
}
