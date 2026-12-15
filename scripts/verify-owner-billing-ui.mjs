import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
const result = await build({
  entryPoints: ['scripts/verify-owner-billing-ui.tsx'], bundle: true, platform: 'node', format: 'esm',
  packages: 'external', write: false,
  loader: { '.css': 'empty', '.jpg': 'dataurl', '.jpeg': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl' },
  plugins: [{
    name: 'section08-isolated-supabase-fixture',
    setup(build) {
      build.onResolve({ filter: /(?:^|\/)supabase$/ }, args => ({ path: 'supabase-fixture', namespace: 'section08' }));
      build.onLoad({ filter: /.*/, namespace: 'section08' }, () => ({
        loader: 'js',
        contents: `
          const state = () => globalThis.__section08Fixture;
          export const uploadSalonImage = async () => '';
        export const websiteLink = slug => 'https://example.test/' + (slug ?? '');
        export const supabase = {
            auth: {
              getSession: async () => ({ data: { session: state().signedIn ? { user: { id: state().userId } } : null }, error: null }),
              getUser: async () => ({ data: { user: state().signedIn ? { id: state().userId } : null }, error: null }),
              onAuthStateChange: callback => { state().authCallbacks.add(callback); return { data: { subscription: { unsubscribe: () => state().authCallbacks.delete(callback) } } }; },
            },
            rpc: async name => {
              const requestedUserId = state().userId;
              state().rpcCalls.push({ name, userId: requestedUserId });
              if (name === 'get_subscription_payment_receipt_context') return { data: requestedUserId === state().userId ? state().receiptContext : null, error: null };
              if (name !== 'studioflow_owner_billing') return { data: [], error: null };
              if (state().delayedBillingOwner === requestedUserId) await new Promise(resolve => { state().releaseDelayedBilling = resolve; });
              return state().billingError ? { data: null, error: new Error('temporary snapshot outage') } : { data: state().signedIn ? (state().snapshotByUser?.[requestedUserId] ?? state().snapshot) : null, error: null };
            },
            functions: { invoke: async (_name, options) => options?.body?.action === 'status'
              ? state().gatewayUnavailable ? { data: null, error: new Error('subscription service unavailable') } : { data: { success: true, gateway_configured: false, webhook_configured: false, database_safe: true, checkout_enabled: false, mode: 'unconfigured' }, error: null }
              : { data: { success: true }, error: null } },
            from: table => { state().fromTables.push(table); return { select() { return this; }, eq(_column, value) { this.ownerId = value; return this; }, maybeSingle: async function() { return { data: state().signedIn && this.ownerId === state().userId ? state().preference : null, error: null }; }, upsert(values) { state().savedPreference = values; state().preference = { subscription_renewal_enabled: values.subscription_renewal_enabled, subscription_renewal_in_app_enabled: values.subscription_renewal_in_app_enabled }; return this; }, single: async function() { return { data: state().signedIn && state().savedPreference?.owner_id === state().userId ? state().preference : null, error: null }; } }; },
            uploadSalonImage: async () => '',
            websiteLink: slug => 'https://example.test/' + (slug ?? ''),
          };
        `,
      }));
    },
  }],
});
const checked = spawnSync(process.execPath, ['--input-type=module'], { input: result.outputFiles[0].text, encoding: 'utf8', timeout: 30000, maxBuffer: 2_000_000 });
if (checked.stdout) process.stdout.write(checked.stdout);
if (checked.stderr) process.stderr.write(checked.stderr);
if (checked.error) throw checked.error;
process.exitCode = checked.status ?? 1;
