import { type ReactNode, useEffect, useState } from 'react';

import { cn } from '@/lib/cn';
import { motionMs } from '@/lib/motion';

export interface PresenceProps {
  /** Whether the content is there. */
  show: boolean;
  children: ReactNode;
  className?: string;
}

type Phase = 'shown' | 'entering' | 'leaving' | 'collapsing' | 'hidden';

/**
 * Something that comes and goes inside a pane (a notice, a banner, an inline
 * error), with the kit's list-item recipes: it opens
 * its gap and rises in (`.sg-item-in`), and leaves by fading and shrinking
 * (`.sg-item-out`), after which its gap closes (`.sg-collapse`). Content
 * that is already there when the pane mounts does not animate.
 *
 * The last content is kept while it leaves, so callers can render
 * `<Presence show={error !== undefined}>{error && <Notice …/>}</Presence>`.
 * It is inert while leaving. Nothing waits for an animation: timers on the
 * kit's timing tokens drive the phases.
 */
export function Presence({ show, children, className }: PresenceProps) {
  const [phase, setPhase] = useState<Phase>(show ? 'shown' : 'hidden');
  const [prevShow, setPrevShow] = useState(show);
  const [content, setContent] = useState<ReactNode>(show ? children : null);
  // Arrived after the pane mounted, so it rises in (and keeps the class, so the
  // animation is not cut when the phase moves on).
  const [arrived, setArrived] = useState(false);

  // Derived state, updated during render.
  if (show && children !== content) setContent(children);
  if (show !== prevShow) {
    setPrevShow(show);
    setPhase(show ? 'entering' : 'leaving');
    if (show) setArrived(true);
  }

  useEffect(() => {
    let timer: number | undefined;
    let frame: number | undefined;
    switch (phase) {
      case 'entering':
        // One frame collapsed, so the gap can open.
        frame = requestAnimationFrame(() => {
          setPhase('shown');
        });
        break;
      case 'leaving':
        timer = window.setTimeout(() => {
          setPhase('collapsing');
        }, motionMs('--motion-item-exit'));
        break;
      case 'collapsing':
        timer = window.setTimeout(() => {
          setPhase('hidden');
          setContent(null);
        }, motionMs('--motion-item-enter'));
        break;
      case 'shown':
      case 'hidden':
        break;
    }
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [phase]);

  if (phase === 'hidden') return null;
  const leaving = phase === 'leaving' || phase === 'collapsing';
  return (
    <div
      className={cn('sg-collapse', className)}
      data-collapsed={phase === 'entering' || phase === 'collapsing' ? '' : undefined}
      inert={leaving}
    >
      <div>
        <div className={leaving ? 'sg-item-out' : arrived ? 'sg-item-in' : undefined}>{content}</div>
      </div>
    </div>
  );
}
