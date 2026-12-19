import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {socialRequest} from "@/lib/crm/social";
import type {Advanced,AdOptions,AdDraft,AdCampaignDetail} from "@/lib/crm/social-ads";
const cls="w-full min-w-0 rounded-md border bg-background p-2 text-sm";
type Props={draft:AdDraft;taskId:string;accountId?:string|undefined;detail:AdCampaignDetail;change:(patch:Advanced)=>void};
function Choice({ctx,source,label,field}:{ctx:Props;source:string;label:string;field:"secondAudience"|"interests"|"audiences"|"exclude"|"video"|"post"|"landscape"|"square"|"logo"}){
 const {draft,taskId,accountId,change}=ctx;
 const [q,setQ]=useState("");
 const [term,setTerm]=useState("");
 const value=draft.advanced?.[field]??"";
 const args={kind:"choices",taskId,provider:draft.provider,source,accountId,pageId:draft.provider==="meta"?draft.pageId:undefined,q:term};
 const query=useQuery({queryKey:["ads-options",args],queryFn:()=>socialRequest<AdOptions>("ads-options",args),enabled:!!accountId&&(source!=="interests"||term.length>=2)&&(source!=="posts"||!!args.pageId),retry:false,staleTime:120000});
 const rows=query.data?.items??[];
 return <div className="grid gap-1"><span>{label}</span>{source==="interests"&&<div className="flex"><input aria-label="Interest search" className={cls} placeholder="e.g. interior design" value={q} onChange={e=>setQ(e.target.value)}/><button type="button" className="px-2" onClick={()=>setTerm(q.trim())}>Find</button></div>}
 <select aria-label={label} className={cls} value={value} onChange={e=>change({[field]:e.target.value})}><option value="">{query.isFetching?"Loading…":"None"}</option>{value&&!rows.some(r=>r.id===value)&&<option value={value}>Saved selection · {value}</option>}{rows.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>
 {(query.isError||query.data?.ok===false)&&<span role="alert">{query.error?.message||query.data?.detail||"Check account permissions"}</span>}
 {query.data?.ok&&rows.length===0&&<span>No matching items in this account.</span>}</div>;
}
export function AdvancedAds(ctx:Props){
 const {draft,detail,change}=ctx;
 const x=draft.advanced??{};
 const [open,setOpen]=useState(false);
 const select=(key:"placement"|"contact"|"channel"|"bid",title:string,values:string[][])=><label>{title}<select className={cls} value={x[key]??""} onChange={e=>change({[key]:e.target.value})}>{values.map(([v,t])=><option value={v} key={v}>{t}</option>)}</select></label>;
 const input=(key:"phone"|"negative"|"business"|"longTitle"|"variant",title:string)=><label>{title}<input className={cls} value={x[key]??""} onChange={e=>change({[key]:e.target.value})}/></label>;
 return <details className="rounded-xl border p-3 text-sm" onToggle={e=>setOpen(e.currentTarget.open)}><summary className="cursor-pointer font-medium">Ad format, audiences & automation</summary>{open&&<div className="mt-3 grid gap-3 sm:grid-cols-2">
 {draft.provider==="meta"?<>
 {select("placement","Placement",[["","Automatic"],["facebook","Facebook"],["instagram","Instagram"],["reels","Instagram Reels"],["stories","Instagram Stories"]])}
 <Choice ctx={ctx} field="video" source="videos" label="Meta video (image becomes cover)"/>
 <Choice ctx={ctx} field="post" source="posts" label="Boost a Page post (Traffic)"/>
 <Choice ctx={ctx} field="interests" source="interests" label="Interest"/>
 <Choice ctx={ctx} field="exclude" source="audiences" label="Exclude audience"/>
 {select("contact","Contact action (Traffic)",[["","Use ad button"],["whatsapp","WhatsApp link"],["call","Call now"]])}
 {x.contact&&input("phone","Phone including country code, digits only")}
 {input("variant","Second ad text")}
 <Choice ctx={ctx} field="secondAudience" source="audiences" label="Separate set B · optional saved audience"/>
 {x.secondAudience?<label>Set B share of total daily budget · {x.secondPercent??50}%<input className={cls} type="range" min={10} max={90} value={x.secondPercent??50} onChange={e=>change({secondPercent:Number(e.target.value)})}/>Choose a different main audience. Each set excludes the other. Future increases go to A. This compares audiences, without random assignment.</label>:<p>Both texts share one ad set and budget.</p>}
 <fieldset><legend>Carousel · add up to 9 more images</legend>{detail.images?.filter(f=>f.id!==draft.imageFileId).map(f=><label className="block" key={f.id}><input type="checkbox" checked={x.cards?.includes(f.id)??false} onChange={e=>change({cards:e.target.checked?[...x.cards??[],f.id]:(x.cards??[]).filter(id=>id!==f.id)})}/> {f.name}</label>)}</fieldset>
 </>:<>
 {select("channel","Campaign type",[["","Search"],["display","Responsive Display"],["pmax","Performance Max"]])}
 {select("bid","Bidding",[["",x.channel?"Maximize conversions":"Maximize clicks"],["conversions","Maximize conversions"],["value","Maximize conversion value"]])}
 {x.channel?<>{input("business","Business name")}{input("longTitle","Long headline")}<Choice ctx={ctx} field="landscape" source="images" label="Landscape image"/><Choice ctx={ctx} field="square" source="images" label="Square image"/><Choice ctx={ctx} field="logo" source="images" label="Square logo"/></>:input("negative","Negative phrases, comma separated")}
 </>}
 {x.channel!=="pmax"&&<Choice ctx={ctx} field="audiences" source="audiences" label="Saved audience / remarketing list"/>}
 {(["dayLimit","monthLimit","maxCpl","costs"] as const).map((k,i)=><label key={k}>{["Daily spend alert","Monthly spend alert","Maximum cost per CRM lead this month","Other costs for net contribution (INR)"][i]}<input className={cls} type="number" min="0" step="0.01" value={x[k]||""} onChange={e=>change({[k]:Number(e.target.value)})}/></label>)}
 <label className="sm:col-span-2"><input type="checkbox" checked={!!x.pause} onChange={e=>change({pause:e.target.checked})}/> Pause automatically at threshold after approval. Reporting delays can allow extra spend. Leave off for alerts only.</label>
 </div>}</details>
}
