import {Benchmark,Quality,VideoEditor,useStats} from "./Studio";
import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {socialRequest} from "@/lib/crm/social";
import type {PostDraft} from "./post-formats";
import {onError} from "./shared";
type Row=Record<string,string|number|null>;
interface Job {title:string;platform:string;id:string;runAt:string;status:string;failure:string|null;canRead:boolean}
interface Overview {jobs:Job[];people:Row[];cities:Row[];slots:Row[];health:Row[];campaigns:Row[];frequency:string}
interface Entry {title:string;id:string;name:string;caption:string;tags:string;platform:string;expires:string;text:string;author:string}
const input="w-full rounded border bg-background p-2 text-sm";
async function api<T>(data:unknown){
 const r=await socialRequest<T & {problem?:string}>("social-growth",data);
 if(r.problem)throw new Error(r.problem);
 return r;
}
function useEdit(){
 const qc=useQueryClient();
 return useMutation({mutationFn:(data:unknown)=>api(data),onError,onSuccess:async()=>{toast.success("Done");await Promise.all(["growth","social-publishing","social-board","ads-campaigns"].map(key=>qc.invalidateQueries({queryKey:[key]})))}});
}
function useList(data:object,enabled=true){
 return useQuery({queryKey:["growth",data],queryFn:()=>api<{items:Entry[]}>(data),enabled,retry:false,staleTime:60000});
}
export function ComposerTools({draft,change,account}:{draft:PostDraft;change:(d:Partial<PostDraft>)=>void;account:string}){
 const [open,setOpen]=useState(false);
 const templates=useList({op:"templates"},open);
 const lists=useList({op:"playlists",account},!!account);
 const edit=useEdit();
 return <>
 {account&&<label>Playlist<select className={input} value={draft.playlist??""} onChange={e=>change({playlist:e.target.value})}><option value="">No playlist</option>{lists.data?.items.map(r=><option value={r.id} key={r.id}>{r.name}</option>)}</select>{lists.error?.message}</label>}
 <details onToggle={e=>setOpen(e.currentTarget.open)}><summary className="cursor-pointer text-sm">My saved captions & hashtags</summary>
 {templates.error?.message}{templates.data?.items.map(t=><div className="flex gap-2" key={t.id}><Button variant="outline" type="button" onClick={()=>change({caption:t.caption,tags:t.tags})}>{t.title}</Button><Button type="button" variant="ghost" onClick={()=>{if(window.confirm("Remove this template?"))edit.mutate({op:"forget",id:t.id})}}>Remove</Button></div>)}
 <Button className="mt-2" type="button" variant="outline" disabled={edit.isPending||!(draft.caption||draft.tags)} onClick={()=>{const title=window.prompt("Template name");if(title)edit.mutate({op:"template",title,caption:draft.caption,tags:draft.tags})}}>Save current text</Button></details></>;
}
export function Channels(){
 const list=useList({op:"channels"});
 const edit=useEdit();
 return <div className="grid gap-2 text-sm"><strong>Additional destinations for publishing</strong>{list.error?.message}
 {list.data?.items.map(r=><div className="flex flex-wrap items-center justify-between gap-2" key={r.platform+r.id}>{r.name} · {r.platform} {r.expires&&" · expiry "+r.expires+" UTC"}<Button size="sm" variant="outline" disabled={edit.isPending} onClick={()=>{if(window.confirm("Disconnect this destination? Pending posts for it will fail."))edit.mutate({op:"remove",platform:r.platform,account:r.id})}}>Disconnect</Button></div>)}</div>;
}
export function OutsideAction({id,status,name}:{id:string;status:string;name:string}){
 const edit=useEdit(),action=status==="active"?"pause":"resume";
 return <Button size="sm" variant="outline" disabled={edit.isPending} onClick={()=>{if(window.confirm(action==="resume"?"Resume "+name+" with its existing live budget? This spends money.":"Pause "+name+" on the platform?"))edit.mutate({op:"outside",id,action,confirm:true})}}>{status==="active"?"Pause":"Resume"}</Button>;
}
function Table({rows,title}:{rows:Row[];title:string}){
 const keys=Object.keys(rows[0]??{});
 return <details className="min-w-0 rounded-lg border p-3"><summary className="cursor-pointer font-medium">{title} ({rows.length})</summary>
 {rows.length===0?<p className="py-3">No matching records yet.</p>:<div className="mt-2 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{keys.map(k=><th scope="col" className="p-2 capitalize" key={k}>{k.replace(/([A-Z])/g," $1")}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr className="border-t" key={i}>{keys.map(k=><td className="whitespace-nowrap p-2" key={k}>{r[k]??"—"}</td>)}</tr>)}</tbody></table></div>}</details>;
}
export function Terms({id}:{id:string}){
 const query=useQuery({queryKey:["growth","terms",id],queryFn:()=>api<{items:Row[]}>({op:"terms",id}),enabled:false,retry:false});
 return <div><Button variant="outline" disabled={query.isFetching} onClick={()=>void query.refetch()}>Read search terms</Button>{query.error?.message}{query.data&&<Table rows={query.data.items} title="Top search terms · 30 days"/>}</div>;
}
function Comments({j}:{j:Job}){
 const base={platform:j.platform,id:j.id};
 const query=useList({op:"comments",...base});
 const send=useEdit();
 return <div className="grid gap-2 rounded border p-3"><strong>{j.platform} · {j.title}</strong>{j.platform==="youtube"&&<VideoEditor key={j.id} id={j.id}/>}<p>Latest 50 top-level comments</p>
 {query.isFetching?"Reading comments…":query.error?.message??(!query.data?.items.length?"No comments yet":"")}
 {query.data?.items.map(c=><div key={c.id} className="border-t py-2"><b>{c.author}</b> {c.text} <Button size="sm" variant="outline" disabled={send.isPending} onClick={()=>{const text=window.prompt("Public reply to "+c.text);if(text?.trim()&&window.confirm("Post this reply publicly?\n"+text))send.mutate({op:"reply",...base,parent:c.id,text})}}>Reply</Button></div>)}</div>;
}
const keyOf=(j:Job)=>j.id+j.platform;
const day=(date:Date)=>date.toLocaleDateString("sv-SE");
function Queue({jobs}:{jobs:Job[]}){
 const [post,setPost]=useState("");
 const [dates,setDates]=useState<Record<string,string>>({});
 const edit=useEdit();
 const live=jobs.filter(j=>j.status==="published"&&j.canRead);
 const selected=live.find(j=>keyOf(j)===post);
 const pending=jobs.filter(j=>j.status==="pending");
 const changes=pending.filter(j=>dates[keyOf(j)]);
 const [offset,setOffset]=useState(0);
 const [now]=useState(()=>Date.now());
 const days=Array.from({length:7},(_,i)=>new Date(now+(offset+i)*86400000));

 return <div className="grid min-w-0 gap-3">
 <details className="rounded border p-3"><summary className="cursor-pointer">Comments · {live.length} CRM posts</summary>
 <select aria-label="Choose published post" className={input} value={post} onChange={e=>setPost(e.target.value)}><option value="">Choose a post</option>{live.map(j=><option key={keyOf(j)} value={keyOf(j)}>{j.platform} · {j.title}</option>)}</select>{selected&&<Comments j={selected}/>}</details>
 <details className="min-w-0 rounded border p-3"><summary className="cursor-pointer">Schedule · {pending.length} pending</summary>
 <p className="my-2">Drag a post to another day or change multiple times below. Times use this device’s timezone.</p>
 <div className="flex justify-between"><button onClick={()=>setOffset(offset-7)}>← Previous</button><button onClick={()=>setOffset(offset+7)}>Next →</button></div>
 <div className="my-3 grid grid-cols-7 gap-1 max-md:hidden">{days.map(date=><div key={day(date)} className="min-h-24 rounded border p-1 text-xs" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData("text/plain"),j=pending.find(r=>keyOf(r)===id);if(j)setDates({...dates,[id]:day(date)+"T"+(dates[id]?.slice(11)??new Date(j.runAt).toTimeString().slice(0,5))})}}>{day(date).slice(5)}{pending.filter(j=>(dates[keyOf(j)]?.slice(0,10)??day(new Date(j.runAt)))===day(date)).map(j=><button type="button" key={keyOf(j)} className="my-1 cursor-grab break-words rounded bg-primary/10 p-1" draggable onDragStart={e=>e.dataTransfer.setData("text/plain",keyOf(j))}>{j.platform} · {j.title}</button>)}</div>)}</div>
 {pending.map(j=><label className="my-1 grid items-center gap-2 sm:grid-cols-2" key={keyOf(j)}>{j.platform} · {j.title}<input type="datetime-local" className={input} value={dates[keyOf(j)]??day(new Date(j.runAt))+"T"+new Date(j.runAt).toTimeString().slice(0,5)} onChange={e=>setDates({...dates,[keyOf(j)]:e.target.value})}/></label>)}
 <Button disabled={edit.isPending||!changes.length||changes.length>50} onClick={()=>edit.mutate({op:"move",jobs:changes.map(j=>({id:j.id,platform:j.platform,previous:j.runAt,runAt:new Date(dates[keyOf(j)]??j.runAt).toISOString()}))},{onSuccess:()=>setDates({})})}>Reschedule {changes.length} posts</Button></details>
 <Table rows={jobs.filter(j=>j.status!=="published"&&j.status!=="pending").map(j=>({title:j.title,platform:j.platform,status:j.status,failure:j.failure}))} title="Sending, failed and needs check"/>
 </div>;
}
export function Growth({area}:{area:"content"|"employees"|"marketing"|"api"}){
 const query=useQuery({queryKey:["growth","overview"],queryFn:()=>api<Overview>({op:"overview"}),retry:false});
 const edit=useEdit();
 const status=useStats("health",area==="api"),dest=useStats("destinations",area==="marketing");
 const [rate,setRate]=useState(0);
 const data=query.data;
 if(!data)return <p>{query.error?.message??"Reading performance…"}</p>;
 if(area==="content")return <Queue jobs={data.jobs}/>;
 if(area==="api")return <div className="grid gap-3"><Channels/>{status.error?.message}{status.data&&<><strong>{status.data.worker===null||status.data.worker>5?"Check scheduler · no recent worker signal":"Social worker · "+status.data.worker+" min ago"}</strong><Table title="Account health · UTC" rows={status.data.items}/><Table title="Publishing queue" rows={status.data.queue}/></>}<Table title="Job activity · UTC" rows={data.health}/></div>;
 const next=data.people.toSorted((a,b)=>Number(a["openWork"])-Number(b["openWork"]))[0];
 return <div className="grid min-w-0 gap-3 text-sm">
 {area==="employees"?<><details className="rounded-xl border p-3"><summary>Incentive estimate · all time</summary><label>INR per approved task<input className={input} type="number" min={0} value={rate} onChange={e=>setRate(Math.max(0,Number(e.target.value)))}/></label><Table rows={data.people.map(r=>({employee:r["employee"]??"",estimate:rate*Number(r["approved"])}))} title="Estimate only · no payroll changes"/></details><Table title="All-time task owners · ranked by approvals" rows={data.people}/>{next&&<p>Lightest open workload among task owners · {next["employee"]} ({next["openWork"]})</p>}</>:<>
 <Quality/><Benchmark/>{dest.error?.message}{dest.data&&<Table title="Published by destination · views where available" rows={dest.data.items}/>}
 <Table title="All-time campaigns · contribution = confirmed INR payments less ads and entered costs" rows={data.campaigns}/>
 <Table title="City & sales stage · repeats within each row" rows={data.cities}/>
 <Table title="Posting hours by average lifetime views · IST, at least 3 posts" rows={data.slots}/>
 <label>Email my performance summary<select className={input} value={data.frequency} disabled={edit.isPending} onChange={e=>edit.mutate({op:"digest",frequency:e.target.value})}><option value="off">Off</option><option value="daily">Daily after 8 AM IST</option><option value="weekly">Monday after 8 AM IST</option><option value="monthly">Previous month · 1st after 8 AM IST</option></select></label></>}
 </div>;
}
