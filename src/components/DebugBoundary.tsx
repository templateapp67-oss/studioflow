import React from 'react';

type DebugBoundaryProps = { children: React.ReactNode };
type DebugBoundaryState = { error: Error | null; componentStack: string };

/**
 * Dev/debug-only error boundary.
 *
 * Unlike AppErrorBoundary (which shows a friendly production card), this one
 * surfaces the raw stack trace full-screen so the first failure is obvious.
 * It is mounted at the very root, outside AppErrorBoundary, so it also catches
 * failures thrown by the error boundary itself and by sibling trees such as
 * <AppUpdateManager />.
 *
 * The raw overlay and diagnostics are development-only. Production query
 * parameters and localStorage flags cannot enable stack output.
 */
export class DebugBoundary extends React.Component<DebugBoundaryProps, DebugBoundaryState> {
  state: DebugBoundaryState = { error: null, componentStack: '' };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (isDebugEnabled()) {
      this.setState({ componentStack: info.componentStack || '' });
      console.error('[DebugBoundary]', error, info.componentStack);
    } else {
      // Do not expose application messages, component paths or stack frames
      // in a customer-accessible production console.
      console.error('[DebugBoundary] Production render failure.');
    }
  }

  private reset = () => this.setState({ error: null, componentStack: '' });

  render() {
    const { error, componentStack } = this.state;
    if (!error) return this.props.children;

    if (!isDebugEnabled()) {
      return (
        <main role="alert" style={{ padding: 24, fontFamily: 'system-ui, sans-serif' }}>
          <h1 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>Something went wrong</h1>
          <p style={{ color: '#475569', fontSize: 14 }}>
            Reload the page to continue. If it keeps happening, contact support.
          </p>
          <button
            onClick={() => window.location.reload()}
            style={{ background: '#be123c', color: '#fff', border: 0, borderRadius: 10, padding: '10px 16px', cursor: 'pointer' }}
          >
            Reload
          </button>
        </main>
      );
    }

    return (
      <div
        style={{
          position: 'fixed', inset: 0, zIndex: 99999, overflow: 'auto',
          background: '#fff', color: '#b00020', padding: 16,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 13
        }}
      >
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 14 }}>DebugBoundary caught a render error</strong>
          <button onClick={() => window.location.reload()} style={buttonStyle}>Reload</button>
          <button onClick={this.reset} style={buttonStyle}>Try again</button>
          <button
            onClick={() => navigator.clipboard?.writeText(`${error.stack || error.message}\n\n${componentStack}`)}
            style={buttonStyle}
          >
            Copy
          </button>
        </div>
        <pre style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{String(error.stack || error.message)}</pre>
        {componentStack && (
          <>
            <h2 style={{ fontSize: 13, margin: '16px 0 4px' }}>Component stack</h2>
            <pre style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{componentStack.trim()}</pre>
          </>
        )}
      </div>
    );
  }
}

const buttonStyle: React.CSSProperties = {
  background: '#f1f5f9', color: '#0f172a', border: '1px solid #cbd5e1',
  borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontSize: 12
};

function isDebugEnabled(): boolean {
  // Raw stack traces and component paths are strictly development-only.
  // Query parameters and localStorage are user-controlled and must never
  // re-enable the production diagnostic overlay on a public website.
  return Boolean((import.meta as any).env?.DEV);
}

// Browser extensions already report their own errors in DevTools.
const extensionUrl = /^(?:chrome|moz|safari-web)-extension:\/\//;

function isExtensionError(reason: unknown): boolean {
  const stack = (reason as { stack?: unknown } | null)?.stack;
  if (typeof stack !== 'string') return false;
  const firstFrame = stack.split('\n').find(line => /^\s*at\s|@[a-z][\w+.-]*:\/\//i.test(line));
  const source = firstFrame?.match(/(?:\(|@|^\s*at\s+)((?:chrome|moz|safari-web)-extension:\/\/[^\s)]+)/)?.[1];
  return Boolean(source && extensionUrl.test(source));
}

// Report application errors outside React. Keep the browser's own reporting intact.
if (typeof window !== 'undefined' && !(window as any).__studioflowDebugHooks) {
  (window as any).__studioflowDebugHooks = true;
  window.addEventListener('error', (event) => {
    if (extensionUrl.test(event.filename) || isExtensionError(event.error)) return;
    if (isDebugEnabled()) console.error('[window.error]', event.message, event.error);
    else console.error('[window.error] Production application error.');
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (isExtensionError(event.reason)) return;
    if (isDebugEnabled()) console.error('[unhandledrejection]', event.reason);
    else console.error('[unhandledrejection] Production asynchronous error.');
  });
}
