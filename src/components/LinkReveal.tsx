import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Link2 } from 'lucide-react';
import { copyShareValue } from '../lib/linkClipboard';

type Props = {
  value: string;
  label: string;
  copyLabel?: string;
  copiedLabel?: string;
  /** Existing share-message payload, when the copy action includes a caption. */
  copyText?: string;
  disabled?: boolean;
  onCopy?: () => void;
  onCopyError?: (error: unknown) => void;
  /** Existing parent feedback remains authoritative where supplied. */
  externalFeedback?: boolean;
  hideAfter?: number;
};

/** Remount on identity/payload changes, so stale reveal/copy state never follows a new link. */
export function LinkReveal(props: Props) {
  return <LinkRevealControl key={JSON.stringify([props.value, props.copyText, Boolean(props.disabled)])} {...props} />;
}

function LinkRevealControl({
  value, label, copyLabel = 'Copy link', copiedLabel = 'Link copied',
  copyText = value, disabled, onCopy, onCopyError, externalFeedback = false, hideAfter = 5000,
}: Props) {
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const request = useRef(0);
  const locked = disabled || !value || !copyText;

  useEffect(() => {
    const hide = () => { setVisible(false); setStatus(s => s === 'error' ? 'idle' : s); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') hide(); };
    if (typeof window !== 'undefined') {
      window.addEventListener('blur', hide);
      window.addEventListener('keydown', escape);
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', hide);
    return () => {
      request.current++;
      if (typeof window !== 'undefined') {
        window.removeEventListener('blur', hide);
        window.removeEventListener('keydown', escape);
      }
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setVisible(false), Math.max(300, hideAfter));
    return () => clearTimeout(timer);
  }, [visible, hideAfter]);
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = setTimeout(() => setStatus('idle'), 3000);
    return () => clearTimeout(timer);
  }, [status]);

  async function copy() {
    if (locked) return;
    const current = ++request.current;
    setStatus('idle');
    try {
      await copyShareValue(copyText);
    } catch (error) {
      if (request.current !== current) return;
      setStatus('error');
      onCopyError?.(error);
      return;
    }
    if (request.current !== current) return;
    setStatus('copied');
    onCopy?.();
  }

  return <div className="nx-link-reveal" data-disabled={Boolean(locked)}>
    <div className="nx-link-reveal__row">
      <Link2 size={18} aria-hidden="true" />
      <span className="nx-link-reveal__value" aria-hidden="true">{visible && !locked ? value : '••••••••••••••••'}</span>
      <span className="nx-link-reveal__sr">{visible && !locked ? value : label + ' hidden'}</span>
      <button type="button" className="nx-link-reveal__eye" aria-label={(visible ? 'Hide ' : 'Reveal ') + label}
        aria-pressed={visible && !locked} disabled={locked} onClick={() => setVisible(v => !v)}>
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
      <button type="button" className="nx-link-reveal__copy" aria-label={copyLabel} disabled={locked} onClick={copy}>{status === 'copied' ? copiedLabel : copyLabel}</button>
    </div>
    {!externalFeedback && status !== 'idle' && <p className="nx-link-reveal__notice" role="status">{status === 'copied' ? copiedLabel : 'Copy unavailable. Select and copy the link below.'}</p>}
    {!externalFeedback && status === 'error' && !locked && <textarea className="nx-link-reveal__manual" aria-label={label + ' for manual copying'} rows={2} value={copyText} readOnly onFocus={e => e.currentTarget.select()} />}
  </div>;
}
