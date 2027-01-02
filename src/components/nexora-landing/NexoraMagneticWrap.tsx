import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import './nexoraMagneticWrap.css';

type Props = {
  children: ReactNode;
  /** Stable test/diagnostic name; this is not an accessibility label. */
  target: string;
  /** Preserve full-width pricing actions without changing their measured dimensions. */
  block?: boolean;
  maxOffset?: number;
  activationRadius?: number;
};

/**
 * Opt-in mouse-only magnetic motion for selected NEXORA conversion actions.
 * The transformed element is decorative; the real anchor/button remains the
 * untouched child and continues to own its focus, click and navigation.
 */
export function NexoraMagneticWrap({
  children,
  target,
  block = false,
  maxOffset = 8,
  activationRadius = 24,
}: Props) {
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined') return undefined;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)');
    const distance = Math.min(10, Math.max(0, maxOffset));
    const radius = Math.min(40, Math.max(0, activationRadius));
    let currentX = 0;
    let currentY = 0;
    let pending: { x: number; y: number; active: boolean } | null = null;
    let frame = 0;
    let scrollTimer: ReturnType<typeof window.setTimeout> | null = null;
    let scrolling = false;

    const applyPending = () => {
      frame = 0;
      if (!pending) return;
      currentX = pending.x;
      currentY = pending.y;
      root.style.setProperty('--nx-magnetic-x', `${currentX.toFixed(2)}px`);
      root.style.setProperty('--nx-magnetic-y', `${currentY.toFixed(2)}px`);
      root.dataset.magneticActive = String(pending.active);
      pending = null;
    };

    const schedule = (x: number, y: number, active: boolean) => {
      pending = { x, y, active };
      if (!frame) frame = window.requestAnimationFrame(applyPending);
    };

    const reset = () => schedule(0, 0, false);

    const onPointerMove = (event: PointerEvent) => {
      const hasTouchInput = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
      if (event.pointerType !== 'mouse' || event.buttons !== 0 || scrolling || reducedMotion?.matches
        || !finePointer?.matches || hasTouchInput) {
        reset();
        return;
      }

      const rect = root.getBoundingClientRect();
      // Remove the previous visual offset to calculate against the stable,
      // untransformed button box rather than following our own movement.
      const left = rect.left - currentX;
      const top = rect.top - currentY;
      const right = left + rect.width;
      const bottom = top + rect.height;
      if (event.clientX < left - radius || event.clientX > right + radius
        || event.clientY < top - radius || event.clientY > bottom + radius) {
        reset();
        return;
      }

      const halfWidth = Math.max(1, rect.width / 2 + radius);
      const halfHeight = Math.max(1, rect.height / 2 + radius);
      const centreX = left + rect.width / 2;
      const centreY = top + rect.height / 2;
      const x = Math.max(-1, Math.min(1, (event.clientX - centreX) / halfWidth)) * distance;
      const y = Math.max(-1, Math.min(1, (event.clientY - centreY) / halfHeight)) * distance;
      const active = Math.abs(x) + Math.abs(y) > 0.35;
      schedule(x, y, active);
    };

    const onPointerDown = () => reset();
    const onScroll = () => {
      scrolling = true;
      reset();
      if (scrollTimer !== null) window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => {
        scrolling = false;
        scrollTimer = null;
      }, 140);
    };
    const onResize = () => reset();
    const onMotionPreferenceChange = (event: MediaQueryListEvent) => {
      if (event.matches) reset();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onResize);
    reducedMotion?.addEventListener?.('change', onMotionPreferenceChange);
    finePointer?.addEventListener?.('change', onMotionPreferenceChange);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
      reducedMotion?.removeEventListener?.('change', onMotionPreferenceChange);
      finePointer?.removeEventListener?.('change', onMotionPreferenceChange);
      if (frame) window.cancelAnimationFrame(frame);
      if (scrollTimer !== null) window.clearTimeout(scrollTimer);
      root.style.removeProperty('--nx-magnetic-x');
      root.style.removeProperty('--nx-magnetic-y');
      delete root.dataset.magneticActive;
    };
  }, [activationRadius, maxOffset]);

  return (
    <span
      ref={rootRef}
      className={`nx-magnetic-wrap${block ? ' nx-magnetic-wrap--block' : ''}`}
      data-nexora-magnetic={target}
      data-magnetic-active="false"
    >
      {children}
    </span>
  );
}

export default NexoraMagneticWrap;
