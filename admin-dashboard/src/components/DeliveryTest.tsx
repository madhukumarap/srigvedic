import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Play, Pause, RotateCcw, ArrowRight } from 'lucide-react';
import { request, errorText } from '../lib/api';
import type { DataRow } from '../lib/format';

type Demo = {
  order: (DataRow & {id:number; awb:string|null; shipmentStatus:string|null; status:string;
    courier:string|null; shipmentId:string|null; scans:{date:string;activity:string;location:string}[]}) | null;
  mode: string;
  running: boolean;
  step: number;
  count: number;
  next: string|null;
  last: string;
  quotes: {id:number;name:string;rate:number}[];
  label: boolean;
};
export default function DeliveryTest({token,onRows}: {token:string;onRows:(rows:DataRow[])=>void}) {
  const [state,setState]=useState<Demo>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [courier,setCourier]=useState(0);
  const generation=useRef(0);
  const lock=useRef(false);
  const pending=useRef(false);
  const apply=useCallback((d:Demo)=>{
    setState(d);
    onRows(d.order?[d.order]:[]);
  },[onRows]);
  useEffect(()=>{
    const ctrl=new AbortController();
    async function poll(){
      if(document.hidden||pending.current||lock.current)return;
      pending.current=true;
      const rev=generation.current;
      try{
        const d=await request<Demo>('/admin/demo/status',{token,signal:ctrl.signal});
        if(!ctrl.signal.aborted&&rev===generation.current) {
          apply(d);
          setError(old=>old.startsWith('Reconnecting')?'':old);
        }
      }catch(e){if(!ctrl.signal.aborted)setError('Reconnecting · '+errorText(e));}
      finally{pending.current=false;}
    }
    void poll();
    const timer=setInterval(poll,1500);
    return ()=>{ctrl.abort();clearInterval(timer);};
  },[token,apply]);
  async function act(action:string){
    if(lock.current)return;
    lock.current=true;generation.current++;setBusy(true);setError('');
    try{
      const d=await request<Demo>('/admin/demo/action',{method:'POST',token,body:{action,courierId:courier||undefined}});
      if(['reset','sample'].includes(action))setCourier(0);
      apply(d);
    }catch(e){setError(errorText(e));}
    finally{lock.current=false;setBusy(false);}
  }
  const row=state?.order;
  const last=row?.scans[0];
  return (
    <section className="delivery-test" aria-label="Delivery test">
      <div className="dt-top">
        <span><Box size={15}/> LOCAL DEMO · SIMULATED COURIER</span>
        <button disabled={busy} onClick={()=>void act('reset')}><RotateCcw size={14}/> Reset sample</button>
      </div>
      {error&&<div role="alert" className="alert error">{error}</div>}
      {!state?<p>Connecting to the delivery demo…</p>:!row?(
        <>
          <h2>Waiting for your Android order</h2>
          <p className="muted">Tap Place order in the prefilled cart on your phone. The order will appear here automatically.</p>
          <button onClick={()=>void act('sample')} disabled={busy}>Load sample at “Order created”</button>
        </>
      ):(
        <>
          <div className="dt-row">
            <div>
              <h2 aria-live="polite">#{row.id} · {row.shipmentStatus||'Order placed'}</h2>
              <p className="muted">Steel Naivedya Bowls, Set of 3 · ₹225 COD · 5 × 5 × 5 cm · 1 kg</p>
            </div>
            <span className="dt-state">{row.status}</span>
          </div>
          <div className="dt-strip">
            <div><small>Shipment</small><b>{row.shipmentId||'Awaiting creation'}</b></div>
            <div><small>Courier</small><b>{row.courier||'Unassigned'}</b></div>
            <div><small>AWB</small><b>{row.awb||'Pending'}</b></div>
          </div>
          <progress value={state.step} max={state.count} aria-label="Delivery progress"/>
          <div className="dt-row">
            <span>{state.step} of {state.count} steps</span>
            <b>{state.running?'Playing · 7 seconds per step':state.next?'Next · '+state.next:'Journey complete'}</b>
          </div>
          {state.quotes.length>0 && !row.awb &&
            <label>Demo courier
              <select value={courier||state.quotes[0].id} disabled={busy||state.running}
                onChange={e=>setCourier(Number(e.target.value))}>
                {state.quotes.map(q=><option key={q.id} value={q.id}>{q.name} · ₹{q.rate}</option>)}
              </select>
            </label>}
          <div className="actions">
            <button disabled={busy||!state.next} className="primary" onClick={()=>void act(state.running?'pause':'play')}>
              {state.running?<Pause size={16}/>:<Play size={16}/>}{state.running?'Pause':'Start live demo'}
            </button>
            <button disabled={busy||!state.next} onClick={()=>void act('next')}>Next step <ArrowRight size={15}/></button>
            {state.label&&<button onClick={()=>window.print()}>Print demo summary</button>}
          </div>
          <p className="muted">{state.last||'Test order received. Select Start live demo or advance one step at a time.'}</p>
          {last&&<p className="dt-scan">{last.activity} · {last.location} · {last.date} IST</p>}
        </>
      )}
    </section>
  );
}
