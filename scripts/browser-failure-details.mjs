// Metadata-only diagnostics: never collect headers, bodies, cookies or storage.
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname } from 'node:path';
const redact = value => String(value ?? '')
  .replace(/https?:\/\/[^\s"'<>]+/gi, raw => {
    try { const u = new URL(raw); return u.origin + u.pathname + (u.search ? '?[redacted]' : ''); }
    catch { return '[redacted-url]'; }
  })
  .replace(/\b(?:Bearer|Basic)\s+[^\s"',;]+/gi, '[redacted-auth]')
  .replace(/\b(?:authorization|cookie|set-cookie|apikey|api_key|access_token|refresh_token|token|password|secret|key)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '[redacted-credential]')
  .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/g, '[redacted-jwt]')
  .replace(/\b(?:rzp_(?:live|test)_|sb_(?:secret|publishable)_|sk_)[\w-]+/g, '[redacted-key]');
const url = raw => { try { const u = new URL(raw); return u.origin + u.pathname + (u.search ? '?[redacted]' : ''); } catch { return ''; } };
export function collectBrowserDiagnostics(page) {
  const events = [];
  const record = (kind, details) => events.push({kind, ...details});
  const requestDetails = req => {
    let frame = '';
    try { frame = url(req.frame().url()); } catch {}
    return {method: req.method(), url: url(req.url()), resourceType: req.resourceType(), frame};
  };
  page.on('requestfailed', req => record('requestfailed', {...requestDetails(req), error: redact(req.failure()?.errorText)}));
  page.on('response', res => { if (res.status() >= 400) record('http-error', {...requestDetails(res.request()), status: res.status()}); });
  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const loc = msg.location();
    record('console', {text: redact(msg.text()), source: url(loc.url), line: loc.lineNumber, column: loc.columnNumber, page: url(page.url())});
  });
  page.on('pageerror', err => record('pageerror', {text: redact(err.message), stack: redact(err.stack), page: url(page.url())}));
  return events;
}
export function writeBrowserDiagnostics(path, events, label) {
  mkdirSync(dirname(path), {recursive: true});
  writeFileSync(path, JSON.stringify(events, null, 2));
  for (const event of events) console.log('[BROWSER_DETAIL]', JSON.stringify(event));
  const cell = v => String(v ?? '').replace(/[|\r\n]/g, ' ');
  const table = ['','### '+label,'','| Kind | Method | URL | Resource | Status / error | Initiator / source | Page |','|---|---|---|---|---|---|---|',
    ...events.map(e => '| '+[e.kind,e.method,e.url,e.resourceType,e.status ?? e.error ?? e.text,e.frame ?? (e.source ? e.source+':'+e.line+':'+e.column : ''),e.page].map(cell).join(' | ')+' |'), ''].join('\n');
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table+'\n');
}
