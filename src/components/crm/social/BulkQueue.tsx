import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {socialApi,socialPublishingApi,type SocialBoard,type SocialQueueInput} from "@/lib/crm/social";
import {PostComposer} from "./PostComposer";
import {approvedContent,when} from "./shared";
function Prepare({id,stage}:{id:string;stage:(item:SocialQueueInput)=>void}){
 const detail=useQuery({queryKey:["social-detail",id],queryFn:()=>socialApi.detail(id)});
 const data=useQuery({queryKey:["social-publishing",id],queryFn:()=>socialPublishingApi.read(id)});
 if(!detail.data||!data.data)return <p>{detail.error?.message??data.error?.message??"Reading approved files…"}</p>;
 if(!data.data.canManage)return <p>Publishing permission required.</p>;
 return <PostComposer taskId={id} data={data.data} files={detail.data.files.filter(f=>f.stored&&f.kind==="work")} stage={stage} onQueued={()=>Promise.resolve()}/>;
}
export function BulkQueue({board}:{board:SocialBoard}){
 const [batch,setBatch]=useState<SocialQueueInput[]>([]);
 const [id,pick]=useState("");
 const qc=useQueryClient();
 const submit=useMutation({mutationFn:async()=>{
  for(const item of batch){
   try{
    if(!item.runAt||Date.parse(item.runAt)<=Date.now())throw new Error("Select a future time");
    const state=await socialPublishingApi.read(item.id);
    if(state.jobs.some(j=>j.platform===item.platform&&!["failed","cancelled"].includes(j.status)))throw new Error("Post already exists. Check the task.");
    await socialPublishingApi.queue(item);
    setBatch(list=>list.filter(i=>i!==item));
   }catch(error){toast.error(item.platform+" · "+(error instanceof Error?error.message:"Check task status"));}
  }
 },onSettled:async()=>{await qc.invalidateQueries({queryKey:["growth"]});await qc.invalidateQueries({queryKey:["social-board"]});await qc.invalidateQueries({queryKey:["social-publishing"]});}});
 return <details className="rounded-xl border p-3"><summary className="cursor-pointer font-medium">Schedule several approved tasks</summary>
 <fieldset disabled={submit.isPending} className="mt-2 grid gap-2 text-sm">
 <p>Prepare up to 20 posts. The batch stays on this screen until you schedule it.</p>
 <select aria-label="Approved task" className="rounded border bg-background p-2" value={id} onChange={e=>pick(e.target.value)}><option value="">Choose a task</option>{approvedContent(board.tasks).map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select>
 {id&&<Prepare id={id} key={id} stage={item=>setBatch(prev=>[...prev.filter(i=>i.id!==item.id||i.platform!==item.platform),item])}/>}
 {batch.map(item=><div key={item.id+item.platform} className="rounded border p-2">{board.tasks.find(t=>t.id===item.id)?.title} · {item.platform} · {when(item.runAt??null)} · {item.title} <p>{item.caption}</p><Button size="sm" variant="outline" onClick={()=>setBatch(list=>list.filter(i=>i!==item))}>Remove</Button></div>)}
 <Button disabled={!batch.length||batch.length>20||submit.isPending} onClick={()=>{if(window.confirm("Schedule "+batch.length+" approved posts?"))submit.mutate()}}>Schedule batch ({batch.length})</Button>
 </fieldset></details>;
}
