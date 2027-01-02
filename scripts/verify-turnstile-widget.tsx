import React from 'react';
import assert from 'node:assert/strict';
import {act,create} from 'react-test-renderer';
import {TurnstileWidget} from '../src/components/TurnstileWidget';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const mockWindow=new EventTarget() as any;
let serial=0;
const ticks=new Map<number,()=>void>();
const widgets=new Map<string,{options:any;token:string;expired:boolean}>();
const removed:string[]=[];
mockWindow.setInterval=(fn:()=>void)=>{ticks.set(++serial,fn);return serial;};
mockWindow.clearInterval=(id:number)=>ticks.delete(id);
mockWindow.turnstile={
 render(_el:any,options:any){const id=`widget-${++serial}`;widgets.set(id,{options,token:'',expired:false});return id;},
 reset(_id:string){/* Deliberately retain the stale provider response until the new callback. */},
 remove(id:string){removed.push(id);widgets.delete(id);},
 getResponse(id:string){return widgets.get(id)?.token;},
 isExpired(id:string){return widgets.get(id)?.expired;},
};
(globalThis as any).window=mockWindow;
const element=new EventTarget();
const tokens:string[]=[];
let view:any;
await act(async()=>{view=create(<TurnstileWidget action="nexora-registration" onToken={token=>tokens.push(token)}/>,{createNodeMock:()=>element});});
let [id,widget]=[...widgets.entries()][0];
assert.equal(widget.options.sitekey,'registration-fixture-key');
assert.equal(widget.options.action,'nexora-registration');
const tick=()=>{for(const f of ticks.values())f();};
await act(async()=>{widget.token='first-proof';widget.options.callback(widget.token);tick();});
assert.deepEqual(tokens,['first-proof']);
await act(async()=>{mockWindow.dispatchEvent(new Event('nexora-turnstile-reset'));tick();widget.options.callback('first-proof');});
assert.deepEqual(tokens,['first-proof',''],'consumed response must never be resurrected after reset');
await act(async()=>{widget.token='fresh-proof';tick();});
assert.deepEqual(tokens,['first-proof','','fresh-proof']);
await act(async()=>{widget.expired=true;tick();widget.options.callback('fresh-proof');});
assert.deepEqual(tokens,['first-proof','','fresh-proof',''],'expired proof cannot be re-published');
await act(async()=>{view.unmount();});
assert.ok(removed.includes(id));assert.equal(ticks.size,0);
widget.options.callback('late-proof');assert.equal(tokens.at(-1),'');
await act(async()=>{view=create(<TurnstileWidget onToken={token=>tokens.push(token)}/>,{createNodeMock:()=>element});});
[id,widget]=[...widgets.entries()][0];
assert.equal(widget.options.sitekey,'lead-fixture-key');assert.equal(widget.options.action,undefined);
await act(async()=>{widget.token='lead-proof';widget.options.callback(widget.token);});
assert.equal(tokens.at(-1),'lead-proof');
await act(async()=>{mockWindow.dispatchEvent(new Event('nexora-turnstile-reset'));tick();});
assert.equal(tokens.at(-1),'','lead reset also blocks a stale response');
await act(async()=>{view.unmount();});
assert.ok(removed.includes(id));assert.equal(ticks.size,0);
console.log('PASS actual Turnstile component: distinct site keys, single-use callback, stale reset/expiry rejection, fresh response sync and cleanup.');
