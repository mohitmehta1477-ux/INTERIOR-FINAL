import {remindInbox} from './studio-inbox.mjs';
import {cleanBin} from './studio-bin.mjs';
import {socialNotify,socialVisible,socialSqlDate} from './social.mjs';
import {socialAccess} from './social-access.mjs';
import {queueLeadEmail} from './lead-email.mjs';
import {indiaDay} from './social-insights.mjs';
import {metaSetStatus,googleSetStatus} from './ads-platforms.mjs';
import {decryptCredentials,encryptCredentials} from './social-credentials.mjs';
import {metaLongLivedToken,metaPageToken} from './social-platforms.mjs';
import {withTransaction} from './transaction.mjs';
export function evaluateLimits(x,daily,month,leads){
 const hit=[],warn=[];
 for(const [label,amount,limit] of [['Daily spend',daily,x.dayLimit],['Monthly spend',month,x.monthLimit],['Monthly CPL',leads?month/leads:0,x.maxCpl]]){
  if(!limit)continue;
  if(amount>=limit)hit.push(label);
  else if(amount>=0.8*limit)warn.push(label);
 }
 return {hit,warn,pause:!!x.pause&&hit.length>0};
}
export async function supervise(pool,row,account,ext,f,now,x){
 if(!x||row.status!=='active'||!row.launched_by||!(x.dayLimit||x.monthLimit||x.maxCpl))return;
 const day=indiaDay(now),first=day.slice(0,7)+'-01';
 const [[r]]=await pool.execute('SELECT SUM(IF(day=?,spend,0)) daily,SUM(spend) monthly,(SELECT COUNT(*) FROM hostinger_ads_leads WHERE campaign_id=? AND created_at>=TIMESTAMPADD(MINUTE,-330,?)) leads FROM hostinger_ads_metrics WHERE campaign_id=? AND day BETWEEN ? AND ?',[day,row.id,first,row.id,first,day]);
 const state=evaluateLimits(x,Number(r.daily),Number(r.monthly),Number(r.leads));
 if(!state.hit.length&&!state.warn.length)return;
 const detail=[...state.hit.map(k=>k+' reached'),...state.warn.map(k=>k+' approaching')].join(', ');
 const ref=row.id+':'+day;
 const kind=state.hit.length?'limit':'warning';
 const [change]=await pool.execute('INSERT IGNORE INTO ihe_growth_log(kind,ref,detail) VALUES (?,?,?)',[kind,ref,detail]);
 if(change.affectedRows)await socialNotify(pool,row.launched_by,'Ad threshold · '+row.name,detail);
 if(!state.pause)return;
 const [claim]=await pool.execute("INSERT IGNORE INTO ihe_growth_log(kind,ref,detail) VALUES ('auto-pause',?,'Check provider status')",[ref]);
 if(!claim.affectedRows)return;
 try{
  if(row.provider==='meta')await metaSetStatus(f,account.token,ext.campaignId,false);
  else await googleSetStatus(f,account.auth,account.accountId,ext.campaign,false);
  await withTransaction(pool,async c=>{
   await c.execute("UPDATE hostinger_ads_campaigns SET status='paused' WHERE id=? AND status='active'",[row.id]);
   await c.execute("UPDATE ihe_growth_log SET detail=? WHERE kind='auto-pause' AND ref=?",['Paused · '+detail,ref]);
   await c.execute("INSERT INTO hostinger_social_events(id,task_id,actor_id,action,note) VALUES(UUID(),?,?,'auto_paused',?)",[row.task_id,row.launched_by,detail]);
   await socialNotify(c,row.launched_by,'Campaign paused automatically',row.name);
  });
 }catch{
  await socialNotify(pool,row.launched_by,'Auto-pause unconfirmed · check now',row.name);
 }
}
export async function heartbeat(pool,kind,detail){
 await pool.execute("INSERT INTO ihe_growth_log(kind,ref,detail) VALUES (?,'latest',?) ON DUPLICATE KEY UPDATE stamp=UTC_TIMESTAMP(),detail=VALUES(detail)",[kind,detail]);
}
export async function growthJobs(pool,f,now=new Date()){
 const day=indiaDay(now),hour=new Date(now.getTime()+19800000).getUTCHours();
 const [extra]=await pool.execute("SELECT * FROM ihe_channels WHERE expires_at<TIMESTAMPADD(DAY,15,UTC_TIMESTAMP()) AND (checked_at IS NULL OR checked_at<TIMESTAMPADD(DAY,-1,UTC_TIMESTAMP())) LIMIT 5");
 for(const row of extra){
  const [lock]=await pool.execute('UPDATE ihe_channels SET checked_at=UTC_TIMESTAMP() WHERE platform=? AND account_id=? AND (checked_at IS NULL OR checked_at<TIMESTAMPADD(DAY,-1,UTC_TIMESTAMP()))',[row.platform,row.account_id]);
  if(!lock.affectedRows)continue;
  try{
   const c=decryptCredentials(row.encrypted_credentials);
   const {userToken,expiresAt}=await metaLongLivedToken(f,{clientId:c.clientId,clientSecret:c.clientSecret,token:c.userToken},now);
   const accessToken=await metaPageToken(f,c.pageId,userToken);
   await pool.execute('UPDATE ihe_channels SET encrypted_credentials=?,expires_at=? WHERE platform=? AND account_id=? AND encrypted_credentials=?',[encryptCredentials({...c,accessToken,userToken}),socialSqlDate(expiresAt),row.platform,row.account_id,row.encrypted_credentials]);
  }catch{await heartbeat(pool,'channel-renewal','Reconnect '+row.account_name);}
 }
 await heartbeat(pool,'social-worker','Worker pass · not proof of external cron');
 await cleanBin(pool);
 await remindInbox(pool);
 if(hour<8)return;
 const [claim]=await pool.execute("INSERT IGNORE INTO ihe_growth_log(kind,ref,detail) VALUES ('digest',?,'Started')",[day]);
 if(!claim.affectedRows)return;
 const [users]=await pool.execute("SELECT p.id,p.email,d.frequency FROM ihe_digest d JOIN profiles p ON p.id=d.owner_id WHERE p.is_active=1 AND d.frequency<>'off'");
 for(const u of users){
  if(u.frequency==='monthly'&&!day.endsWith('-01'))continue;
  if(u.frequency==='weekly'&&new Date(day).getUTCDay()!==1)continue;
  const [roles]=await pool.execute('SELECT role FROM user_roles WHERE user_id=?',[u.id]);
  const actor=await socialAccess(pool,{id:u.id,roles:roles.map(r=>r.role)});
  if(!actor.manager)continue;
  const s=socialVisible(actor),days=u.frequency==='monthly'?new Date(Date.parse(day)-86400000).getUTCDate():u.frequency==='weekly'?7:1;
  const end=Date.parse(day+'T00:00:00+05:30'),range=[socialSqlDate(end-days*86400000),socialSqlDate(end)];
  const [[stats]]=await pool.execute(`SELECT COUNT(*) approved,COALESCE(SUM(delivered),0) units FROM hostinger_social_tasks t WHERE t.approved_at>=? AND t.approved_at<? AND ${s.where}`,[...range,...s.values]);
  const [[posts]]=await pool.execute(`SELECT COUNT(*) published FROM hostinger_social_publications j JOIN hostinger_social_tasks t ON t.id=j.task_id WHERE j.published_at>=? AND j.published_at<? AND j.status='published' AND ${s.where}`,[...range,...s.values]);
  const [ads]=await pool.execute(`SELECT k.currency,SUM(m.spend) spend,SUM(m.clicks) clicks FROM hostinger_ads_metrics m JOIN hostinger_ads_campaigns k ON k.id=m.campaign_id JOIN hostinger_social_tasks t ON t.id=k.task_id WHERE m.day>=? AND m.day<? AND ${s.where} GROUP BY k.currency`,[indiaDay(new Date(end-days*86400000)),day,...s.values]);
  await queueLeadEmail(pool,'growth:'+u.id+':'+day,u.email,'Social & Marketing · '+u.frequency,'Previous '+days+' complete day(s) in India. Approved tasks '+stats.approved+', units '+stats.units+', published posts '+posts.published+'.\n'+ads.map(k=>k.currency+' '+k.spend+' spent, '+k.clicks+' clicks').join('\n'));
 }
 await pool.execute("UPDATE ihe_growth_log SET detail='Completed' WHERE kind='digest' AND ref=?",[day]);
}
