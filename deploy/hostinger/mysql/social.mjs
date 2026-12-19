import { randomUUID } from 'node:crypto';
import { credentialsKeyReady, encryptCredentials } from './social-credentials.mjs';
import { z } from 'zod';
import { resolveSession } from './auth.mjs';
import { withTransaction } from './transaction.mjs';
import { blockerCleared, canTransition, performance, publishingOn, shootCleared, WORK_TYPES } from './social-rules.mjs';
import { socialAccess } from './social-access.mjs';
import { adCampaignOf, isAdTask } from './ads-task.mjs';
import { campaignProblems } from './ads-rules.mjs';
const uuid=z.string().uuid(), platform=z.enum(['instagram','youtube','facebook']);
const date=z.string().datetime({offset:true}),link=z.string().url().max(2000);
const sqlDate=v=>new Date(v).toISOString().slice(0,23).replace('T',' ');
const iso=v=>v ? (v instanceof Date?v.toISOString():new Date(`${String(v).replace(' ','T')}Z`).toISOString()) : null;
async function scope(c,token) {
 const a=await resolveSession(c,token); if(!a) throw new Error('not-signed-in');
 const access=await socialAccess(c,a);
 if(!access.superAdmin && !access.member) throw new Error('permission-denied');
 return {...a,...access};
}
const marks=ids=>ids.length?ids.map(()=>'?').join(','):'NULL';
/** Whether this person tracks that employee: Super Admin and Head everyone, a Manager only their HRMS reporting line. */
const tracks=(a,userId)=>a.superAdmin||a.head||a.reports.has(userId);
/** Which tasks this person may open, as a WHERE clause on `t` (and on `x`, the task extras, when shoots count) with its values:
 * Super Admin everything, Head the department, a Manager their reporting line plus their own work, an employee their own work. */
function visible(a,shoots=false) {
 if(a.superAdmin) return {where:'1=1',values:[]};
 if(a.head) return {where:'t.department_id=?',values:[a.departmentId]};
 const ids=[...a.reports];
 return {where:`t.department_id=? AND (t.assignee_id IN (${marks(ids)}) OR t.assignee_id=?${shoots?' OR x.videographer_id=?':''})`,values:[a.departmentId,...ids,a.id,...(shoots?[a.id]:[])]};
}
/** The Head reviews and tracks every task of the department; a Manager only the tasks of people in their reporting line, never their own. */
// manager: reviews the work (never their own). publisher: may publish it once approved; a Manager publishes
// their own approved work too, because the Head approved it and publishing is not a review.
const permissions=(a,t)=>{const manager=a.superAdmin||a.head||(a.manager&&a.reports.has(t.assignee_id));return {employee:t.assignee_id===a.id,manager,publisher:manager||(a.manager&&t.assignee_id===a.id),head:a.head};};
async function task(c,a,id,lock=false) {
 const [rows]=await c.execute(`SELECT * FROM hostinger_social_tasks WHERE id=?${lock?' FOR UPDATE':''}`,[id]);
 const t=rows[0]; if(!t) throw new Error('permission-denied');
 const [extras]=await c.execute('SELECT needs_shoot,videographer_id,shoot_status,blocked_by FROM hostinger_social_task_extras WHERE task_id=?',[id]);const x=extras[0]??{};
 // The Videographer of a shoot opens the task too; only the assignee works on it and submits it.
 if(!a.superAdmin && (t.department_id!==a.departmentId || !(tracks(a,t.assignee_id) || t.assignee_id===a.id || x.videographer_id===a.id))) throw new Error('permission-denied');
 return {...t,needs_shoot:Boolean(x.needs_shoot),videographer_id:x.videographer_id??null,shoot_status:x.shoot_status??null,blocked_by:x.blocked_by??null};
}
async function event(c,a,id,action,note) {
 await c.execute('INSERT INTO hostinger_social_events (id,task_id,actor_id,action,note) VALUES (?,?,?,?,?)',[randomUUID(),id,a.id,action,note]);
}
async function notify(c,id,title,body) { await c.execute('INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,?,?,?,0)',[randomUUID(),id,title,body,'/social-media']); }
export async function socialBoard(pool,token) {
 const a=await scope(pool,token);
 const scopeOf=visible(a,true);
 const [team]=await pool.execute(`SELECT p.id,p.full_name name,p.department_id departmentId,COALESCE(d.title,p.designation,'') designation,dp.name department FROM profiles p JOIN departments dp ON dp.id=p.department_id LEFT JOIN designations d ON d.id=p.designation_id WHERE p.is_active=1 AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=p.id AND r.role IN ('team_head','team_member')) AND p.department_id=? ORDER BY p.full_name LIMIT 200`,[a.departmentId]);
 // A Manager's list holds only the people who report to them (and themself), so nobody else can be picked or tracked.
 const people=a.manager?team.filter(p=>p.id===a.id||tracks(a,p.id)):team;
 const [rows]=await pool.execute(`SELECT t.*,p.full_name assignee,x.group_id,x.needs_shoot,x.videographer_id,x.shoot_status,x.shoot_location,x.footage_url,x.blocked_by,v.full_name videographer,b.title blocked_title,b.status blocked_status,
 (SELECT COUNT(*) FROM hostinger_social_subtasks s WHERE s.task_id=t.id) subtasks_total,
 (SELECT COUNT(*) FROM hostinger_social_subtasks s WHERE s.task_id=t.id AND s.done_at IS NOT NULL) subtasks_done,
 (SELECT COALESCE(SUM(TIMESTAMPDIFF(SECOND,e.started_at,COALESCE(e.ended_at,UTC_TIMESTAMP(6)))),0) FROM hostinger_social_time_entries e WHERE e.task_id=t.id) tracked_seconds,
 (SELECT COUNT(*) FROM hostinger_social_time_entries e WHERE e.task_id=t.id AND e.ended_at IS NULL) running,
 (SELECT COUNT(*) FROM hostinger_social_deadline_requests r WHERE r.task_id=t.id AND r.status='pending') deadline_requests,
 (SELECT MAX(pb.published_at) FROM hostinger_social_publications pb WHERE pb.task_id=t.id AND pb.status='published') published_at
 FROM hostinger_social_tasks t LEFT JOIN profiles p ON p.id=t.assignee_id LEFT JOIN hostinger_social_task_extras x ON x.task_id=t.id LEFT JOIN profiles v ON v.id=x.videographer_id LEFT JOIN hostinger_social_tasks b ON b.id=x.blocked_by
 WHERE ${scopeOf.where} ORDER BY t.created_at DESC LIMIT 200`,scopeOf.values);
 const tasks=rows.map(t=>({...t,start_at:iso(t.start_at),deadline:iso(t.deadline),created_at:iso(t.created_at),started_at:iso(t.started_at),submitted_at:iso(t.submitted_at),approved_at:iso(t.approved_at),completed_at:iso(t.completed_at),published_at:iso(t.published_at),
 group_id:t.group_id??null,needs_shoot:Boolean(t.needs_shoot),videographer_id:t.videographer_id??null,videographer:t.videographer??null,shoot_status:t.shoot_status??null,shoot_location:t.shoot_location??null,footage_url:t.footage_url??null,
 blocked_by:t.blocked_by??null,blocked_title:t.blocked_title??null,blocked_status:t.blocked_status??null,subtasks_total:Number(t.subtasks_total),subtasks_done:Number(t.subtasks_done),tracked_seconds:Number(t.tracked_seconds),running:Number(t.running)>0,deadline_requests:Number(t.deadline_requests)}));
 // A shoot someone films for a colleague is not their own assigned work, so it stays out of their score.
 const scored=a.manager?tasks:tasks.filter(t=>t.assignee_id===a.id);
 return {userId:a.id,canManage:a.manager,isHead:a.head,isSuperAdmin:a.superAdmin,people,tasks,performance:performance(scored),employeePerformance:people.filter(p=>tasks.some(t=>t.assignee_id===p.id)).map(p=>({id:p.id,name:p.name,...performance(tasks.filter(t=>t.assignee_id===p.id))}))};
}
export async function socialDetail(pool,token,input) {
 const {id}=z.object({id:uuid}).strict().parse(input),a=await scope(pool,token),t=await task(pool,a,id);
 const [events]=await pool.execute('SELECT e.id,e.action,e.note,e.created_at,p.full_name actor FROM hostinger_social_events e LEFT JOIN profiles p ON p.id=e.actor_id WHERE task_id=? ORDER BY created_at LIMIT 300',[t.id]);
 const [files]=await pool.execute("SELECT f.id,f.name,f.mime,COALESCE(m.kind,'work') kind,COALESCE(s.size,LENGTH(f.bytes)) size,m.uploaded_by uploadedBy,(s.file_id IS NOT NULL) stored FROM hostinger_social_files f LEFT JOIN hostinger_social_file_meta m ON m.file_id=f.id LEFT JOIN hostinger_social_file_store s ON s.file_id=f.id WHERE f.task_id=? ORDER BY f.created_at LIMIT 100",[t.id]);
 const [publications]=await pool.execute('SELECT platform,status,scheduled_at,published_at,url FROM hostinger_social_publications WHERE task_id=?',[t.id]);
 // Before the text table is imported, entries simply show without a title, caption or keywords.
 let texts=[];try{[texts]=await pool.execute('SELECT platform,title,caption,keywords FROM hostinger_social_publication_text WHERE task_id=?',[t.id]);}catch(error){if(error?.code!=='ER_NO_SUCH_TABLE')throw error;}
 return {events:events.map(e=>({...e,created_at:iso(e.created_at)})),files:files.map(f=>({id:f.id,name:f.name,mime:f.mime,kind:f.kind,size:Number(f.size),uploadedBy:f.uploadedBy??null,stored:Boolean(f.stored)})),publications:publications.map(p=>{const x=texts.find(r=>r.platform===p.platform);return {...p,scheduled_at:iso(p.scheduled_at),published_at:iso(p.published_at),title:x?.title??'',caption:x?.caption??'',keywords:x?.keywords??''};})};
}
/** Active delivery member of the linked department; a Manager only reaches people in their own reporting line. */
async function teamMember(c,a,id) {
 if(!a.departmentId)throw new Error('permission-denied');
 const [ps]=await c.execute(`SELECT p.id,p.full_name,p.department_id FROM profiles p WHERE p.id=? AND p.is_active=1 AND p.department_id=? AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=p.id AND r.role='team_member')`,[id,a.departmentId]);const p=ps[0];
 if(!p||!tracks(a,p.id))throw new Error('permission-denied');return p;
}
/** One task for one employee, with its extras row and its "assigned" entry in the timeline. `quiet` leaves the notification to the caller
 * (a month's plan tells each employee once, not once per task). */
async function addTask(c,a,p,d,x={},quiet=false) {
 const id=randomUUID();
 await c.execute('INSERT INTO hostinger_social_tasks (id,department_id,manager_id,assignee_id,title,category,priority,instructions,start_at,deadline,target) VALUES (?,?,?,?,?,?,?,?,?,?,?)',[id,p.department_id,a.id,p.id,d.title,d.category,d.priority,d.instructions,sqlDate(d.startAt),sqlDate(d.deadline),d.target]);
 await c.execute('INSERT INTO hostinger_social_task_extras (task_id,group_id,needs_shoot,videographer_id,shoot_status,shoot_location,blocked_by) VALUES (?,?,?,?,?,?,?)',[id,x.group_id??null,x.needs_shoot??0,x.videographer_id??null,x.shoot_status??null,x.shoot_location??null,x.blocked_by??null]);
 await event(c,a,id,'assigned',d.instructions);
 // 'other' needs no row: a task without one reads as Other, so older callers and databases keep working.
 if(d.workType&&d.workType!=='other') await c.execute('INSERT INTO hostinger_social_task_types (task_id,work_type) VALUES (?,?)',[id,d.workType]);
 if(!quiet) await notify(c,p.id,'New social work assigned',d.title);
 return id;
}
const briefShape={title:z.string().trim().min(3).max(200),category:z.enum(['marketing','social_media']),priority:z.enum(['low','medium','high','urgent']),instructions:z.string().trim().min(3).max(8000),target:z.number().int().min(1).max(10000),workType:z.enum(WORK_TYPES).default('other')};
/** One brief becomes one task per chosen employee, so each person submits, is reviewed and is scored separately. */
export async function createSocialTask(pool,token,input) {
 const d=z.object({...briefShape,assigneeId:uuid.optional(),assigneeIds:z.array(uuid).min(1).max(20).optional(),startAt:date,deadline:date,needsShoot:z.boolean().default(false),videographerId:uuid.optional(),shootLocation:z.string().trim().max(300).default(''),blockedBy:uuid.optional(),subtasks:z.array(z.object({title:z.string().trim().min(1).max(200),afterPrevious:z.boolean().default(false)}).strict()).max(30).default([])}).strict().parse(input);
 if(new Date(d.deadline)<=new Date(d.startAt)) throw new Error('social-dates-invalid');
 const assignees=[...new Set(d.assigneeIds??(d.assigneeId?[d.assigneeId]:[]))];
 if(!assignees.length) throw new Error('social-assignee-required');
 if(d.needsShoot&&!d.videographerId) throw new Error('social-videographer-required');
 // An ad campaign is Marketing work, so targets, approvals and reports count it with the rest of Marketing.
 if(d.workType==='ad_campaign'&&d.category!=='marketing') throw new Error('ads-marketing-only');
 return withTransaction(pool,async c=>{const a=await scope(c,token);if(!a.manager)throw new Error('permission-denied');
 if(d.needsShoot) await teamMember(c,a,d.videographerId);
 if(d.blockedBy) await task(c,a,d.blockedBy);
 const group=assignees.length>1?randomUUID():null,ids=[];
 for(const assigneeId of assignees){
 if(assigneeId===a.id)throw new Error('permission-denied');
 const p=await teamMember(c,a,assigneeId);
 if(d.needsShoot){const [vs]=await c.execute('SELECT department_id FROM profiles WHERE id=?',[d.videographerId]);if(vs[0]?.department_id!==p.department_id)throw new Error('permission-denied');}
 const id=await addTask(c,a,p,d,{group_id:group,needs_shoot:d.needsShoot?1:0,videographer_id:d.needsShoot?d.videographerId:null,shoot_status:d.needsShoot?'pending':null,shoot_location:d.needsShoot&&d.shootLocation?d.shootLocation:null,blocked_by:d.blockedBy??null});ids.push(id);
 for(const [position,step] of d.subtasks.entries()) await c.execute('INSERT INTO hostinger_social_subtasks (id,task_id,title,position,after_previous) VALUES (?,?,?,?,?)',[randomUUID(),id,step.title,position,step.afterPrevious&&position>0?1:0]);
 if(d.needsShoot&&d.videographerId!==assigneeId) await notify(c,d.videographerId,'Video shoot assigned',d.title);
 }
 return {id:ids[0],ids};});
}
const attachment=z.object({name:z.string().trim().min(1).max(200),mime:z.enum(['image/png','image/jpeg','image/webp','application/pdf','video/mp4']),data:z.string().max(14000000)}).strict();
function fileBytes(f){const b=Buffer.from(f.data,'base64'); const ok=f.mime==='application/pdf'?b.subarray(0,5).toString()==='%PDF-':f.mime==='video/mp4'?b.subarray(4,8).toString()==='ftyp':f.mime==='image/png'?b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):f.mime==='image/jpeg'?b[0]===255&&b[1]===216&&b[2]===255:b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP';if(!ok||!b.length||b.length>10*1024*1024)throw new Error('social-file-invalid');return b;}
export async function changeSocialTask(pool,token,input){
 const d=z.object({id:uuid,action:z.enum(['start','submit','review','revise','forward','approve','publish','complete']),note:z.string().trim().max(8000).default(''),quality:z.number().int().min(1).max(5).optional(),delivered:z.number().int().min(1).max(10000).optional(),fileId:uuid.optional(),platform:platform.optional(),platforms:z.array(platform).min(1).max(3).optional(),urls:z.object({instagram:link.optional(),youtube:link.optional(),facebook:link.optional()}).strict().optional(),postTitle:z.string().trim().max(200).optional(),caption:z.string().trim().max(5000).optional(),keywords:z.string().trim().max(500).optional(),url:link.optional(),file:attachment.optional()}).strict().parse(input);
 return withTransaction(pool,async c=>{const a=await scope(c,token),t=await task(c,a,d.id,true);const perms=permissions(a,t);
 if(!canTransition(t,d.action,perms))throw new Error('social-transition-refused');
 if(d.action==='revise'&&!d.note)throw new Error('social-note-required');
 // An ad task hands in its prepared campaign instead of a work file; it must be complete before the Manager sees it.
 const adTask=d.action==='submit'&&await isAdTask(c,t.id);
 if(adTask){const k=await adCampaignOf(c,t.id);let draft=null;try{draft=k?JSON.parse(k.details):null;}catch{draft=null;}if(!k||campaignProblems(draft,new Date(Date.now()+330*60000).toISOString().slice(0,10)).length)throw new Error('ads-incomplete');d.delivered??=1;}
 if(d.action==='submit'&&!adTask&&((!d.file&&!d.fileId)||!d.delivered))throw new Error('social-submission-required');
 if(d.action==='approve'&&!d.quality)throw new Error('social-quality-required');
 // Recording a post that went out outside the CRM: one step can cover several platforms, each with its own link.
 // Scheduling is never a reminder here; a scheduled post is a queued post in social-publishing.mjs.
 const targets=d.action==='publish'?[...new Set(d.platforms??(d.platform?[d.platform]:[]))]:[];
 const linkOf=p=>d.urls?.[p]??(targets.length===1?d.url:undefined);
 if(d.action==='publish'&&!targets.length)throw new Error('social-publication-required');
 // A platform whose queued post is waiting or being sent cannot also be recorded by hand, or it would go out twice.
 if(targets.length){let queued=[];try{[queued]=await c.execute(`SELECT status FROM hostinger_social_publish_jobs WHERE task_id=? AND platform IN (${targets.map(()=>'?').join(',')}) AND status IN ('pending','sending','needs_check')`,[t.id,...targets]);}catch(error){if(error?.code!=='ER_NO_SUCH_TABLE')throw error;}
 if(queued.length)throw new Error(queued.some(j=>j.status==='needs_check')?'social-publish-check-first':'social-publish-in-progress');}
 if(d.action==='publish'&&targets.some(p=>{const u=linkOf(p);return !u||new URL(u).protocol!=='https:';}))throw new Error('social-publication-required');
 const next={start:'in_progress',submit:'submitted',review:'under_review',revise:'revision_required',forward:'head_review',approve:'approved',publish:'published',complete:'completed'}[d.action];
 const updates=['status=?'],values=[next];
 if(d.action==='start'){
 if(!shootCleared(t))throw new Error('social-shoot-pending');
 if(t.blocked_by){const [bs]=await c.execute('SELECT status FROM hostinger_social_tasks WHERE id=?',[t.blocked_by]);if(bs[0]&&!blockerCleared(bs[0].status))throw new Error('social-blocked');}
 updates.push('started_at=COALESCE(started_at,UTC_TIMESTAMP(6))');await c.execute('INSERT INTO hostinger_social_time_entries (id,task_id,user_id,started_at) VALUES (?,?,?,UTC_TIMESTAMP(6))',[randomUUID(),t.id,a.id]);}
 if(d.action==='submit'){const [open]=await c.execute('SELECT id FROM hostinger_social_subtasks WHERE task_id=? AND done_at IS NULL LIMIT 1',[t.id]);if(open.length)throw new Error('social-subtasks-pending');await c.execute('UPDATE hostinger_social_time_entries SET ended_at=UTC_TIMESTAMP(6) WHERE task_id=? AND ended_at IS NULL',[t.id]);}
 if(d.action==='submit'){updates.push('submitted_at=UTC_TIMESTAMP(6)','submissions=submissions+1','delivered=?');values.push(d.delivered);if(d.file){const b=fileBytes(d.file);await c.execute('INSERT INTO hostinger_social_files (id,task_id,name,mime,bytes) VALUES (?,?,?,?,?)',[randomUUID(),t.id,d.file.name,d.file.mime,b]);}
 // A large work file arrives first through the piece-by-piece upload; submitting then names that stored file.
 else if(d.fileId||!adTask){const [own]=await c.execute("SELECT f.id FROM hostinger_social_files f JOIN hostinger_social_file_meta m ON m.file_id=f.id WHERE f.id=? AND f.task_id=? AND m.kind='work' AND m.uploaded_by=?",[d.fileId,t.id,a.id]);if(!own.length)throw new Error('social-submission-required');}}
 if(d.action==='revise')updates.push('revisions=revisions+1');
 if(d.action==='approve'){updates.push('approved_at=UTC_TIMESTAMP(6)','quality=?');values.push(d.quality);}
 if(d.action==='complete'){const [pending]=await c.execute("SELECT id FROM hostinger_social_publications WHERE task_id=? AND status<>'published'",[t.id]);if(pending.length)throw new Error('social-transition-refused');updates.push('completed_at=UTC_TIMESTAMP(6)');}
 if(d.action==='forward'){const [heads]=await c.execute('SELECT head_id FROM departments WHERE id=?',[t.department_id]);const h=heads[0]?.head_id;if(!h||h===a.id)throw new Error('social-head-required');await notify(c,h,'Social content awaiting review',t.title);}
 for(const p of targets){await c.execute('INSERT INTO hostinger_social_publications (id,task_id,platform,scheduled_at,published_at,url,status) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE scheduled_at=VALUES(scheduled_at),published_at=VALUES(published_at),url=VALUES(url),status=VALUES(status)',[randomUUID(),t.id,p,null,sqlDate(new Date().toISOString()),linkOf(p)??null,next]);}
 // Title, caption and keywords are kept per platform beside the entry, so the person posting sees what to use.
 if(targets.length&&(d.postTitle!==undefined||d.caption!==undefined||d.keywords!==undefined)){try{for(const p of targets)await c.execute('INSERT INTO hostinger_social_publication_text (task_id,platform,title,caption,keywords) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title),caption=VALUES(caption),keywords=VALUES(keywords)',[t.id,p,d.postTitle??'',d.caption??'',d.keywords??'']);}catch(error){if(error?.code==='ER_NO_SUCH_TABLE'){if(d.postTitle||d.caption||d.keywords)throw new Error('social-post-text-missing',{cause:error});}else throw error;}}
 await c.execute(`UPDATE hostinger_social_tasks SET ${updates.join(',')} WHERE id=?`,[...values,t.id]);await event(c,a,t.id,d.action,d.note|| (d.action==='publish'?'Manually verified published link':''));await notify(c,d.action==='submit'?t.manager_id:t.assignee_id,`Social work: ${next.replaceAll('_',' ')}`,t.title);return {ok:true};});
}
export async function socialFile(pool,token,input){const {id}=z.object({id:uuid}).strict().parse(input),a=await scope(pool,token);const [rows]=await pool.execute('SELECT task_id,name,mime,bytes FROM hostinger_social_files WHERE id=?',[id]);const f=rows[0];if(!f)throw new Error('permission-denied');await task(pool,a,f.task_id);const [stored]=await pool.execute('SELECT 1 FROM hostinger_social_file_store WHERE file_id=?',[id]);if(stored.length)throw new Error('social-file-streamed');return {name:f.name,mime:f.mime,data:Buffer.from(f.bytes).toString('base64')};}
/** What is known about each connected account. Empty until the connection tables are imported, so the manual form keeps working. */
async function connections(pool){try{const [rows]=await pool.execute('SELECT platform,account_name,method,token_expires_at,connected_at,last_sync_at,last_error,needs_reconnect FROM hostinger_social_connections');return rows;}catch(error){if(error?.code==='ER_NO_SUCH_TABLE')return [];throw error;}}
export async function socialAccounts(pool,token){const a=await scope(pool,token);if(!a.superAdmin)throw new Error('permission-denied');const [rows]=await pool.execute('SELECT platform,account_id accountId,updated_at FROM hostinger_social_accounts');const links=await connections(pool);const [setting]=await pool.execute("SELECT value FROM app_settings WHERE `key`='social_publishing'");return {encryptionReady:credentialsKeyReady(),accounts:rows.map(r=>{const k=links.find(l=>l.platform===r.platform);return {...r,updated_at:iso(r.updated_at),configured:true,method:k?.method??'manual',accountName:k?.account_name??null,connectedAt:iso(k?.connected_at),tokenExpiresAt:iso(k?.token_expires_at),lastSyncAt:iso(k?.last_sync_at),lastError:k?.last_error??null,needsReconnect:Boolean(k?.needs_reconnect)};}),publishingEnabled:publishingOn(setting[0]?.value)};}
export async function saveSocialAccount(pool,token,input){const d=z.object({platform,accountId:z.string().trim().min(1).max(200),accessToken:z.string().trim().min(1).max(8000),clientId:z.string().trim().max(1000).default(''),clientSecret:z.string().trim().max(2000).default(''),refreshToken:z.string().trim().max(8000).default('')}).strict().parse(input);const a=await scope(pool,token);if(!a.superAdmin)throw new Error('permission-denied');const payload=encryptCredentials(d);await pool.execute('INSERT INTO hostinger_social_accounts (platform,account_id,encrypted_credentials,updated_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE account_id=VALUES(account_id),encrypted_credentials=VALUES(encrypted_credentials),updated_by=VALUES(updated_by),updated_at=UTC_TIMESTAMP(6)',[d.platform,d.accountId,payload,a.id]);
// Settings typed in by hand replace a sign-in connection: its status line must not keep describing the old account.
try{await pool.execute('DELETE FROM hostinger_social_connections WHERE platform = ?',[d.platform]);}catch(error){if(error?.code!=='ER_NO_SUCH_TABLE')throw error;}
return {saved:true};}
/** Shared with social-publishing.mjs so automatic posting uses the same access rules as the desk. */
export { addTask as socialAddTask, visible as socialVisible, tracks as socialTracks, marks as socialMarks, attachment as socialAttachment, fileBytes as socialFileBytes, teamMember as socialTeamMember, briefShape as socialBriefShape, permissions as socialPermissions, scope as socialScope, task as socialTask, event as socialEvent, notify as socialNotify, iso as socialIso, sqlDate as socialSqlDate };
