import "./NexoraLoaders.css";
import React, { useDeferredValue, useEffect, useRef, useState } from "react";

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

/** Shared, layout-preserving skeleton primitives for real asynchronous content. */
/** Defer placeholder visibility so very fast requests do not flash a skeleton. */
export function useSkeletonVisibility(loading: boolean): boolean {
  return useDeferredValue(loading);
}

export type SkeletonSize = "sm" | "md" | "lg";
export type SkeletonGridVariant = "card" | "profile" | "metric";

export function SkeletonRegion({ label = "Loading content", children, className = "" }: {
  label?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`nx-skeleton-region ${className}`.trim()} role="status" aria-live="polite" aria-busy="true">
    <span className="sr-only">{label}</span>
    {children}
  </div>;
}

export function SkeletonText({ width = "100%", className = "" }: { width?: string; className?: string }) {
  return <span aria-hidden="true" className={`nx-skeleton-shape nx-skeleton-text ${className}`.trim()} style={{ width }} />;
}

export function SkeletonTitle({ width = "58%", className = "" }: { width?: string; className?: string }) {
  return <span aria-hidden="true" className={`nx-skeleton-shape nx-skeleton-title ${className}`.trim()} style={{ width }} />;
}

export function SkeletonAvatar({ size = "md", className = "" }: { size?: SkeletonSize; className?: string }) {
  return <span aria-hidden="true" className={`nx-skeleton-shape nx-skeleton-avatar nx-skeleton-avatar--${size} ${className}`.trim()} />;
}

export function SkeletonImage({ aspectRatio = "16 / 9", className = "" }: { aspectRatio?: string; className?: string }) {
  return <span aria-hidden="true" className={`nx-skeleton-shape nx-skeleton-image ${className}`.trim()} style={{ aspectRatio }} />;
}

export function SkeletonCard({ image = true, className = "", lines = 2 }: {
  image?: boolean;
  className?: string;
  lines?: number;
}) {
  const lineCount = Math.max(1, Math.min(5, Math.floor(lines)));
  return <div aria-hidden="true" className={`nx-skeleton-card ${className}`.trim()}>
    {image && <SkeletonImage />}
    <div className="nx-skeleton-card__body">
      <SkeletonTitle />
      {Array.from({ length: lineCount }, (_, index) => (
        <SkeletonText key={index} width={index === lineCount - 1 ? "66%" : index === 1 ? "86%" : "100%"} />
      ))}
      <div className="nx-skeleton-card__actions"><SkeletonText width="36%" /><SkeletonText width="28%" /></div>
    </div>
  </div>;
}

export function SkeletonGrid({ count = 6, variant = "card", className = "", label = "Loading items" }: {
  count?: number;
  variant?: SkeletonGridVariant;
  className?: string;
  label?: string;
}) {
  const itemCount = Math.max(1, Math.min(12, Math.floor(count)));
  return <SkeletonRegion label={label} className={`nx-skeleton-grid nx-skeleton-grid--${variant} ${className}`.trim()}>
    {Array.from({ length: itemCount }, (_, index) => variant === "profile"
      ? <SkeletonProfile key={index} compact />
      : variant === "metric"
        ? <div key={index} aria-hidden="true" className="nx-skeleton-metric"><SkeletonText width="46%" /><SkeletonTitle width="62%" /><SkeletonText width="72%" /></div>
        : <SkeletonCard key={index} />)}
  </SkeletonRegion>;
}

export function SkeletonProfile({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  return <div aria-hidden="true" className={`nx-skeleton-profile ${compact ? "nx-skeleton-profile--compact" : ""} ${className}`.trim()}>
    <SkeletonAvatar size={compact ? "sm" : "lg"} />
    <div className="nx-skeleton-profile__body">
      <SkeletonTitle width="54%" />
      <SkeletonText width="82%" />
      {!compact && <SkeletonText width="64%" />}
    </div>
  </div>;
}

export function SkeletonTable({ rows = 5, columns = 5, className = "", label = "Loading table", announce = true }: {
  rows?: number;
  columns?: number;
  className?: string;
  label?: string;
  announce?: boolean;
}) {
  const rowCount = Math.max(1, Math.min(10, Math.floor(rows)));
  const columnCount = Math.max(1, Math.min(8, Math.floor(columns)));
  const table = <div aria-hidden="true" className="nx-skeleton-table" style={{ "--nx-skeleton-columns": columnCount } as React.CSSProperties}>
      <div className="nx-skeleton-table__row nx-skeleton-table__row--header">
        {Array.from({ length: columnCount }, (_, index) => <SkeletonText key={index} width={index === 0 ? "72%" : "58%"} />)}
      </div>
      {Array.from({ length: rowCount }, (_, row) => (
        <div className="nx-skeleton-table__row" key={row}>
          {Array.from({ length: columnCount }, (_, column) => (
            <SkeletonText key={column} width={column === 0 ? "84%" : column === columnCount - 1 ? "46%" : "68%"} />
          ))}
        </div>
      ))}
    </div>;
  return announce
    ? <SkeletonRegion label={label} className={`nx-skeleton-table-wrap ${className}`.trim()}>{table}</SkeletonRegion>
    : <div className={`nx-skeleton-table-wrap ${className}`.trim()}>{table}</div>;
}

export function SkeletonCalendar({ days = 7, rows = 4, className = "", label = "Loading available times" }: {
  days?: number;
  rows?: number;
  className?: string;
  label?: string;
}) {
  const columns = Math.max(3, Math.min(7, Math.floor(days)));
  const rowCount = Math.max(2, Math.min(6, Math.floor(rows)));
  return <SkeletonRegion label={label} className={`nx-skeleton-calendar ${className}`.trim()}>
    <div aria-hidden="true" className="nx-skeleton-calendar__heading">
      <SkeletonTitle width="36%" />
      <SkeletonText width="24%" />
    </div>
    <div aria-hidden="true" className="nx-skeleton-calendar__days" style={{ "--nx-skeleton-days": columns } as React.CSSProperties}>
      {Array.from({ length: columns }, (_, index) => <span className="nx-skeleton-shape nx-skeleton-calendar__day" key={index} />)}
    </div>
    <div aria-hidden="true" className="nx-skeleton-calendar__slots">
      {Array.from({ length: rowCount }, (_, row) => (
        <div className="nx-skeleton-calendar__slot-row" key={row}>
          <SkeletonText width="14%" />
          <div>{Array.from({ length: 3 }, (_, index) => <span key={index} className="nx-skeleton-shape nx-skeleton-calendar__slot" />)}</div>
        </div>
      ))}
    </div>
  </SkeletonRegion>;
}

export function SkeletonDashboard({ className = "", label = "Loading dashboard" }: { className?: string; label?: string }) {
  return <SkeletonRegion label={label} className={`nx-skeleton-dashboard ${className}`.trim()}>
    <div aria-hidden="true" className="nx-skeleton-dashboard__metrics">
      {Array.from({ length: 4 }, (_, index) => (
        <div className="nx-skeleton-metric" key={index}>
          <SkeletonText width="48%" />
          <SkeletonTitle width={index % 2 ? "58%" : "70%"} />
          <SkeletonText width="76%" />
        </div>
      ))}
    </div>
    <div aria-hidden="true" className="nx-skeleton-dashboard__panels">
      <div className="nx-skeleton-dashboard__chart">
        <SkeletonTitle width="38%" />
        <div className="nx-skeleton-dashboard__bars">{[42, 68, 54, 82, 61, 92, 72].map((height, index) => <span className="nx-skeleton-shape" style={{ height: `${height}%` }} key={index} />)}</div>
      </div>
      <div className="nx-skeleton-dashboard__side">
        <SkeletonTitle width="52%" />
        <SkeletonText width="92%" />
        <SkeletonText width="78%" />
        <SkeletonText width="84%" />
      </div>
    </div>
    <SkeletonTable rows={3} columns={4} label="Loading dashboard activity" announce={false} />
  </SkeletonRegion>;
}

