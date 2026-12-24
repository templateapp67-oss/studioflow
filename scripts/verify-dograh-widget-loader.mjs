import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync('public/dograh-widget-loader.js', 'utf8');

class FixedDate extends Date {
  constructor(...args) {
    super(...(args.length ? args : ['2026-12-23T19:00:00.000Z']));
  }
}

function executeLoader({ hostname, existingWidget = false, href } = {}) {
  const appended = [];
  const created = [];
  const location = new URL(href || `https://${hostname || 'nexorasalon.online'}/pricing?email=private@example.invalid&token=temporary-secret#billing`);
  const document = {
    getElementById(id) {
      assert.equal(id, 'dograh-widget');
      return existingWidget ? { id } : null;
    },
    createElement(tag) {
      assert.equal(tag, 'script');
      const script = {
        attributes: {},
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
      };
      created.push(script);
      return script;
    },
    head: {
      appendChild(script) {
        appended.push(script);
      },
    },
  };
  const context = {
    window: { location },
    document,
    Date: FixedDate,
    Intl,
    JSON,
  };
  vm.runInNewContext(source, context, { filename: 'dograh-widget-loader.js' });
  return { appended, created };
}

{
  const { appended, created } = executeLoader({ hostname: 'NEXORASALON.ONLINE' });
  assert.equal(created.length, 1, 'the canonical host creates exactly one script');
  assert.equal(appended.length, 1, 'the script is appended once');
  const script = appended[0];
  assert.equal(script.id, 'dograh-widget');
  assert.equal(script.async, true);
  const widgetUrl = new URL(script.src);
  assert.equal(widgetUrl.origin, 'https://app.dograh.com');
  assert.equal(widgetUrl.pathname, '/embed/dograh-widget.js');
  assert.ok(widgetUrl.searchParams.get('token')?.startsWith('emb_'), 'the public embed token is present without printing it');
  assert.equal(widgetUrl.searchParams.get('environment'), 'production');
  assert.equal(widgetUrl.searchParams.get('apiEndpoint'), 'https://api.dograh.com');

  const context = JSON.parse(script.attributes['data-dograh-context']);
  assert.equal(context.page_url, 'https://nexorasalon.online/pricing', 'private query and fragment data must not be sent to Dograh');
  assert.equal(context.today, '2026-12-24', 'the agent receives the India-local date, including the UTC day-boundary case');
  assert.ok(!JSON.stringify(context).includes('private@example.invalid'));
  assert.ok(!JSON.stringify(context).includes('temporary-secret'));
}

{
  const { appended, created } = executeLoader({ hostname: 'preview.nexorasalon.vercel.app' });
  assert.equal(created.length, 0, 'preview hosts must not create the Dograh script');
  assert.equal(appended.length, 0, 'preview hosts must not contact Dograh');
}

{
  const { appended, created } = executeLoader({ hostname: 'nexorasalon.online.evil.example' });
  assert.equal(created.length, 0, 'hostname suffix lookalikes must not load the widget');
  assert.equal(appended.length, 0);
}

{
  const { appended, created } = executeLoader({ hostname: 'nexorasalon.online', existingWidget: true });
  assert.equal(created.length, 0, 'an existing Dograh script must prevent duplicate injection');
  assert.equal(appended.length, 0);
}

console.log('PASS: Dograh loader is canonical-host-only, idempotent, preview-isolated and does not forward URL query or fragment data.');
