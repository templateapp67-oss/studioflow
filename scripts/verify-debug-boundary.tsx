import React from 'react';
import { act, create } from 'react-test-renderer';
import assert from 'node:assert/strict';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const mode = process.env.STUDIOFLOW_DEBUG_TEST_MODE;
assert.ok(mode === 'production' || mode === 'development');
const devMode = mode === 'development';
const listeners = new Map<string, any>();
const storage = new Map<string, string>();
const location = { search: '', reload: () => {} };

(globalThis as any).window = {
  location,
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value)
  },
  addEventListener: (type: string, fn: any) => listeners.set(type, fn),
  removeEventListener: (type: string) => listeners.delete(type)
};

const { DebugBoundary } = await import('../src/components/DebugBoundary');
const realConsoleError = console.error;
const logged: any[] = [];
console.error = (...args: any[]) => {
  // React 19 logs this tooling warning even when the rendered tree is healthy.
  if (args[0] === 'react-test-renderer is deprecated. See https://react.dev/warnings/react-test-renderer') return;
  logged.push(args);
};
process.on('exit', () => { console.error = realConsoleError; });

class Boom extends Error {
  constructor() { super('secret-internal-stack-marker'); this.name = 'Error'; }
}
function Thrower({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Boom();
  return <p>safe content</p>;
}
const textOf = (ui: any) => JSON.stringify(ui.toJSON() ?? '');
async function render(children: React.ReactNode) {
  let ui: any;
  await act(async () => { ui = create(<DebugBoundary>{children}</DebugBoundary>); });
  return ui;
}
const button = (ui: any, label: string) =>
  ui.root.findAllByType('button').find((node: any) => node.children.join('') === label);

let ui = await render(<p>hello</p>);
assert.equal(textOf(ui), JSON.stringify({ type: 'p', props: {}, children: ['hello'] }));
assert.equal(logged.filter(args => String(args[0]).startsWith('[DebugBoundary]')).length, 0,
  'a healthy tree produces no DebugBoundary error log (framework deprecation warnings are unrelated)');
await act(async () => ui.unmount());

// Query parameters and localStorage are untrusted input: neither can enable
// production stack traces or reveal a raw exception in the public browser console.
if (!devMode) {
  location.search = '?debug=1';
  storage.set('studioflow_debug', '1');
}
ui = await render(<Thrower shouldThrow />);
const errorUi = textOf(ui);
if (devMode) {
  assert.match(errorUi, /DebugBoundary caught a render error/);
  assert.match(errorUi, /secret-internal-stack-marker/);
  assert.ok(button(ui, 'Copy') && button(ui, 'Try again') && button(ui, 'Reload'));
  assert.ok(logged.some(args => args[0] === '[DebugBoundary]' && args[1] instanceof Boom),
    'development diagnostics retain the original error and component stack');

  // The reset action clears the failing tree so it can render safely again.
  await act(async () => ui.update(<DebugBoundary><Thrower shouldThrow={false} /></DebugBoundary>));
  await act(async () => button(ui, 'Try again').props.onClick());
  assert.match(textOf(ui), /safe content/);
} else {
  assert.match(errorUi, /Something went wrong/);
  assert.doesNotMatch(errorUi, /secret-internal-stack-marker/);
  assert.doesNotMatch(errorUi, /DebugBoundary caught a render error/);
  assert.ok(logged.some(args => args[0] === '[DebugBoundary] Production render failure.'),
    'production logs only a generic rendering failure');
  const boundaryLogs = logged.filter(args => String(args[0]).startsWith('[DebugBoundary]'));
  assert.deepEqual(boundaryLogs, [['[DebugBoundary] Production render failure.']],
    'production boundary diagnostics are generic and contain no raw Error object');
  assert.ok(!boundaryLogs.some(args => JSON.stringify(args).includes('secret-internal-stack-marker')),
    'production boundary console never receives exception messages or stack markers');

  // A hostile URL/storage flag cannot re-enable the overlay.
  await act(async () => ui.unmount());
  logged.length = 0;
  location.search = '';
  storage.clear();
  ui = await render(<Thrower shouldThrow />);
  assert.doesNotMatch(textOf(ui), /secret-internal-stack-marker/);
  await act(async () => ui.unmount());
}
await act(async () => ui.unmount());

// Global failures are still observable, but production logs are sanitized.
assert.ok(listeners.has('error'));
assert.ok(listeners.has('unhandledrejection'));
logged.length = 0;
listeners.get('error')({ message: 'secret-window-error', error: new Error('secret-window-error') });
listeners.get('unhandledrejection')({ reason: new Error('secret-rejection-error') });
if (devMode) {
  assert.ok(logged.some(args => args[0] === '[window.error]'));
  assert.ok(logged.some(args => args[0] === '[unhandledrejection]'));
} else {
  assert.ok(logged.some(args => args[0] === '[window.error] Production application error.'));
  assert.ok(logged.some(args => args[0] === '[unhandledrejection] Production asynchronous error.'));
  assert.ok(!logged.some(args => args.some(value => value instanceof Error)));
  assert.ok(!logged.some(args => JSON.stringify(args).includes('secret-')));
}

// Extension-origin failures remain excluded from both diagnostic paths.
logged.length = 0;
const extensionFailure = new Error("Cannot read properties of undefined (reading 'M_ID')");
extensionFailure.stack = `TypeError: ${extensionFailure.message}\n    at h (chrome-extension://example/executors/200.js:1:761)`;
listeners.get('error')({ filename: 'chrome-extension://example/executors/200.js', error: extensionFailure });
listeners.get('unhandledrejection')({ reason: extensionFailure });
assert.equal(logged.length, 0);

console.log(`PASS: ${mode} DebugBoundary recovery and stack/console privacy checks.`);
