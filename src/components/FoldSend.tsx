import React, { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, Send } from 'lucide-react';

export type FoldSendState = 'ready' | 'pending' | 'sent' | 'error';

/**
 * A UI lock around an existing delivery action. Only an explicit true result
 * means the backend acknowledged the send. No automatic retries.
 */
export function useFoldSend(resetDelay = 1700) {
  const [state, setState] = useState<FoldSendState>('ready');
  const lock = useRef(false);
  const version = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      version.current++;
      clearTimeout(timer.current);
      lock.current = false;
    };
  }, []);

  const run = async (send: () => Promise<boolean>): Promise<boolean> => {
    if (lock.current || !mounted.current) return false;
    lock.current = true;
    const current = ++version.current;
    setState('pending');
    let sent = false;
    try { sent = (await send()) === true; } catch { sent = false; }
    if (!mounted.current || current !== version.current) return sent;
    if (!sent) {
      lock.current = false;
      setState('error');
      return false;
    }
    setState('sent');
    timer.current = setTimeout(() => {
      if (mounted.current && current === version.current) {
        lock.current = false;
        setState('ready');
      }
    }, Math.max(0, resetDelay));
    return true;
  };
  return { state, run, locked: state === 'pending' || state === 'sent' };
}

type Props = {
  state: FoldSendState;
  label: string;
  pendingLabel?: string;
  successLabel?: string;
  retryLabel?: string;
  disabled?: boolean;
  type?: 'button' | 'submit';
  onClick?: () => void;
  className?: string;
};

/** Native submit/button semantics remain intact; visual feedback is controlled by the actual send. */
export function FoldSend({
  state, label, pendingLabel = 'Sending…', successLabel = 'Sent', retryLabel = 'Try again',
  disabled = false, type = 'button', onClick, className = '',
}: Props) {
  const pending = state === 'pending', sent = state === 'sent', failed = state === 'error';
  const text = pending ? pendingLabel : sent ? successLabel : failed ? retryLabel : label;
  return <button type={type} className={`nx-fold-send ${className}`.trim()} data-state={state}
    disabled={disabled || pending || sent} aria-busy={pending}
    aria-label={failed ? `${label} failed. ${retryLabel}` : text} onClick={onClick}>
    <span className="nx-fold-send__tile" aria-hidden="true">
      {(pending || sent) && <Send className="nx-fold-send__plane" size={18}/>}
      {sent ? <Check className="nx-fold-send__check" size={18}/> : failed ? <RotateCcw size={18}/> : !pending && <Send size={18}/>}
    </span>
    <span>{text}</span>
  </button>;
}
