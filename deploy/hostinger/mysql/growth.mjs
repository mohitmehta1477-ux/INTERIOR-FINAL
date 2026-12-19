import {suggest} from './captions.mjs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { socialScope,socialVisible,socialPermissions,socialTask,socialEvent,socialSqlDate,socialIso } from './social.mjs';
import { withTransaction } from './transaction.mjs';
import { decryptCredentials } from './social-credentials.mjs';
import { GRAPH, platformCall, googleAccessToken, googleCategory, metaCategory } from './social-platforms.mjs';
import { adsAccount } from './ads-connect.mjs';
import { searchTerms,metaSetStatus,googleSetStatus } from './ads-platforms.mjs';

const deny=()=>{throw new Error('permission-denied')};
const uuid=z.string().uuid();
const network=z.enum(['facebook','instagram','youtube']);
const identity=z.string().min(1).max(200);
const job=z.object({id:uuid,platform:network});
const operations=z.discriminatedUnion('op',[
 z.object({op:z.literal('notes'),id:uuid,points:z.string().trim().max(700).optional()}).strict(),
 z.object({op:z.literal('ideas'),id:uuid}).strict(),
 ...['overview','templates','channels'].map(op=>z.object({op:z.literal(op)}).strict()),
 z.object({op:z.literal('remove'),platform:network,account:identity}).strict(),
 z.object({op:z.literal('template'),title:z.string().trim().min(1).max(80),caption:z.string().max(2200),tags:z.string().max(2000)}).strict(),
 z.object({op:z.literal('forget'),id:uuid}).strict(),
 z.object({op:z.literal('digest'),frequency:z.enum(['daily','weekly','monthly','off'])}).strict(),
 z.object({op:z.literal('move'),jobs:z.array(job.extend({runAt:z.string().datetime(),previous:z.string().datetime()}).strict()).min(1).max(50)}).strict(),
 z.object({op:z.literal('terms'),id:uuid}).strict(),
 z.object({op:z.literal('outside'),id:uuid,action:z.enum(['pause','resume']),confirm:z.literal(true)}).strict(),
 z.object({op:z.literal('playlists'),account:identity}).strict(),
 job.extend({op:z.literal('comments')}).strict(),
 job.extend({op:z.literal('reply'),parent:identity,text:z.string().trim().min(1).max(1000)}).strict()
]);
export async function credentials(pool,platform,id){
 const [r]=await pool.execute('SELECT encrypted_credentials FROM hostinger_social_accounts WHERE platform=? AND account_id=? UNION ALL SELECT encrypted_credentials FROM ihe_channels WHERE platform=? AND account_id=?',[platform,id,platform,id]);
 if(!r[0])throw new Error('social-account-missing');
 return decryptCredentials(r[0].encrypted_credentials);
}
async function thread(pool,a,d,f){
 const t=await socialTask(pool,a,d.id);
 if(!socialPermissions(a,t).publisher)deny();
 const [jobs]=await pool.execute("SELECT j.external_id,s.settings FROM hostinger_social_publish_jobs j JOIN ihe_post_settings s ON s.job_id=j.id WHERE j.task_id=? AND j.platform=? AND j.status='published'",[d.id,d.platform]);
 const post=jobs[0]?.external_id;
 if(!post)deny();
 const auth=await credentials(pool,d.platform,JSON.parse(jobs[0].settings).account);
 const yt=d.platform==='youtube',ig=d.platform==='instagram';
 const token=yt?await googleAccessToken(f,auth):auth.accessToken;
 const headers={authorization:'Bearer '+token};
 const base='https://www.googleapis.com/youtube/v3/';
 const body=await platformCall(f,yt?base+'commentThreads?'+new URLSearchParams({part:'snippet',textFormat:'plainText',videoId:post,maxResults:'50'}):GRAPH+'/'+encodeURIComponent(post)+'/comments?fields='+(ig?'id,text,username':'id,message')+'&limit=50',{headers},yt?googleCategory:metaCategory);
 const items=yt?(body.items??[]).map(r=>r.snippet?.topLevelComment).filter(Boolean).map(c=>({id:c.id,text:c.snippet?.textDisplay??'',author:c.snippet?.authorDisplayName??''})):(body.data??[]).map(c=>({id:c.id,text:c.text??c.message??'',author:c.username??''}));
 if(d.op==='comments')return {items};
 if(!items.some(c=>c.id===d.parent))deny();
 const target=yt?base+'comments?part=snippet':GRAPH+'/'+encodeURIComponent(d.parent)+(ig?'/replies':'/comments');
 const result=await platformCall(f,target,{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(yt?{snippet:{parentId:d.parent,textOriginal:d.text}}:{message:d.text})},yt?googleCategory:metaCategory,true);
 if(!result.id)throw new Error('social-publish-check-first');
 await socialEvent(pool,a,t.id,'comment_reply',d.platform+' · '+result.id);
 return {ok:true};
}
export async function growth({pool,token,data,fetch:f}){
 const a=await socialScope(pool,token);
 const d=operations.parse(data);
 if(d.op==='notes'||d.op==='ideas'){
  const info=await withTransaction(pool,async c=>{
   const t=await socialTask(c,a,d.id,true);
   const perms=socialPermissions(a,t);
   if(!perms.publisher&&!perms.employee)deny();
   if(d.op==='ideas'&&(!perms.publisher||!['approved','scheduled','published'].includes(t.status)))deny();
   if(d.points!==undefined){
    if(!perms.employee||t.status!=='in_progress')deny();
    await c.execute('INSERT INTO ihe_public_points(task_id,points) VALUES (?,?) ON DUPLICATE KEY UPDATE points=VALUES(points)',[d.id,d.points]);
    await socialEvent(c,a,d.id,'public_notes','Updated public caption points');
   }
   const [rows]=await c.execute('SELECT points FROM ihe_public_points WHERE task_id=?',[d.id]);
   return {title:t.title,points:rows[0]?.points??''};
  });
  return d.op==='notes'?{points:info.points}:suggest(info.title,info.points,f);
 }
 if(!a.manager)deny();
 if(d.op==='overview')return overview(pool,a);
 if(d.op==='channels'||d.op==='remove'){
  if(!a.superAdmin)deny();
  if(d.op==='remove')return withTransaction(pool,async c=>{
   await c.execute('DELETE FROM ihe_channels WHERE platform=? AND account_id=?',[d.platform,d.account]);
   await c.execute("INSERT INTO audit_logs(id,actor_id,entity_type,entity_id,action,field_name,old_value) VALUES(UUID(),?,'social_account',?,'delete','publishing_destination',?)",[a.id,d.platform,d.account]);
   return {ok:true};
  });
  const [items]=await pool.execute('SELECT platform,account_id id,account_name name,expires_at expires FROM ihe_channels');
  return {items};
 }
 if(d.op==='digest'){
  await pool.execute('INSERT INTO ihe_digest(owner_id,frequency) VALUES (?,?) ON DUPLICATE KEY UPDATE frequency=VALUES(frequency)',[a.id,d.frequency]);
  return {ok:true};
 }
 if(d.op==='templates'){
  const [items]=await pool.execute('SELECT id,title,caption,tags FROM ihe_templates WHERE owner_id=? ORDER BY title LIMIT 100',[a.id]);
  return {items};
 }
 if(d.op==='template'||d.op==='forget'){
  if(d.op==='template')await pool.execute('INSERT INTO ihe_templates(id,owner_id,title,caption,tags) VALUES(?,?,?,?,?)',[randomUUID(),a.id,d.title,d.caption,d.tags]);
  else await pool.execute('DELETE FROM ihe_templates WHERE id=? AND owner_id=?',[d.id,a.id]);
  return {ok:true};
 }
 if(d.op==='move')return withTransaction(pool,async c=>{
  const actor=await socialScope(c,token);
  for(const r of d.jobs){
   const t=await socialTask(c,actor,r.id,true);
   if(!socialPermissions(actor,t).publisher||!['scheduled','approved','published'].includes(t.status))deny();
   if(Date.parse(r.runAt)<=Date.now())throw new Error('social-dates-invalid');
   const at=socialSqlDate(r.runAt);
   const [changed]=await c.execute("UPDATE hostinger_social_publish_jobs SET run_at=? WHERE task_id=? AND platform=? AND status='pending' AND run_at=?",[at,r.id,r.platform,socialSqlDate(r.previous)]);
   if(changed.affectedRows!==1)throw new Error('social-publish-in-progress');
   await c.execute("UPDATE hostinger_social_publications SET scheduled_at=? WHERE task_id=? AND platform=? AND status='scheduled'",[at,r.id,r.platform]);
   await socialEvent(c,actor,t.id,'rescheduled',r.platform+' · '+r.runAt);
  }
  return {ok:true};
 });
 try{
  if(d.op==='outside'){
   if(!a.head)deny();
   const [rows]=await pool.execute('SELECT * FROM hostinger_ads_external_campaigns WHERE id=?',[d.id]);
   const row=rows[0],active=d.action==='resume';
   if(!row||row.status!==(active?'paused':'active')||row.kind==='VIDEO')deny();
   const acc=await adsAccount(pool,row.provider,f,row.account_id);
   if(!acc)throw new Error('ads-account-missing');
   await pool.execute("INSERT INTO audit_logs(id,actor_id,entity_type,entity_id,action,field_name,new_value) VALUES(UUID(),?,'ad_campaign',?,'update','external_request',?)",[a.id,row.id,d.action]);
   if(row.provider==='meta')await metaSetStatus(f,acc.token,row.external_id,active);
   else await googleSetStatus(f,acc.auth,row.account_id,'customers/'+row.account_id+'/campaigns/'+row.external_id,active);
   await pool.execute('UPDATE hostinger_ads_external_campaigns SET status=? WHERE id=?',[active?'active':'paused',row.id]);
   return {ok:true};
  }
  if(d.op==='terms'){
   await socialTask(pool,a,d.id);
   const [rows]=await pool.execute("SELECT external FROM hostinger_ads_campaigns WHERE task_id=? AND provider='google' AND status IN ('active','paused')",[d.id]);
   if(!rows[0])deny();
   const ext=JSON.parse(rows[0].external),acc=await adsAccount(pool,'google',f,ext.accountId);
   if(!acc)throw new Error('ads-account-missing');
   return {items:await searchTerms(f,acc,ext.campaign)};
  }
  if(d.op==='playlists'){
   const access=await googleAccessToken(f,await credentials(pool,'youtube',d.account));
   const body=await platformCall(f,'https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true&maxResults=50',{headers:{authorization:'Bearer '+access}},googleCategory);
   return {items:(body.items??[]).map(r=>({id:r.id,name:r.snippet.title}))};
  }
  return await thread(pool,a,d,f);
 }catch(err){
  if(!err.category)throw err;
  return {problem:err.posted==='unknown'?'Check the platform before retrying.':err.detail||err.category};
 }
}

async function overview(pool,a){
 const s=socialVisible(a);
 const read=async sql=>(await pool.execute(sql,s.values))[0];
 const jobs=await read(`SELECT t.title,t.id,j.platform,j.status,j.run_at,j.failure,j.external_id FROM hostinger_social_tasks t JOIN hostinger_social_publish_jobs j ON j.task_id=t.id WHERE ${s.where} AND j.status IN ('pending','failed','needs_check','sending','published') ORDER BY (j.status='published'),j.run_at DESC LIMIT 300`);
 const people=await read(`SELECT p.full_name employee,COUNT(*) tasks,SUM(t.approved_at IS NOT NULL) approved,SUM(t.revisions) revisions,ROUND(AVG(t.quality),1) quality,SUM(t.approved_at IS NULL) openWork,
 SUM(t.approved_at IS NULL AND t.deadline<UTC_TIMESTAMP()) overdue,SUM((SELECT SUM(m.views) FROM hostinger_social_publish_jobs j JOIN hostinger_social_platform_posts m ON m.platform=j.platform AND m.external_id=j.external_id WHERE j.task_id=t.id AND j.status='published')) views,
 SUM((SELECT COUNT(*) FROM hostinger_ads_leads l JOIN hostinger_ads_campaigns k ON k.id=l.campaign_id WHERE k.task_id=t.id)) leads
 FROM hostinger_social_tasks t JOIN profiles p ON p.id=t.assignee_id WHERE ${s.where} GROUP BY t.assignee_id,p.full_name ORDER BY approved DESC,quality DESC LIMIT 300`);
 const cities=await read(`SELECT k.name campaign,COALESCE(NULLIF(TRIM(l.city),''),'Unknown') city,l.status stage,COUNT(*) enquiries,
 SUM(EXISTS(SELECT 1 FROM payment_requests q WHERE q.lead_id=l.id AND q.status='confirmed')) paying,
 SUM(CASE WHEN COALESCE(l.phone,'')='' AND COALESCE(l.email,'')='' THEN 1 ELSE 0 END) missingContact,
 COUNT(NULLIF(l.phone,''))-COUNT(DISTINCT NULLIF(l.phone,'')) repeats
 FROM hostinger_social_tasks t JOIN hostinger_ads_campaigns k ON k.task_id=t.id JOIN hostinger_ads_leads al ON al.campaign_id=k.id JOIN leads l ON l.id=al.lead_id WHERE ${s.where} GROUP BY k.id,k.name,city,l.status ORDER BY enquiries DESC LIMIT 500`);
 const campaigns=await read(`SELECT k.name,k.currency,k.status,COALESCE((SELECT SUM(spend) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id),0) spend,
 (SELECT COUNT(*) FROM hostinger_ads_leads al WHERE al.campaign_id=k.id) leads,
 (SELECT COALESCE(SUM(q.amount),0) FROM payment_requests q WHERE q.status='confirmed' AND q.lead_id IN (SELECT al.lead_id FROM hostinger_ads_leads al WHERE al.campaign_id=k.id)) revenue,
 k.details FROM hostinger_social_tasks t JOIN hostinger_ads_campaigns k ON k.task_id=t.id WHERE ${s.where} AND k.launched_at IS NOT NULL LIMIT 300`);
 const slots=await read(`SELECT j.platform,HOUR(TIMESTAMPADD(MINUTE,330,j.finished_at)) slot,COUNT(*) samples, ROUND(AVG(p.views)) avgViews FROM hostinger_social_tasks t JOIN hostinger_social_publish_jobs j ON j.task_id=t.id JOIN hostinger_social_platform_posts p ON p.platform=j.platform AND j.external_id=p.external_id WHERE ${s.where} AND j.status='published' AND p.views IS NOT NULL GROUP BY j.platform,slot HAVING COUNT(*)>=3 ORDER BY avgViews DESC LIMIT 12`);
 const [digest]=await pool.execute('SELECT frequency FROM ihe_digest WHERE owner_id=?',[a.id]);
 const [health]=a.superAdmin?await pool.execute("SELECT kind,stamp,detail FROM ihe_growth_log ORDER BY stamp DESC LIMIT 30"):[[]];
 return {people,cities,slots,health,frequency:digest[0]?.frequency??'off',jobs:jobs.map(j=>({id:j.id,title:j.title,platform:j.platform,status:j.status,runAt:socialIso(j.run_at),failure:j.failure,canRead:!!j.external_id})),campaigns:campaigns.map(({details,...row})=>{
  const x=JSON.parse(details).advanced??{};
  const cpl=Number(row.leads)?Number(row.spend)/Number(row.leads):null;
  return {...row,costs:x.costs??null,contribution:row.currency==='INR'&&x.costs!==undefined?Math.round((Number(row.revenue)-Number(row.spend)-x.costs)*100)/100:null,suggestion:row.status==='active'&&x.maxCpl&&cpl!==null&&cpl<x.maxCpl*0.8&&Number(row.leads)>=10?'Review budget increase':'—'};
 })};
}
