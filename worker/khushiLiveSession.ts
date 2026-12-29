import { transitionLiveView, LIVE_VIEW_MAX_MS, type LiveOperation, type LiveRecord, type LiveStore } from '../server/khushiLiveView';

interface Storage {
  get<T>(key:string):Promise<T|undefined>;
  put<T>(key:string,value:T):Promise<void>;
  delete(key:string):Promise<boolean>;
  setAlarm(time:number):Promise<void>;
  transaction<T>(fn:(txn:Storage)=>Promise<T>):Promise<T>;
}
interface State { storage: Storage }
interface Namespace { idFromName(name:string):unknown; get(id:unknown):{fetch(request:Request):Promise<Response>} }

/** One expiring private record per random capability, never a globally shared process cache. */
export class KhushiLiveSession {
  constructor(private readonly state:State) {}
  async fetch(request:Request):Promise<Response> {
    if(request.method!=='POST')return new Response(null,{status:405});
    const op=await request.json() as LiveOperation;
    if(!['write','read','check','close'].includes(op?.kind))return Response.json({ok:false});
    const result=await this.state.storage.transaction(async txn=>{
      const previous=await txn.get<LiveRecord>('live')??null;
      const transition=transitionLiveView(previous,op,Date.now());
      if(transition.next && transition.next!==previous){
        await txn.put('live',transition.next);
        // Erase pixels at heartbeat expiry. Keep a tombstone until the original
        // call lifetime ends so late writes cannot restart a stopped call.
        await txn.setAlarm(transition.next.closed?transition.next.created+LIVE_VIEW_MAX_MS+30_000:transition.next.expires);
      }
      return transition.result;
    });
    return Response.json(result);
  }
  async alarm():Promise<void>{
    await this.state.storage.transaction(async txn=>{
      const record=await txn.get<LiveRecord>('live');
      if(!record)return;
      const now=Date.now();
      const final=record.created+LIVE_VIEW_MAX_MS+30_000;
      if(now>=final){await txn.delete('live');return;}
      if(record.expires<=now){
        await txn.put('live',{...record,view:null,closed:true});
        await txn.setAlarm(final);
      }else await txn.setAlarm(record.expires);
    });
  }
}

export function durableLiveStore(namespace:Namespace):LiveStore {
  return async(key,operation)=>{
    const stub=namespace.get(namespace.idFromName(key));
    const response=await stub.fetch(new Request('https://khushi-internal.invalid/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(operation)}));
    if(!response.ok)return {ok:false};
    return await response.json() as Awaited<ReturnType<LiveStore>>;
  };
}
