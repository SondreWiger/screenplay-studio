import type { CSSProperties, ReactNode } from 'react';

// Landing-page motion in plain CSS (see .lp-* in globals.css). These used to be
// framer-motion components that rendered everything at opacity 0 until the JS
// bundle had loaded and hydrated, so the headline - the page's largest paint -
// waited on JavaScript. Now the HTML is visible as soon as it arrives; the
// reveals run on scroll where the browser supports scroll-driven animations,
// and nothing moves for people who ask for reduced motion.

/** Fades content up as it scrolls into view. */
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number; y?: number }) {
  return <div className={`lp-reveal ${className ?? ''}`} style={delay ? ({ animationDelay: `${delay}s` } as CSSProperties) : undefined}>{children}</div>;
}

/** Children reveal one after another as the group scrolls into view. */
export function RevealGroup({ children, className }: { children: ReactNode; className?: string; stagger?: number }) {
  return <div className={className}>{children}</div>;
}

export function RevealItem({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`lp-reveal ${className ?? ''}`}>{children}</div>;
}

/** The WRITE. PLAN. PRODUCE. display lines, rising in one after another on load. */
export function HeroLines({ lines }: { lines: { text: string; className?: string; style?: CSSProperties }[] }) {
  return (
    <>
      {lines.map((l, i) => (
        <span key={l.text} className="block overflow-hidden pb-[0.04em]">
          <span className={`lp-rise block ${l.className ?? ''}`} style={{ ...l.style, animationDelay: `${0.1 + i * 0.12}s` }}>{l.text}</span>
        </span>
      ))}
    </>
  );
}
