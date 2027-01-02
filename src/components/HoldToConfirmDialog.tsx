import React, { useEffect, useId, useRef, useState } from 'react';
import './holdToConfirm.css';

type HoldToConfirmDialogProps = {
  title: string;
  description: React.ReactNode;
  actionLabel: string;
  successMessage: string;
  onConfirm: () => Promise<string | void> | string | void;
  onCancel: () => void;
  holdDurationMs?: number;
};

type Phase = 'ready' | 'working' | 'success' | 'error';
type HoldSource = 'pointer' | 'keyboard';

export function HoldToConfirmDialog({
  title,
  description,
  actionLabel,
  successMessage,
  onConfirm,
  onCancel,
  holdDurationMs = 1500,
}: HoldToConfirmDialogProps) {
  const [phase, setPhase] = useState<Phase>('ready');
  const [progress, setProgress] = useState(0);
  const [acknowledged, setAcknowledged] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [resultMessage, setResultMessage] = useState('');
  const dialogId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const startedAtRef = useRef<number | null>(null);
  const sourceRef = useRef<HoldSource | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const frameRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);
  const completedRef = useRef(false);
  const onConfirmRef = useRef(onConfirm);
  const onCancelRef = useRef(onCancel);
  const duration = Number.isFinite(holdDurationMs) && holdDurationMs > 0 ? holdDurationMs : 1500;

  onConfirmRef.current = onConfirm;
  onCancelRef.current = onCancel;

  const cancelFrame = () => {
    if (frameRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(frameRef.current);
    }
    frameRef.current = null;
  };

  const resetHold = () => {
    cancelFrame();
    startedAtRef.current = null;
    sourceRef.current = null;
    pointerIdRef.current = null;
    if (!inFlightRef.current && !completedRef.current) setProgress(0);
  };

  const execute = async () => {
    if (inFlightRef.current || completedRef.current) return;
    inFlightRef.current = true;
    cancelFrame();
    startedAtRef.current = null;
    sourceRef.current = null;
    pointerIdRef.current = null;
    setProgress(100);
    setPhase('working');
    setErrorMessage('');
    try {
      const result = await onConfirmRef.current();
      completedRef.current = true;
      setResultMessage(typeof result === 'string' && result.trim() ? result : successMessage);
      setPhase('success');
      setProgress(100);
    } catch (caught) {
      setErrorMessage(caught instanceof Error ? caught.message : 'The action could not be completed. Check your connection and retry.');
      setPhase('error');
      setProgress(0);
      setAcknowledged(false);
    } finally {
      inFlightRef.current = false;
    }
  };

  const executeRef = useRef(execute);
  executeRef.current = execute;

  const tickRef = useRef<() => void>(() => undefined);
  tickRef.current = () => {
    const startedAt = startedAtRef.current;
    if (startedAt === null || inFlightRef.current || completedRef.current) return;
    const elapsed = Math.max(0, Date.now() - startedAt);
    const next = Math.min(100, (elapsed / duration) * 100);
    setProgress(next);
    if (next >= 100) {
      void executeRef.current();
      return;
    }
    frameRef.current = requestAnimationFrame(() => tickRef.current());
  };

  const startHold = (source: HoldSource, pointerId?: number) => {
    if (phase === 'working' || phase === 'success' || inFlightRef.current || completedRef.current) return;
    if (startedAtRef.current !== null) return;
    if (source === 'pointer') setAcknowledged(false);
    setPhase('ready');
    setErrorMessage('');
    setProgress(0);
    sourceRef.current = source;
    pointerIdRef.current = source === 'pointer' ? (pointerId ?? null) : null;
    startedAtRef.current = Date.now();
    cancelFrame();
    frameRef.current = requestAnimationFrame(() => tickRef.current());
  };

  const finishHold = (source: HoldSource, pointerId?: number) => {
    if (sourceRef.current !== source || startedAtRef.current === null) return;
    if (source === 'pointer' && pointerIdRef.current !== pointerId) return;
    const elapsed = Math.max(0, Date.now() - startedAtRef.current);
    if (elapsed >= duration) {
      void executeRef.current();
    } else {
      resetHold();
      setPhase('ready');
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    startHold('pointer', event.pointerId);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (event.repeat) return;
    startHold('keyboard');
  };

  const handleKeyUp = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    finishHold('keyboard');
  };

  const confirmWithoutHolding = () => {
    if (!acknowledged || phase === 'working' || phase === 'success' || completedRef.current) return;
    resetHold();
    void executeRef.current();
  };

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(() => cancelRef.current?.focus?.())
      : null;
    const onDialogKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !inFlightRef.current) {
        event.preventDefault();
        onCancelRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) {
        event.preventDefault();
        dialogRef.current?.focus?.();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onDialogKeyDown);
    return () => {
      document.removeEventListener('keydown', onDialogKeyDown);
      if (focusTimer !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(focusTimer);
      previouslyFocused?.focus();
    };
  }, []);

  useEffect(() => {
    if (phase === 'success') cancelRef.current?.focus?.();
  }, [phase]);

  useEffect(() => () => {
    cancelFrame();
    startedAtRef.current = null;
    sourceRef.current = null;
  }, []);

  const busy = phase === 'working';
  const successful = phase === 'success';

  return (
    <div className="nx-hold-confirm__backdrop">
      <section
        ref={dialogRef}
        className="nx-hold-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={dialogId + '-title'}
        aria-describedby={dialogId + '-description'}
        data-hold-confirm-dialog="true"
        tabIndex={-1}
      >
        <div className="nx-hold-confirm__icon" aria-hidden="true">!</div>
        <p className="nx-hold-confirm__eyebrow">Sensitive dashboard action</p>
        <h2 id={dialogId + '-title'}>{title}</h2>
        <div id={dialogId + '-description'} className="nx-hold-confirm__description">{description}</div>

        {successful ? (
          <div className="nx-hold-confirm__result" role="status" aria-live="polite">
            <span className="nx-hold-confirm__success-mark" aria-hidden="true">✓</span>
            <p>{resultMessage}</p>
            <button ref={cancelRef} type="button" className="nx-hold-confirm__secondary" onClick={() => onCancelRef.current()}>
              Done
            </button>
          </div>
        ) : (
          <>
            <div className="nx-hold-confirm__hold-area">
              <p className="nx-hold-confirm__hint">Press and hold for 1.5 seconds. Releasing early or moving away cancels it.</p>
              <button
                type="button"
                className="nx-hold-confirm__hold-button"
                disabled={busy}
                aria-label={'Hold to confirm: ' + actionLabel + '. Hold for 1.5 seconds.'}
                aria-describedby={dialogId + '-hold-help'}
                data-hold-to-confirm="true"
                onPointerDown={handlePointerDown}
                onPointerUp={(event) => finishHold('pointer', event.pointerId)}
                onPointerLeave={(event) => { if (sourceRef.current === 'pointer' && pointerIdRef.current === event.pointerId) resetHold(); }}
                onPointerCancel={(event) => { if (sourceRef.current === 'pointer' && pointerIdRef.current === event.pointerId) resetHold(); }}
                onKeyDown={handleKeyDown}
                onKeyUp={handleKeyUp}
                onBlur={() => { if (sourceRef.current === 'keyboard') resetHold(); }}
                onContextMenu={(event) => event.preventDefault()}
                onClick={(event) => event.preventDefault()}
              >
                <span className="nx-hold-confirm__progress" style={{ width: progress + '%' }} aria-hidden="true" />
                <span className="nx-hold-confirm__hold-label">{busy ? 'Processing…' : 'Hold to confirm'}</span>
              </button>
              <p id={dialogId + '-hold-help'} className="nx-hold-confirm__progress-copy" aria-live="off">
                {Math.round(progress)}% complete
              </p>
              <div className="nx-hold-confirm__progress-track" role="progressbar" aria-label={actionLabel + ' confirmation progress'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
                <span style={{ width: progress + '%' }} />
              </div>
            </div>

            <div className="nx-hold-confirm__accessible">
              <p>Prefer not to hold? Use this accessible alternative.</p>
              <label>
                <input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.currentTarget.checked)} disabled={busy} />
                <span>I understand that I am about to {actionLabel.toLowerCase()}.</span>
              </label>
              <button type="button" className="nx-hold-confirm__alternative" disabled={!acknowledged || busy} onClick={confirmWithoutHolding}>
                Confirm without holding
              </button>
            </div>

            {phase === 'error' && (
              <p className="nx-hold-confirm__error" role="alert" aria-live="assertive">
                {errorMessage}
              </p>
            )}
            <div className="nx-hold-confirm__actions">
              <button ref={cancelRef} type="button" className="nx-hold-confirm__secondary" disabled={busy} onClick={() => onCancelRef.current()}>
                Cancel
              </button>
            </div>
            <p className="nx-hold-confirm__live" role="status" aria-live="polite">
              {busy ? 'The server is processing this action.' : phase === 'error' ? 'The action failed. Correct the issue or retry.' : 'Confirmation has not been sent yet.'}
            </p>
          </>
        )}
      </section>
    </div>
  );
}
