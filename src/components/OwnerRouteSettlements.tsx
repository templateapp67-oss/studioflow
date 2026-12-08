import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
type Entry={booking_id:string;created_at:string;owner_advance_paise:number;platform_advance_paise:number;transfer_status:string;environment:string|null;due_at:string|null;provider_settlement_id:string|null;booking_status:string;payment_status:string};
const money=(paise:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(paise/100);
export function OwnerRouteSettlements(){
 const [rows,setRows]=useState<Entry[]>([]);
 const [status,setStatus]=useState('Loading settlement records…');
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{let active=true;setRows([]);setStatus('Loading settlement records…');
 void supabase.rpc('studioflow_owner_route_history').then(({data,error})=>{if(!active)return;if(error||!Array.isArray(data)){setStatus('Settlement records unavailable. Retry.');return;}setRows(data as Entry[]);setStatus(data.length?'':'No eligible marketplace booking allocations yet.');});
 return()=>{active=false;};},[refresh]);
 return <section className="workspace-card" aria-label="Earnings and settlements">
 <h2>Earnings &amp; Settlements</h2><p className="muted">Marketplace Partner — Coming Soon. Live transfers and withdrawals are disabled. Allocations are not bank credits. TEST simulations are not settlements.</p>
 <button type="button" className="secondary-action" onClick={()=>setRefresh(v=>v+1)}>Refresh</button>
 <button type="button" disabled>Request withdrawal — Coming Soon</button>
 {status&&<p role="status">{status}</p>}
 {rows.map(row=><div key={row.booking_id} className="border-b py-2 text-sm">
 <strong>{row.booking_id.slice(0,8).toUpperCase()}</strong> · {row.booking_status} · {row.payment_status}
 <p>Owner advance allocation: {money(row.owner_advance_paise)} · Nexora allocation: {money(row.platform_advance_paise)}</p>
 <p>Transfer: {row.transfer_status.replaceAll('_',' ')} {row.environment?'· '+row.environment.toUpperCase():''}</p>
 {row.provider_settlement_id&&<p>Settlement reference: {row.provider_settlement_id}</p>}
 </div>)}</section>;
}
