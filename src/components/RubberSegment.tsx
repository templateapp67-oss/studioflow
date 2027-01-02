import React, { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

type Item<V extends string> = V | { value: V; label: ReactNode };
type Props<V extends string> = {
  items: readonly Item<V>[];
  value: V;
  onChange: (value: V, index: number) => void;
  'aria-label': string;
  role?: 'tablist' | 'radiogroup' | 'group';
  disabled?: boolean;
  draggable?: boolean;
  className?: string;
  minSlotWidth?: number;
  tabIdPrefix?: string;
  ariaControls?: string;
  /** Ignore repeat selections while the committed indicator spring settles. */
  selectionLockMs?: number;
};

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
type Drag = { id: number; startX: number; startIndex: number; width: number; moved: boolean; target: HTMLButtonElement };

/** Controlled, equal-slot rubber selection. Only the committed value changes the real view. */
export function RubberSegment<V extends string>({
  items, value, onChange, 'aria-label': label, role = 'radiogroup', disabled = false,
  draggable = true, className = '', minSlotWidth = 76, tabIdPrefix, ariaControls, selectionLockMs = 0,
}: Props<V>) {
  const list = items.map(item => typeof item === 'string' ? {value:item, label:item} : item);
  const count = list.length;
  const selected = list.findIndex(item => item.value === value);
  const [dragPosition, setDragPosition] = useState<number | null>(null);
  const [isSelectionLocked, setIsSelectionLocked] = useState(false);
  const selectionLock = useRef(false);
  const selectionLockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  useEffect(() => {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    setDragPosition(null);
    if (active.target.hasPointerCapture?.(active.id)) active.target.releasePointerCapture(active.id);
  }, [value, disabled, count]);
  useEffect(() => () => {
    const active = drag.current;
    drag.current = null;
    if (active?.target.hasPointerCapture?.(active.id)) active.target.releasePointerCapture(active.id);
    if (selectionLockTimer.current !== null) clearTimeout(selectionLockTimer.current);
  }, []);
  useEffect(() => {
    if (!disabled || !selectionLock.current) return;
    selectionLock.current = false;
    if (selectionLockTimer.current !== null) clearTimeout(selectionLockTimer.current);
    selectionLockTimer.current = null;
    setIsSelectionLocked(false);
  }, [disabled]);
  const position = dragPosition ?? Math.max(0, selected);
  const preview = dragPosition === null ? selected : Math.round(position);
  function choose(index: number, focus = false) {
    if (disabled || selectionLock.current || index < 0 || index >= count) return;
    if (index === selected) {
      if (focus) refs.current[index]?.focus();
      return;
    }
    const prefersReducedMotion = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (selectionLockMs > 0 && !prefersReducedMotion) {
      selectionLock.current = true;
      setIsSelectionLocked(true);
      if (selectionLockTimer.current !== null) clearTimeout(selectionLockTimer.current);
      selectionLockTimer.current = setTimeout(() => {
        selectionLock.current = false;
        selectionLockTimer.current = null;
        setIsSelectionLocked(false);
      }, selectionLockMs);
    }
    onChange(list[index].value, index);
    if (focus) refs.current[index]?.focus();
  }
  function onKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (disabled || drag.current) return;
    if (selectionLock.current) {
      if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) event.preventDefault();
      return;
    }
    let next: number;
    if (event.key === 'ArrowRight') next = (index + 1) % count;
    else if (event.key === 'ArrowLeft') next = (index - 1 + count) % count;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    else return;
    event.preventDefault();
    choose(next, true);
  }
  function start(event: React.PointerEvent<HTMLButtonElement>, index: number) {
    suppressClick.current = false;
    if (!draggable || disabled || selectionLock.current || selected !== index || event.button !== 0 || !event.isPrimary || drag.current) return;
    const width = event.currentTarget.getBoundingClientRect().width;
    if (!width) return;
    drag.current = { id: event.pointerId, startX: event.clientX, startIndex: index, width, moved: false, target: event.currentTarget };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function move(event: React.PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || event.pointerId !== active.id || disabled || selectionLock.current) return;
    const delta = event.clientX - active.startX;
    if (!active.moved && Math.abs(delta) < 6) return;
    active.moved = true;
    setDragPosition(clamp(active.startIndex + delta / active.width, 0, count - 1));
  }
  function finish(event: React.PointerEvent<HTMLButtonElement>, cancel = false) {
    const active = drag.current;
    if (!active || event.pointerId !== active.id) return;
    drag.current = null;
    setDragPosition(null);
    if (active.moved) {
      suppressClick.current = !cancel;
      if (!cancel && !disabled) choose(clamp(Math.round(active.startIndex + (event.clientX - active.startX) / active.width), 0, count - 1), true);
    }
    if (active.target.hasPointerCapture?.(active.id)) active.target.releasePointerCapture(active.id);
  }
  const variables = {
    '--nx-rs-count': count,
    '--nx-rs-position': position,
    '--nx-rs-min': Math.max(44,minSlotWidth) + 'px',
  } as CSSProperties;
  return <div className={`nx-rubber-segment ${className}`.trim()} data-dragging={dragPosition !== null} data-disabled={disabled} data-selection-locked={isSelectionLocked} style={variables}>
    <div className="nx-rubber-track" role={role} aria-label={label} aria-disabled={disabled || undefined} aria-busy={isSelectionLocked || undefined}>
      {selected >= 0 && <div className="nx-rubber-overlay" aria-hidden="true"><div className="nx-rubber-thumb"><span key={selected}/></div></div>}
      {list.map((item, index) => {
        const active = selected === index;
        return <button key={item.value} ref={element => {refs.current[index]=element;}}
          type="button" className={`nx-rubber-slot${active ? ' active' : ''}`}
          id={tabIdPrefix ? tabIdPrefix + item.value : undefined} aria-controls={ariaControls}
          role={role === 'tablist' ? 'tab' : role === 'radiogroup' ? 'radio' : undefined}
          aria-selected={role === 'tablist' ? active : undefined}
          aria-checked={role === 'radiogroup' ? active : undefined}
          aria-pressed={role === 'group' ? active : undefined}
          data-preview={preview === index} data-draggable={draggable && active && !disabled}
          disabled={disabled} tabIndex={role === 'group' ? undefined : active || selected === -1 && index === 0 ? 0 : -1}
          onClick={event => { if (suppressClick.current && event?.detail !== 0) { suppressClick.current = false; return; } suppressClick.current = false; choose(index); }}
          onKeyDown={event => onKey(event,index)}
          onPointerDown={event => start(event,index)} onPointerMove={move}
          onPointerUp={event => finish(event)} onPointerCancel={event => finish(event,true)}
          onLostPointerCapture={event => finish(event,true)}>{item.label}</button>;
      })}
    </div>
  </div>;
}
