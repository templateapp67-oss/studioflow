import React, {useEffect, useRef, useState} from 'react';
import {Heart, Star, Zap} from 'lucide-react';

const shapes = {star: Star, heart: Heart, bolt: Zap};
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? Math.round(value) : min));

export const REVIEW_RATING_LABELS = ['Poor', 'Fair', 'Good', 'Great', 'Superb'];

export type PeekRatingProps = {
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
  onPreview?: (value: number | null) => void;
  count?: number;
  shape?: keyof typeof shapes;
  icon?: React.ReactNode;
  labels?: string[];
  activeColor?: string;
  idleColor?: string;
  tipColor?: string;
  tipTextColor?: string;
  size?: number;
  lift?: number;
  magnify?: number;
  riseDuration?: number;
  popScale?: number;
  showTip?: boolean;
  allowClear?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
};

/** PeekRating interaction adapted from the supplied React Bits example.
 *  Uses StudioFlow's existing Lucide dependency and scoped styles.
 */
export default function PeekRating({
  value: controlled, defaultValue = 0, onChange, onPreview,
  count: requestedCount = 5, shape = 'star', icon, labels = [],
  activeColor = '#ffb627', idleColor = '#52525b', tipColor = '#202023',
  tipTextColor = '#f5f5f5', size = 28, lift = 6, magnify = 1.15,
  riseDuration = 320, popScale = 1.3, showTip = true, allowClear = true,
  readOnly = false, disabled = false, ariaLabel = 'Rating', className = '',
}: PeekRatingProps) {
  const count = clamp(requestedCount, 1, 100);
  const [inner, setInner] = useState(defaultValue);
  const value = clamp(controlled ?? inner, 0, count);
  const interactive = !readOnly && !disabled;
  const [preview, setPreview] = useState<number | null>(null);
  const previewRef = useRef<number | null>(null);
  const pressing = useRef<number | null>(null);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const glyphs = useRef<Array<HTMLSpanElement | null>>([]);
  const callback = useRef(onPreview);
  callback.current = onPreview;

  function updatePreview(next: number | null) {
    if (previewRef.current === next) return;
    previewRef.current = next;
    setPreview(next);
    callback.current?.(next);
  }

  function reset() {
    pressing.current = null;
    updatePreview(null);
  }

  useEffect(() => {
    reset();
  }, [interactive, count]);
  useEffect(() => {
    const visibility = () => { if (document.hidden) reset(); };
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('blur', reset);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  function commit(next: number, toggle = false, pop = false) {
    if (!interactive) return;
    const checked = toggle && allowClear && next === value ? 0 : clamp(next, allowClear ? 0 : 1, count);
    if (controlled === undefined) setInner(checked);
    updatePreview(null);
    onChange?.(checked);
    const glyph = glyphs.current[checked - 1];
    if (pop && glyph?.animate && popScale > 1 &&
        !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      glyph.getAnimations?.().forEach(animation => animation.cancel());
      glyph.animate([
        {transform: 'scale(1)'},
        {transform: `scale(${popScale})`, offset: .35},
        {transform: 'scale(1)'},
      ], {duration: 300, easing: 'cubic-bezier(.23,1,.32,1)'});
    }
  }

  function pointerValue(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || e.clientX < rect.left || e.clientX > rect.right ||
        e.clientY < rect.top || e.clientY > rect.bottom) return null;
    const slot = Math.min(count - 1, Math.floor((e.clientX - rect.left) / rect.width * count));
    return getComputedStyle(e.currentTarget).direction === 'rtl' ? count - slot : slot + 1;
  }

  function handleKey(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (!interactive) return;
    const rtl = (e.key === 'ArrowRight' || e.key === 'ArrowLeft') &&
      getComputedStyle(e.currentTarget).direction === 'rtl';
    let next: number;
    switch (e.key) {
      case 'ArrowRight': next = value + (rtl ? -1 : 1); break;
      case 'ArrowLeft': next = value + (rtl ? 1 : -1); break;
      case 'ArrowUp': next = value + 1; break;
      case 'ArrowDown': next = value - 1; break;
      case 'Home': next = 1; break;
      case 'End': next = count; break;
      case 'Delete': case 'Backspace':
        if (!allowClear) return;
        next = 0; break;
      default: return; // Space and Enter use the native button click.
    }
    e.preventDefault();
    next = clamp(next, allowClear ? 0 : 1, count);
    commit(next);
    buttons.current[Math.max(1, next) - 1]?.focus();
  }

  const hovering = interactive && preview !== null && preview <= count ? preview : null;
  const shown = hovering ?? value;
  const Glyph = shapes[shape] || Star;
  const style = {
    '--pr-active': activeColor, '--pr-idle': idleColor, '--pr-tip': tipColor,
    '--pr-tip-text': tipTextColor, '--pr-size': `${size}px`,
    '--pr-slot': `${Math.max(44, Math.round(size * 1.22))}px`,
    '--pr-room': interactive && showTip ? `${Math.max(30, size * .75) + Math.max(0, lift) + 5}px` : '0px',
    '--pr-rise': `${Math.max(0, riseDuration)}ms`,
  } as React.CSSProperties;

  const glyph = (slot: number) => {
    const lifted = hovering !== null && slot <= hovering;
    return <span className="peek-rating__lift" style={{
      transform: lifted ? `translateY(${-lift * Math.max(.25, 1 - (hovering - slot) * .22)}px) scale(${slot === hovering ? magnify : 1})` : undefined,
    }}>
      <span ref={el => {glyphs.current[slot - 1] = el;}} className="peek-rating__glyph" data-lit={slot <= shown} aria-hidden="true">
        {icon ?? <Glyph size={size} fill={slot <= shown ? 'currentColor' : 'none'} strokeWidth={1.5}/>}
      </span>
    </span>;
  };

  return <div className={`peek-rating ${className}`.trim()} style={style}
    role={readOnly ? 'img' : 'radiogroup'}
    aria-label={readOnly ? `${ariaLabel}: ${value} of ${count}` : ariaLabel}
    aria-disabled={disabled || undefined}>
    <div className="peek-rating__row"
      onPointerDown={e => {
        if (!interactive || e.button !== 0 || pressing.current !== null) return;
        pressing.current = e.pointerId;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture unavailable */ }
        updatePreview(pointerValue(e));
      }}
      onPointerMove={e => {
        if (!interactive || (pressing.current !== null ? pressing.current !== e.pointerId : e.pointerType !== 'mouse')) return;
        updatePreview(pointerValue(e));
      }}
      onPointerUp={e => {
        if (pressing.current !== e.pointerId) return;
        pressing.current = null;
        const next = pointerValue(e);
        if (next !== null) {
          commit(next, true, true);
          if (e.pointerType === 'mouse') buttons.current[next - 1]?.focus({preventScroll: true});
        } else updatePreview(null);
      }}
      onPointerCancel={e => {if (pressing.current === e.pointerId) reset();}}
      onLostPointerCapture={e => {if (pressing.current === e.pointerId) reset();}}
      onPointerLeave={() => {if (pressing.current === null) updatePreview(null);}}>
      {interactive && showTip && <span className="peek-rating__tip" aria-hidden="true"
        data-show={hovering !== null} style={{insetInlineStart: `${(((hovering ?? value) || 1) - .5) * 100 / count}%`}}>
        {labels[(hovering ?? value) - 1] || String(hovering ?? value)}
      </span>}
      {Array.from({length: count}, (_, index) => {
        const slot = index + 1;
        const label = `${slot} of ${count}${labels[index] ? `, ${labels[index]}` : ''}`;
        return readOnly
          ? <span key={slot} className="peek-rating__star" aria-hidden="true">{glyph(slot)}</span>
          : <button key={slot} ref={el => {buttons.current[index] = el;}}
            type="button" className="peek-rating__star" role="radio" aria-label={label}
            aria-checked={slot === value} disabled={disabled}
            tabIndex={interactive && slot === (value || 1) ? 0 : -1}
            onKeyDown={handleKey}
            onClick={e => {if (e.detail === 0) commit(slot, true);}}>
            {glyph(slot)}
          </button>;
      })}
    </div>
  </div>;
}
