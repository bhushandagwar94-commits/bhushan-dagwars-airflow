import React, { useEffect, useRef, useState } from 'react';

/**
 * React Bits-inspired SpotlightCard: subtle cursor-tracking glow on hover.
 */
export function SpotlightCard({
  children,
  className = '',
  spotlightColor = 'rgba(37, 99, 235, 0.12)',
}: {
  children: React.ReactNode;
  className?: string;
  spotlightColor?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--my', `${e.clientY - rect.top}px`);
    el.style.setProperty('--spot', spotlightColor);
  };

  return (
    <div
      ref={ref}
      className={`rb-spotlight ${className}`}
      onMouseMove={handleMove}
    >
      {children}
    </div>
  );
}

/**
 * Smooth animated integer counter for the giant Finger Counter readout (0-10).
 */
export function CountUpNumber({ value }: { value: number | null }) {
  const [pop, setPop] = useState(false);
  const prevRef = useRef<number | null>(null);

  useEffect(() => {
    if (value !== null && value !== prevRef.current) {
      prevRef.current = value;
      setPop(true);
      const t = window.setTimeout(() => setPop(false), 260);
      return () => window.clearTimeout(t);
    }
  }, [value]);

  return (
    <span className={`rb-count ${pop ? 'pop' : ''}`}>
      {value !== null ? value : '—'}
    </span>
  );
}

/**
 * Animated pill tabs with crisp hover & springy active state.
 */
export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon: React.ReactNode;
}

export function AnimatedTabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: TabItem<T>[];
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <nav className="rb-tabs" role="tablist" aria-label="Features">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={active === t.id}
          className={`rb-tab ${active === t.id ? 'active' : ''}`}
          onClick={() => onChange(t.id)}
        >
          <span className="rb-tab-icon">{t.icon}</span>
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  );
}

/**
 * Smooth animated percentage bar for live facial expression blendshapes.
 */
export function AnimatedMeter({
  label,
  value,
  accent = '#2563eb',
}: {
  label: string;
  value: number;
  accent?: string;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
  return (
    <div className="metric-row">
      <span>{label}</span>
      <div className="metric-track">
        <div
          className="metric-fill"
          style={{ width: `${pct}%`, background: accent }}
        />
      </div>
      <b>{pct}%</b>
    </div>
  );
}

/**
 * Crisp pulsing live status badge.
 */
export function PulseBadge({
  live,
  text,
}: {
  live: boolean;
  text: string;
}) {
  return (
    <span className={`rb-pulse ${live ? 'live' : ''}`}>
      <span className="rb-pulse-dot" />
      {text}
    </span>
  );
}
