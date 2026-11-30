import type { ReactNode } from 'react';
import tail from '../assets/icons/bubble-tail.svg';
import './SpeechBubble.css';

/** Speech Bubble (43:688): paper body, 3px ink border, hard shadow, tail pointing right at the owl. */
export function SpeechBubble({ children, className, live = false }: { children: ReactNode; className?: string; live?: boolean }) {
  return (
    <div className={`bubble${className ? ` ${className}` : ''}`} role={live ? 'status' : undefined} aria-live={live ? 'polite' : undefined}>
      <span className="bubble__body" aria-hidden="true" />
      <p className="bubble__text">{children}</p>
      <span className="bubble__tail" aria-hidden="true">
        <img src={tail} alt="" width={24.5679} height={25.3883} />
      </span>
    </div>
  );
}
