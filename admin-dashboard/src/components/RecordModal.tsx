import {useEffect,useRef,useState,type FormEvent} from "react";
import {LoaderCircle,Save} from "lucide-react";
import {resources,type Config,type Field} from "../config/resources";
import {initialValues,buildBody,humanize,recordTitle,type DataRow,type Values} from "../lib/format";
import {request,unwrapList,errorText,isAbort,AuthError} from "../lib/api";
import Modal from "./Modal";

type Props={config:Config;row:DataRow|null;token:string;onSave:(body:DataRow)=>Promise<void>;onClose:()=>void;onAuthError:(error:AuthError)=>void};
export default function RecordModal({config,row,token,onSave,onClose,onAuthError}:Props){
  const [values,setValues]=useState<Values>(()=>initialValues(config.fields,row));
  const [saving,setSaving]=useState(false),[error,setError]=useState("");
  const [lookups,setLookups]=useState<Record<string,DataRow[]>>({}),[lookupError,setLookupError]=useState<Record<string,string>>({});
  const lock=useRef(false);
  useEffect(()=>{
    const controller=new AbortController();
    for(const key of [...new Set(config.fields.flatMap(f=>f.lookup?[f.lookup]:[]))]){
      request(`/admin/${key}`,{token,signal:controller.signal}).then(value=>setLookups(old=>({...old,[key]:unwrapList(value)})))
        .catch(e=>{if(isAbort(e))return;if(e instanceof AuthError){onAuthError(e);return;}setLookupError(old=>({...old,[key]:errorText(e)}));});
    }
    return()=>controller.abort();
  },[config,token,onAuthError]);
  function change(name:string,value:string){setValues(v=>({...v,[name]:value}));setError("");}
  async function submit(e:FormEvent){
    e.preventDefault();if(lock.current)return;setError("");
    try{const body=buildBody(config.fields,values,row);lock.current=true;setSaving(true);await onSave(body);}
    catch(e){setError(errorText(e));}finally{lock.current=false;setSaving(false);}
  }
  function fieldInput(f:Field){
    const value=values[f.name]??"";
    const props={id:"form-"+f.name,value,required:f.required,disabled:saving,onChange:(e:{target:{value:string}})=>change(f.name,e.target.value)};
    if(f.type==="boolean")return <div className="toggle-field"><button type="button" role="switch" aria-checked={value==="true"} aria-label={f.label} className={"toggle "+(value==="true"?"on":"")} disabled={saving} onClick={()=>change(f.name,value==="true"?"false":"true")}><span/></button><strong>{value==="true"?"On":"Off"}</strong></div>;
    if(f.lookup&&lookups[f.lookup]?.length){
      const opts=lookups[f.lookup].filter(x=>x.id!=null);const options=new Set(opts.map(x=>String(x.id)));
      return <select {...props}><option value="">Select {f.label.toLowerCase()}</option>{value&&!options.has(value)&&<option value={value}>Current ID #{value}</option>}{opts.map(x=><option key={String(x.id)} value={String(x.id)}>{recordTitle(x,resources[f.lookup!])} · #{String(x.id)}</option>)}</select>;
    }
    if(f.type==="textarea"||f.type==="json")return <textarea rows={f.type==="json"?5:3} spellCheck={f.type!=="json"} {...props}/>;
    if(f.type==="select"){const options=Array.from(new Set([...(f.options??[]),...(value?[value]:[])]));return <select {...props}><option value="">Select</option>{options.map(o=><option key={o} value={o} disabled={!f.options?.includes(o)}>{o==="kn"?"Kannada":o==="en"?"English":humanize(o)}{!f.options?.includes(o)?" (current)":""}</option>)}</select>;}
    const type=f.type==="integer"||f.type==="decimal"?"number":f.type;
    return <input type={type} step={f.type==="integer"?1:f.type==="decimal"?"0.01":undefined} min={f.min} max={f.max} {...props}/>;
  }
  return <Modal title={(row?"Edit ":"Add ")+config.singular.toLowerCase()} description={row?recordTitle(row,config):config.description} onClose={onClose} busy={saving}>
    <form onSubmit={submit}>
      <div className="modal-body form-grid">
        {config.fields.map(f=><div className={"field "+(f.type==="textarea"||f.type==="json"?"wide":"")} key={f.name}><label htmlFor={"form-"+f.name}>{f.label}{f.required&&<span className="required"> *</span>}</label>{fieldInput(f)}{f.hint&&<small>{f.hint}</small>}{f.lookup&&lookupError[f.lookup]&&<small>Lookup could not load; enter the valid numeric ID manually.</small>}</div>)}
        {!!error&&<div className="alert error wide" role="alert">{error}</div>}
      </div>
      <footer className="modal-footer"><button type="button" disabled={saving} onClick={onClose}>Cancel</button><button className="primary" type="submit" disabled={saving}>{saving?<LoaderCircle size={16} className="spin"/>:<Save size={16}/>} {saving?"Saving…":"Save "+config.singular.toLowerCase()}</button></footer>
    </form>
  </Modal>;
}
