import assert from 'node:assert/strict';
import { test } from 'node:test';
import {createRegistrationGateway, registrationPhone} from '../supabase/functions/_shared/openwaRegistration.ts';
const config = {origin:'https://otp.example.invalid',slug:'nexora-registration',apiKey:'wa_live_test_only_no_real_key_12345'};
const ready = {ok:true,service:'openwa-otp',provider:'baileys',whatsappReady:true,activeSenders:1};
const ok = {ok:true,app:config.slug,messageId:'synthetic',expiresIn:300};
const valid = '919876543210'; // synthetic fixture; no network is used
const json = (data,status=200) => new Response(JSON.stringify(data),{status});
const fake = (data,status=200,health=ready) => async (url, options) => {
  assert.equal(new URL(url).origin,config.origin);
  assert.equal(options.redirect,'error');
  if (url.endsWith('/health')){assert.equal(options.headers['x-api-key'],undefined);return json(health);}
  assert.equal(options.headers['x-api-key'],config.apiKey);
  assert.equal(JSON.parse(options.body).phone,valid);
  return json(data,status);
};
test('normalizes India numbers; rejects arbitrary formats', () => {
  assert.equal(registrationPhone('9876543210'),valid);assert.equal(registrationPhone('+919876543210'),valid);
  for(const n of ['1234','+16505551234','91<script>','0000000000',null,9876543210]) assert.throws(()=>registrationPhone(n),{code:'invalid_input'});
});
test('requires fixed HTTPS origin, app slug and server secret',()=>{
  for(const patch of [{origin:'http://example.invalid'},{origin:'https://user:pass@example.invalid'},{origin:config.origin+'/path'},{slug:'../admin'},{apiKey:'bad'}])
    assert.throws(()=>createRegistrationGateway({...config,...patch}),{code:'configuration'});
});
test('sends only to dedicated app and exposes only expiry',async()=>{
  const gateway=createRegistrationGateway(config,async(url,options)=>{
    if(!url.endsWith('/health'))assert.equal(url,config.origin+'/api/v1/apps/'+config.slug+'/send-otp');
    return fake({...ok,otp:'123456',message:'private'})(url,options);
  });
  assert.deepEqual(await gateway.send(valid),{expiresIn:300});
});
test('accepts only explicit successful verification from configured app',async()=>{
  const gateway=createRegistrationGateway(config,async(url,options)=>{
    if(!url.endsWith('/health')){assert.equal(url,config.origin+'/api/v1/apps/'+config.slug+'/verify-otp');assert.equal(JSON.parse(options.body).otp,'123456');}
    return fake({ok:true,app:config.slug,verified:true})(url,options);
  });
  await gateway.verify(valid,'123456');
  for(const data of [{ok:true,app:config.slug},{ok:true,verified:true,app:'other'},{ok:true,app:config.slug,verified:false}])
    await assert.rejects(createRegistrationGateway(config,fake(data)).verify(valid,'123456'),{code:'unavailable'});
});
test('unpaired, simulator and Meta never reach send or verify',async()=>{
  for(const health of [{...ready,provider:'dev'},{...ready,provider:'meta'},{...ready,whatsappReady:false},{...ready,activeSenders:0}]){
    const gateway=createRegistrationGateway(config,async(url)=>{assert.ok(url.endsWith('/health'));return json(health);});
    await assert.rejects(gateway.send(valid),{code:'unavailable'});
    await assert.rejects(gateway.verify(valid,'123456'),{code:'unavailable'});
  }
});
test('rate limit, rejected OTP, invalid success and network fail closed',async()=>{
  await assert.rejects(createRegistrationGateway(config,fake({ok:false},429)).send(valid),{code:'rate_limited'});
  await assert.rejects(createRegistrationGateway(config,fake({ok:false,verified:false},400)).verify(valid,'123456'),{code:'not_verified'});
  await assert.rejects(createRegistrationGateway(config,fake({...ok,messageId:''})).send(valid),{code:'unavailable'});
  await assert.rejects(createRegistrationGateway(config,fake({...ok,expiresIn:900})).send(valid),{code:'unavailable'});
  await assert.rejects(createRegistrationGateway(config,fake(ok)).verify(valid,123456),{code:'invalid_input'});
  await assert.rejects(createRegistrationGateway(config,async()=>{throw new Error(config.apiKey);}).send(valid),e=>e.code==='unavailable'&&!e.message.includes(config.apiKey));
  await assert.rejects(createRegistrationGateway(config,fake(ok)).verify(valid,'abc'),{code:'invalid_input'});
});
