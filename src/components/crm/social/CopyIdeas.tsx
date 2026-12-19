import {useState} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {socialRequest} from "@/lib/crm/social";
import type {PostDraft} from "./post-formats";
import {onError} from "./shared";
interface Idea {title:string;caption:string;style:string;tags:string}
export function PublicNotes({id,editable}:{id:string;editable:boolean}){
 const qc=useQueryClient();
 const [value,setValue]=useState<string|null>(null);
 const query=useQuery({queryKey:["public-copy",id],queryFn:()=>socialRequest<{points:string}>("social-growth",{op:"notes",id}),retry:false});
 const save=useMutation({mutationFn:()=>socialRequest("social-growth",{op:"notes",id,points:value}),onError,onSuccess:async()=>{await qc.invalidateQueries({queryKey:["public-copy",id]});await qc.invalidateQueries({queryKey:["copy-ideas",id]});toast.success("Public notes saved");}});
 if(!editable&&!query.data?.points)return null;
 return <div className="my-3 grid gap-2 rounded-lg border p-3 text-sm"><strong>Public points for suggested captions</strong>
 {editable?<><p>Describe the video in one or two lines. Use only public facts. If AI is enabled, these points are sent to the writing service. Save before submitting.</p>
 <Textarea aria-label="Public points" maxLength={700} placeholder="A compact modular kitchen with a pull-out pantry and corner drawers" value={value??query.data?.points??""} onChange={e=>setValue(e.target.value)}/><Button type="button" variant="outline" disabled={value===null||save.isPending} onClick={()=>save.mutate()}>Save public points</Button>{query.error?.message}</>:<p>{query.data?.points}</p>}</div>;
}
export function CopyIdeas({id,platform,draft,change}:{id:string;platform:string;draft:PostDraft;change:(next:Partial<PostDraft>)=>void}){
 const [index,setIndex]=useState(0);
 const q=useQuery({queryKey:["copy-ideas",id],queryFn:()=>socialRequest<{source:string;ideas:Record<string,Idea[]>}>("social-growth",{op:"ideas",id}),staleTime:Infinity,retry:false});
 const ideas=q.data?.ideas[platform]??[],current=ideas[index];
 if(!current)return <p className="text-xs">{q.isPending?"Preparing suggestions…":"Suggestions unavailable. You can still enter your own text."}</p>;
 const youtube=platform==="youtube";
 const apply=()=>{
  if((draft.caption||draft.tags||(youtube&&draft.title))&&!window.confirm("Replace the current text and tags with this suggestion?"))return;
  change({...(youtube?{title:current.title}:{}),caption:youtube?current.caption+"\n\n"+current.tags.split(",").slice(0,3).map(t=>"#"+t.trim().replaceAll(" ","")).join(" "):current.caption,tags:current.tags});
 };
 return <div className="grid gap-2 rounded-lg bg-muted/60 p-3 text-sm"><strong>{q.data?.source} suggestions · {youtube?"Title, description & tags":"Caption & hashtags"}</strong>
 <div className="flex flex-wrap gap-2">{ideas.map((item,i)=><Button key={item.style} type="button" size="sm" variant={index===i?"default":"outline"} onClick={()=>setIndex(i)}>{item.style}</Button>)}</div>
 {youtube&&<b>{current.title}</b>}<p className="whitespace-pre-wrap">{current.caption}</p>
 <p className="break-words text-xs text-muted-foreground">{current.tags.split(",").map(t=>"#"+t.trim().replaceAll(" ","")).join(" ")}</p>
 <Button type="button" variant="outline" onClick={apply}>Use & edit</Button></div>;
}
