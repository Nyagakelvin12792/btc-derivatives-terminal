'use client';
import {useRef,useState} from 'react';

const url=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/,'');
const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
import {chartSnapshot as snapshot,restoreChart,validateLayout} from './workspace-transfer';
const table='/rest/v1/chart_workspaces';
type Session={access_token:string,user:{id:string,email:string}};
type Row={revision:string,payload:Record<string,string|null>};

export default function WorkspaceAccount(){
 const dialog=useRef<HTMLDialogElement>(null);
 const [email,E]=useState(''),[code,C]=useState(''),[message,M]=useState('');
 const [session,S]=useState<Session|null>(null),[busy,B]=useState(false);
 async function request(path:string,method:string,body?:unknown,token?:string){
  if(!url||!key) throw Error('Configure the public Supabase URL and publishable key.');
  const r=await fetch(url+path,{method,cache:'no-store',headers:{apikey:key,'Content-Type':'application/json',Prefer:'return=representation',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  if(!r.ok) throw Error('Request failed ('+r.status+'). Check sign-in, connection and database setup.');
  const raw=await r.text();
  return raw?JSON.parse(raw):null;
 }
 async function run(action:string){
  B(true);M('');
  try{
   if(action==='send'){await request('/auth/v1/otp','POST',{email:email.trim()});M('Enter the email code.');return;}
   if(action==='verify'){const s=await request('/auth/v1/verify','POST',{email:email.trim(),token:code.trim(),type:'email'});S(s);C('');return;}
   if(!session)return;
   const {access_token:token,user}=session;
   if(action==='logout'){S(null);await request('/auth/v1/logout?scope=local','POST',undefined,token);return;}
   const filter='?owner=eq.'+user.id;
   const [row]:Row[]=await request(table+filter,'GET',undefined,token);
   const version='workspace.revision.'+user.id;
   if(action==='save'){
    if(row && row.revision!==localStorage.getItem(version))throw Error('A different cloud revision exists. Restore before editing or saving.');
    if(!confirm('Save this browser layout to '+user.email+'?'))return;
    const revision=crypto.randomUUID();
    const rows=await request(row?table+filter+'&revision=eq.'+row.revision:table,row?'PATCH':'POST',{owner:user.id,revision,payload:snapshot()},token);
    if(!rows?.length)throw Error('Cloud layout changed. Local changes retained.');
    localStorage.setItem(version,revision);M('Cloud layout saved.');return;
   }
   if(!row)throw Error('No saved layout yet.');
   validateLayout(row.payload);
   if(!confirm('Back up this browser layout and restore the cloud copy? Reload ends this sign-in.'))return;
   restoreChart(row.payload,'workspace.backup.'+Date.now(),()=>localStorage.setItem(version,row.revision));
   document.documentElement.dataset.restoringLayout='yes';
   location.reload();
  }catch(e){M(String(e));}finally{B(false);}
 }
 return <><button type="button" className="px-2 text-xs" onClick={()=>dialog.current?.showModal()}>Account</button>
 <dialog ref={dialog} className="fixed m-auto w-80 rounded-xl bg-slate-900 p-5 text-sm text-white backdrop:bg-black/60">
 <h2>Chart workspace</h2>
 <p className="my-3 text-xs">Manual cloud copy. Layouts remain on this browser after sign-out. Use a private device. Sign in again after reload.</p>
 <fieldset disabled={busy} className="grid gap-3">
 {!session?<><input aria-label="Email" placeholder="Email" value={email} onChange={e=>E(e.target.value)}/><button onClick={()=>run('send')}>Send code</button>
 <input aria-label="Email code" placeholder="Email code" value={code} onChange={e=>C(e.target.value)}/><button onClick={()=>run('verify')}>Sign in</button></>:<>
 <p>{session.user.email}</p><button onClick={()=>run('save')}>Save layout</button><button onClick={()=>run('restore')}>Restore layout</button><button onClick={()=>run('logout')}>Sign out</button></>}
 <p role="status">{message}</p><button onClick={()=>dialog.current?.close()}>Close</button></fieldset></dialog></>;
}
