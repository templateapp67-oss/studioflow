import React, { useEffect, useRef, useState, type ButtonHTMLAttributes } from "react";

export type NexoraLoaderSize = "sm" | "md" | "lg";

export function SmartSpinner({ label = "Loading", size = "md" }: { label?: string; size?: NexoraLoaderSize }) {
  return <span className={`nx-loader-spinner nx-loader-spinner--${size}`} role="status" aria-label={label}>
    <span className="nx-loader-spinner__ring" aria-hidden="true" />
    <span className="sr-only">{label}</span>
  </span>;
}

export function SmartSkeleton({ lines = 3, avatar = false, className = "" }: {
  lines?: number; avatar?: boolean; className?: string;
}) {
  const count = Math.max(1, Math.min(10, Math.floor(lines)));
  return <div className={`nx-loader-skeleton ${className}`.trim()} role="status" aria-label="Loading content">
    {avatar && <span className="nx-loader-skeleton__avatar" aria-hidden="true" />}
    <span className="sr-only">Loading content</span>
    <span className="nx-loader-skeleton__body" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => <span className="nx-loader-skeleton__line" key={index}
        style={{ width: index === count - 1 ? "62%" : index % 3 === 1 ? "88%" : "100%" }} />)}
    </span>
  </div>;
}

export function SmartProgressBar({ progress, label = "Progress", indeterminate = false }: {
  /** Only pass a real transport percentage; omit it when the provider has no progress API. */
  progress?: number; label?: string; indeterminate?: boolean;
}) {
  const value = typeof progress === "number" && Number.isFinite(progress)
    ? Math.max(0, Math.min(100, progress)) : null;
  const isIndeterminate = indeterminate || value === null;
  return <div className="nx-loader-progress" role="progressbar" aria-label={label}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? undefined}>
    <span className="nx-loader-progress__track">
      <span className={`nx-loader-progress__fill${isIndeterminate ? " is-indeterminate" : ""}`}
        style={value === null ? undefined : { width: `${value}%` }} />
    </span>
  </div>;
}

export function SmartPulsing({ label, children }: { label?: string; children?: React.ReactNode }) {
  return <span className="nx-loader-pulsing" role="status" aria-live="polite">
    <span className="nx-loader-pulsing__dot" aria-hidden="true" />
    <span>{children ?? label ?? "Working"}</span>
  </span>;
}

export function SmartButtonLoader({ loading, label = "Please wait…", children }: {
  loading: boolean; label?: string; children: React.ReactNode;
}) {
  // Do not wrap the button's label in another element. Existing button
  // selectors, accessible names and keyboard semantics must remain unchanged.
  return <>
    {loading && <span className="nx-loader-button__spinner" aria-hidden="true" />}
    {loading ? <span role="status" aria-live="polite">{label}</span> : children}
  </>;
}

export type AsyncActionStatus = "idle" | "loading" | "success" | "error";

export type AsyncActionButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Reflects the real request lifecycle; callers own success/error decisions. */
  status?: AsyncActionStatus;
  loadingLabel?: string;
  successLabel?: string;
};

/**
 * A native button with a dimension-preserving status overlay.
 * This component never starts a request or decides that a request succeeded.
 */
export function AsyncActionButton({
  status = "idle",
  loadingLabel = "Please wait…",
  successLabel = "Done",
  children,
  className = "",
  disabled = false,
  "aria-label": ariaLabel,
  "aria-busy": ariaBusy,
  ...buttonProps
}: AsyncActionButtonProps) {
  const loading = status === "loading";
  const successful = status === "success";
  const overlayLabel = loading ? loadingLabel : successLabel;

  return (
    <button
      {...buttonProps}
      className={`nx-async-action-button ${className}`.trim()}
      disabled={disabled || loading}
      aria-busy={loading || ariaBusy || undefined}
      aria-label={loading ? loadingLabel : successful ? successLabel : ariaLabel}
      data-async-action-status={status}
    >
      <span className="nx-async-action-button__content" data-overlay-active={loading || successful ? "true" : undefined}>
        {children}
      </span>
      {(loading || successful) && (
        <span className="nx-async-action-button__overlay" role="status" aria-live="polite">
          {loading
            ? <span className="nx-loader-button__spinner" aria-hidden="true" />
            : <span className="nx-async-action-button__success-icon" aria-hidden="true">✓</span>}
          <span>{overlayLabel}</span>
        </span>
      )}
    </button>
  );
}

export function SmartFullScreenLoader({ label = "Loading your workspace" }: { label?: string }) {
  return <div className="nx-loader-fullscreen" role="status" aria-live="polite">
    <div className="nx-loader-fullscreen__panel">
      <span className="nx-loader-brand" aria-hidden="true">N</span>
      <SmartSpinner label={label} size="lg" />
      <p>{label}</p>
    </div>
  </div>;
}

export function SmartPullToRefresh({ children, onRefresh, disabled = false, threshold = 64 }: {
  children: React.ReactNode; onRefresh: () => Promise<unknown> | unknown; disabled?: boolean; threshold?: number;
}) {
  const startY = useRef<number | null>(null);
  const [armed, setArmed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const onTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (disabled || refreshing || event.touches.length !== 1) return;
    const atTop = event.currentTarget.scrollTop <= 0 && (typeof window === "undefined" || window.scrollY <= 0);
    startY.current = atTop ? event.touches[0].clientY : null;
  };
  const onTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    if (startY.current === null || disabled || refreshing || !event.touches.length) return;
    setArmed(event.touches[0].clientY - startY.current >= threshold);
  };
  const onTouchEnd = () => {
    const shouldRefresh = armed && !disabled && !refreshing;
    startY.current = null;
    setArmed(false);
    if (!shouldRefresh) return;
    setRefreshing(true);
    void Promise.resolve().then(onRefresh).catch(() => undefined).finally(() => setRefreshing(false));
  };
  return <div className="nx-loader-pull" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
    {(armed || refreshing) && <p className="nx-loader-pull__hint" role="status">
      {refreshing ? "Refreshing…" : "Release to refresh"}
    </p>}
    {children}
  </div>;
}

export function SmartInfiniteScroll({ children, hasMore, loading, onLoadMore, label = "Load more" }: {
  children: React.ReactNode; hasMore: boolean; loading: boolean; onLoadMore: () => Promise<unknown> | unknown; label?: string;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !hasMore || loading || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void Promise.resolve(onLoadMore()).catch(() => undefined);
    }, { rootMargin: "240px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, onLoadMore]);
  return <div className="nx-loader-feed">
    {children}
    <div ref={sentinel} className="nx-loader-feed__sentinel" aria-hidden="true" />
    {hasMore && <button type="button" className="nx-loader-feed__more" disabled={loading}
      onClick={() => void Promise.resolve(onLoadMore()).catch(() => undefined)}>
      {loading ? <SmartButtonLoader loading>{label}</SmartButtonLoader> : label}
    </button>}
  </div>;
}
