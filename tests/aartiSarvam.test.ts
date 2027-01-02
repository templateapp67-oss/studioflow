import test from 'node:test';
import assert from 'node:assert/strict';
import { aartiConfigHandler, issueAartiScopeToken, isAartiIsolatedSupabaseUrl, verifyAartiScopeToken } from '../server/aartiSarvam.js';

const baseEnv = {
  NEXORA_AARTI_SCOPE_SIGNING_SECRET: 'test-only-aarti-scope-signing-secret-32-bytes-minimum',
  NEXORA_AARTI_ALLOWED_SALON_SLUGS: 'jaipur-test-salon,second-test-salon',
};

test('issues a short-lived scope only for an allowlisted salon', () => {
  const issued = issueAartiScopeToken('Jaipur-Test-Salon', baseEnv, 1_800_000_000_000);
  assert.ok(issued);
  assert.equal(issued.scope.salonSlug, 'jaipur-test-salon');
  assert.equal(issued.scope.surface, 'website');
  assert.equal(issued.scope.expiresAt - issued.scope.issuedAt, 600);

  const verified = verifyAartiScopeToken(
    issued.token,
    baseEnv,
    1_800_000_001_000,
  );
  assert.equal(verified?.salonSlug, 'jaipur-test-salon');
});

test('does not issue a scope when the salon is not allowlisted', () => {
  assert.equal(issueAartiScopeToken('unapproved-salon', baseEnv, 1_800_000_000_000), null);
});

test('does not issue a scope without a sufficiently long signing secret', () => {
  assert.equal(issueAartiScopeToken('jaipur-test-salon', {
    ...baseEnv,
    NEXORA_AARTI_SCOPE_SIGNING_SECRET: 'short',
  }, 1_800_000_000_000), null);
});

test('rejects altered, malformed and wrongly signed scopes', () => {
  const issued = issueAartiScopeToken('jaipur-test-salon', baseEnv, 1_800_000_000_000);
  assert.ok(issued);
  const [payload, signature] = issued.token.split('.');
  assert.equal(verifyAartiScopeToken(payload + '.' + signature.slice(1), baseEnv, 1_800_000_001_000), null);
  assert.equal(verifyAartiScopeToken(issued.token + '.extra', baseEnv, 1_800_000_001_000), null);
  assert.equal(verifyAartiScopeToken('not-a-token', baseEnv, 1_800_000_001_000), null);
});

test('rejects expired scopes and scopes issued too far in the future', () => {
  const issued = issueAartiScopeToken('jaipur-test-salon', baseEnv, 1_800_000_000_000);
  assert.ok(issued);
  assert.equal(verifyAartiScopeToken(issued.token, baseEnv, 1_800_000_700_000), null);
  assert.equal(verifyAartiScopeToken(issued.token, baseEnv, 1_799_999_900_000), null);
});

test('re-checks the salon allowlist when a tool scope is consumed', () => {
  const issued = issueAartiScopeToken('jaipur-test-salon', baseEnv, 1_800_000_000_000);
  assert.ok(issued);
  const revokedEnv = {
    ...baseEnv,
    NEXORA_AARTI_ALLOWED_SALON_SLUGS: 'second-test-salon',
  };
  assert.equal(verifyAartiScopeToken(issued.token, revokedEnv, 1_800_000_001_000), null);
});

test('Aarti tools accept only an explicitly named isolated Supabase project', () => {
  const testRef = 'abcdefghijklmnopqrst';
  assert.equal(
    isAartiIsolatedSupabaseUrl('https://' + testRef + '.supabase.co', testRef),
    true,
  );
  assert.equal(
    isAartiIsolatedSupabaseUrl('https://zilwgiuiygqqardzutxi.supabase.co', 'zilwgiuiygqqardzutxi'),
    false,
  );
  assert.equal(
    isAartiIsolatedSupabaseUrl('https://otherproject.supabase.co', testRef),
    false,
  );
  assert.equal(
    isAartiIsolatedSupabaseUrl('http://' + testRef + '.supabase.co', testRef),
    false,
  );
  assert.equal(
    isAartiIsolatedSupabaseUrl('https://user:pass@' + testRef + '.supabase.co', testRef),
    false,
  );
});

test('globally disabled Aarti config is a constant denial without shared rate-limit or scope work', async () => {
  const names = ['NEXORA_AARTI_ENABLED','NEXORA_AARTI_WIDGET_PREVIEW'];
  const previous = names.map(name=>process.env[name]);
  try {
    for(const name of names) process.env[name] = 'false';
    const result: {status?:number;body?:unknown;headers:Record<string,string>} = {headers:{}};
    const response = {setHeader(name:string,value:string){result.headers[name]=value;return this;},status(code:number){result.status=code;return this;},json(body:unknown){result.body=body;return this;}};
    await aartiConfigHandler({method:'GET',originalUrl:'/api/aarti/config?slug=unapproved-salon'} as Parameters<typeof aartiConfigHandler>[0],response as unknown as Parameters<typeof aartiConfigHandler>[1]);
    assert.equal(result.status,200);
    assert.deepEqual(result.body,{enabled:false,preview:false,mode:'disabled'});
    assert.equal(result.headers['Cache-Control'],'no-store');
  } finally {
    names.forEach((name,index)=>{if(previous[index]===undefined) delete process.env[name];else process.env[name]=previous[index];});
  }
});

test('closing Aarti cancels pending SDK creation and ignores stale events', async () => {
  const {createRequire} = await import('node:module');
  const require = createRequire(import.meta.url);
  const React = require('react');
  const {act, create} = require('react-test-renderer');
  const {AartiVoiceAssistantWidget} = await import('../src/components/AartiVoiceAssistantWidget.js');
  const globals = globalThis as unknown as Record<string, unknown>;
  const original = {window: globals.window, fetch: globals.fetch, IS_REACT_ACT_ENVIRONMENT: globals.IS_REACT_ACT_ENVIRONMENT};
  let renderer: any;
  let resolveSession: (value: any) => void = () => {};
  let onState: (value: string) => void = () => {};
  let starts = 0;
  let stops = 0;
  const session = {async start(){starts++;}, async stop(){stops++;}, async waitForConnect(){return true;}};
  const deferred = new Promise(resolve => {resolveSession = resolve;});
  let creations = 0;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  globals.fetch = async () => new Response(JSON.stringify({enabled:true, mode:'test_only', scopeToken:'fixture', baseUrl:'/api/aarti/runtime/', agentConfig:{}}));
  globals.window = {NEXORA_AARTI_VOICE_SDK:{createSession(options: any){onState=options.onState; return ++creations === 1 ? deferred : Promise.resolve(session);}}};
  try {
    await act(async()=>{renderer=create(React.createElement(AartiVoiceAssistantWidget,{slug:'jaipur-test-salon',salonName:'Fixture'}));});
    const launcher = () => renderer.root.findByProps({'aria-label':'Open Aarti voice assistant'});
    const startButton = () => renderer.root.findAllByType('button').find((b:any)=> b.props.className.includes('bg-violet-700'));
    const status = () => renderer.root.findByProps({role:'status'}).children.join('');
    await act(async()=>{launcher().props.onClick();});
    await act(async()=>{startButton().props.onClick();startButton().props.onClick();});
    assert.equal(creations,1);
    assert.equal(status(),'Connecting to Aarti…');
    await act(async()=>{renderer.root.findByProps({'aria-label':'Close Aarti assistant'}).props.onClick();});
    await act(async()=>{onState('connected'); resolveSession(session); await deferred;});
    assert.equal(starts,0);
    assert.equal(stops,1);
    assert.equal(renderer.root.findAllByProps({role:'dialog'}).length,0);
    await act(async()=>{launcher().props.onClick();});
    await act(async()=>{startButton().props.onClick();});
    assert.equal(starts,1);
    assert.equal(status(),'Aarti is listening.');
    await act(async()=>{onState('disconnected');});
    assert.equal(status(),'Ready when you are.');
    assert.equal(stops,2);
  } finally {
    if(renderer) await act(async()=>{renderer.unmount();});
    for(const [key,value] of Object.entries(original)){if(value===undefined) delete globals[key]; else globals[key]=value;}
  }
});
