import {BulkQueue} from "./social/BulkQueue";
import {PublicNotes} from "./social/CopyIdeas";
import {Studio,Audience} from "./social/Studio";
import {Growth} from "./social/Growth";
import { useState } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog,DialogContent,DialogHeader,DialogTitle } from '@/components/ui/dialog';
import { socialApi,type SocialBoard,type SocialTask } from '@/lib/crm/social';
import { Plus,Send } from 'lucide-react';
import { AutoPostPanel } from "@/components/crm/social/AutoPostPanel";
import { PublishingSettings } from "@/components/crm/social/PublishingSettings";
import { AccountConnections } from "@/components/crm/social/AccountConnections";
import { SocialTeamSetup } from "@/components/crm/social/TeamSetup";
import { AssignWorkDialog } from "@/components/crm/social/AssignWorkDialog";
import { TaskWorkPanel } from "@/components/crm/social/TaskWorkPanel";
import { MediaUploader } from "@/components/crm/social/MediaUploader";
import { UploadLimitsSettings } from "@/components/crm/social/UploadLimitsSettings";
import { fileSizeText } from "@/lib/crm/social-upload";
import { TaskBoard } from "@/components/crm/social/TaskBoard";
import { MonthCalendar } from "@/components/crm/social/MonthCalendar";
import { MediaLibrary } from "@/components/crm/social/MediaLibrary";
import { PlanningPanel } from "@/components/crm/social/PlanningPanel";
import type { MonthFilters } from "@/components/crm/social/MonthlyProgress";
import { ReportsPanel } from "@/components/crm/social/ReportsPanel";
import { socialLevel, socialSection } from "@/components/crm/social/sections";
import { SocialDashboard } from "@/components/crm/social/SocialDashboard";
import { TaskGrid } from "@/components/crm/social/TaskGrid";
import { WorkOverview } from "@/components/crm/social/WorkOverview";
import { ViewTabs } from "@/components/crm/social/ViewTabs";
import { DataManagement } from "@/components/crm/social/DataManagement";
import { Details } from "@/components/crm/social/Details";
import { ActivityLog } from "@/components/crm/social/ActivityLog";
import { PerformancePanel } from "@/components/crm/social/PerformancePanel";
import { CategoryReport } from "@/components/crm/social/CategoryReport";
import { TeamStructure } from "@/components/crm/social/TeamStructure";
import { READY_TO_PUBLISH, STATUSES, approvedContent, statusText } from "@/components/crm/social/shared";
import { TaskFiles } from "@/components/crm/social/MediaPreview";
import { useMountTime } from "@/hooks/use-today";
import { AnalyticsDashboard } from "@/components/crm/social/insights/AnalyticsDashboard";
import { EmployeeReport, PublishingReport } from "@/components/crm/social/insights/WorkReports";
import { AdCampaignPanel } from "@/components/crm/social/ads/AdCampaignPanel";
import { AdCampaignsList } from "@/components/crm/social/ads/AdCampaignsList";
import { AdsReport } from "@/components/crm/social/ads/AdsReport";
import { AdAccountConnections } from "@/components/crm/social/ads/AdAccountConnections";
import { adsApi } from "@/lib/crm/social-ads";
const label=(s:string)=>s.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
const when=(s:string|null)=>s?new Date(s).toLocaleString():'—';
const field='grid gap-1 text-sm font-medium';
const select='h-10 rounded-md border border-input bg-background px-3 text-sm w-full';
/** Brings the Publishing part of the open task window into view. */
const toPublishing=()=>document.getElementById('task-publishing')?.scrollIntoView({behavior:'smooth',block:'start'});
export function HostingerSocialDesk({board,tab:requested,sub:requestedView='',status,connect='',connectResult='',plan,onPlan,onFilter,onView}:{board:SocialBoard;tab:string;sub?:string;onView:(tab:string,sub:string)=>void;status:string;connect?:string;connectResult?:string;plan:MonthFilters;onPlan:(next:MonthFilters)=>void;onFilter:(tab:string,status:string)=>void}){
 // The server's own answer decides which section opens, whatever the address asks for.
 const section=socialSection(requested,socialLevel({superAdmin:board.isSuperAdmin,head:board.isHead,manager:board.canManage}),requestedView||(connect?'api':undefined));const tab=section.tab,view=section.view;
 const qc=useQueryClient();const [picked,setSelected]=useState<SocialTask|null>(null);
 // The open task follows the board, so a new deadline or stage shows without reopening it.
 const selected=picked?board.tasks.find(t=>t.id===picked.id)??picked:null;const [creating,setCreating]=useState(false);
 const [note,setNote]=useState(''),[quality,setQuality]=useState('5'),[delivered,setDelivered]=useState('1'),[workFile,setWorkFile]=useState('');
 const [accountPlatform,setAccountPlatform]=useState('instagram');
 const detail=useQuery({queryKey:['social-detail',selected?.id],queryFn:()=>socialApi.detail(selected!.id),enabled:!!selected});
 // An ad task carries a campaign instead of a work file; any other task answers adTask:false.
 const ad=useQuery({queryKey:['ads-campaign',selected?.id],queryFn:()=>adsApi.campaign(selected!.id),enabled:!!selected});
 const adTask=ad.data?.adTask===true;const adReady=adTask&&!!ad.data?.campaign&&(ad.data.problems??[]).length===0;
 const accounts=useQuery({queryKey:['social-accounts'],queryFn:socialApi.accounts,enabled:board.isSuperAdmin&&tab==='settings'&&view==='api'});
 const refresh=async()=>{await qc.invalidateQueries({queryKey:['social-board']});await qc.invalidateQueries({queryKey:['social-detail']});await qc.invalidateQueries({queryKey:['social-extras']});await qc.invalidateQueries({queryKey:['social-library']});await qc.invalidateQueries({queryKey:['social-reports']});await qc.invalidateQueries({queryKey:['social-planning']});await qc.invalidateQueries({queryKey:['social-monthly']});await qc.invalidateQueries({queryKey:['ads-campaigns']});await qc.invalidateQueries({queryKey:['ads-campaign']});await qc.invalidateQueries({queryKey:['ads-report']});await qc.invalidateQueries({queryKey:['social-work-report']});await qc.invalidateQueries({queryKey:['notifications']});};
 // Starting work keeps the task open, so the upload option shows straight away.
 const change=useMutation({mutationFn:(data:{action:string;[key:string]:unknown})=>socialApi.change(data),onSuccess:async(_done,sent)=>{await refresh();if(sent.action==='start'){toast.success(adTask?'Work started. Prepare the campaign below.':'Work started. Upload your files below.');return;}
 // Starting a review keeps the task open too, so Approve and Request revision show straight away.
 if(sent.action==='review'){toast.success('Review started. Approve or request a revision below.');return;}
 // Approving keeps the task open as well and brings the Publishing section into view.
 if(sent.action==='approve'){if(adTask){toast.success('Approved. Launch from the campaign panel.');return;}toast.success('Approved. Choose a platform for suggested text below.');requestAnimationFrame(toPublishing);return;}setSelected(null);toast.success('Task updated');},onError:e=>toast.error(e.message)});
 const accountSave=useMutation({mutationFn:socialApi.saveAccount,onSuccess:async()=>{await qc.invalidateQueries({queryKey:['social-accounts']});toast.success('API settings saved securely');},onError:e=>toast.error(e.message)});
 // Work files the employee has uploaded to this task; the newest is submitted unless they pick another.
 const ownWork=(detail.data?.files??[]).filter(f=>f.kind==='work'&&f.stored&&f.uploadedBy===board.userId);
 const submitFile=ownWork.find(f=>f.id===workFile)?.id??ownWork.at(-1)?.id??'';
 // Deleting a wrong file or a wrong post entry is the Manager's; the server checks that again.
 const removeFile=useMutation({mutationFn:socialApi.deleteFile,onSuccess:async()=>{await refresh();toast.success('File deleted');},onError:e=>toast.error(e.message)});
 function action(action:string){
 change.mutate({id:selected?.id,action,note,...(action==='approve'?{quality:Number(quality)}:{}),...(action==='submit'?{delivered:Number(delivered),...(submitFile?{fileId:submitFile}:{})}:{})});}
 const tasks=board.tasks.filter(t=>!status||t.status===status);
 const inStage=(stages:string[])=>board.tasks.filter(t=>stages.includes(t.status));
 const now=useMountTime().getTime();
 const open=(t:SocialTask)=>{setSelected(t);setWorkFile('');setNote('');setDelivered(String(t.delivered||1));};
 // Publish on a card opens the task and, once its window is on screen, moves straight to the publishing form.
 const openPublishing=(t:SocialTask)=>{open(t);window.setTimeout(toPublishing,400);};
 // Only the people who review a list's work get its Publish buttons; the server decides again for each task.
 const publishFrom=board.canManage?{onPublish:openPublishing}:{};
 // Head and Manager review the whole team's work; a Manager never reviews their own.
 const canReview=!!selected&&(board.isSuperAdmin||board.isHead||(board.canManage&&selected.assignee_id!==board.userId));
 const reviewing=inStage(['submitted','under_review']);const forwarded=inStage(['head_review']);const deadlineAsks=board.tasks.filter(t=>t.deadline_requests>0);
 const settings=()=>onView('settings','api');
 return <div className="space-y-6">
 <div className="dashboard-hero p-6"><p className="text-xs uppercase tracking-widest opacity-80">Social Media & Marketing</p><h1 className="mt-2 text-3xl font-semibold">{section.label}</h1><p className="mt-2 text-sm opacity-80">Brief → Create → Review → Approve → Publish. Every deadline and target in one place.</p><div className="mt-5 flex flex-wrap items-center gap-3">{board.canManage&&<Button variant="hero" onClick={()=>setCreating(true)}><Plus className="size-4"/>Assign work</Button>}<span className="hero-chip">{board.isSuperAdmin?'Super Admin':board.isHead?'Department view':board.canManage?'My reporting team':'My work'}</span></div></div>
 <ViewTabs tab={tab} current={view} views={section.views}/>
 {tab==='overview'&&<><WorkOverview/><Studio board={board}/><SocialDashboard board={board} now={now} onOpen={open}/></>}
 {tab==='tasks'&&view==='list'&&<><div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_auto] sm:items-end"><label className={field}>Task status<select className={select} value={status} onChange={e=>onFilter(tab,e.target.value)}><option value="">All statuses</option>{STATUSES.map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>{board.canManage&&<Button onClick={()=>setCreating(true)}><Plus className="size-4"/>Assign work</Button>}</div><TaskGrid tasks={tasks} onOpen={open} {...publishFrom} empty={board.canManage?'No tasks here yet. Assign your first brief to get started.':'No tasks here yet.'}/></>}
 {tab==='tasks'&&view==='board'&&<TaskBoard tasks={board.tasks} now={now} onOpen={open}/>}
 {tab==='tasks'&&view==='approvals'&&<div className="grid gap-6">
 <section className="grid gap-2" aria-label="Waiting for review"><h3 className="font-semibold">Waiting for review ({reviewing.length})</h3><TaskGrid tasks={reviewing} onOpen={open} empty="Nothing is waiting for review."/></section>
 <section className="grid gap-2" aria-label="Forwarded to the Head"><h3 className="font-semibold">Forwarded to the Head ({forwarded.length})</h3><p className="text-sm text-muted-foreground">{board.isHead?'Optional second approval: work a Manager forwarded to you.':'Work you forwarded for the Head\u2019s approval.'}</p><TaskGrid tasks={forwarded} onOpen={open} empty="Nothing has been forwarded to the Head."/></section>
 <section className="grid gap-2" aria-label="Deadline requests"><h3 className="font-semibold">Deadline requests ({deadlineAsks.length})</h3><TaskGrid tasks={deadlineAsks} onOpen={open} empty="No deadline request is waiting."/></section></div>}
 {tab==='tasks'&&view==='revisions'&&<TaskGrid tasks={inStage(['revision_required'])} onOpen={open} empty="No revision is pending."/>}
 {tab==='tasks'&&view==='plan'&&<PlanningPanel board={board} filters={plan} onFilters={onPlan} onOpen={open} onPlanned={refresh}/>}
 {tab==='content'&&view==='approved'&&<TaskGrid tasks={approvedContent(board.tasks)} onOpen={open} {...publishFrom} empty="No approved content is waiting."/>}
 {tab==='content'&&view==='publishing'&&board.canManage&&<><Growth area="content"/><BulkQueue board={board}/></>}
 {tab==='content'&&view==='publishing'&&<TaskGrid tasks={inStage(['approved','scheduled','published'])} onOpen={open} {...publishFrom} empty="Nothing is waiting to be scheduled or published."/>}
 {tab==='content'&&view==='calendar'&&<MonthCalendar tasks={board.tasks} now={now} onOpen={open}/>}
 {tab==='content'&&view==='media'&&<MediaLibrary/>}
 {tab==='ads'&&<AdCampaignsList board={board} onOpen={open} onAssign={()=>setCreating(true)}/>}
 {tab==='reports'&&view==='social'&&<div className="grid gap-8"><AnalyticsDashboard/><Details title="Lifetime figures per platform"><ReportsPanel show="platforms"/></Details></div>}
 {tab==='reports'&&view==='marketing'&&<div className="grid gap-8"><><AdsReport/>{(board.isHead||board.isSuperAdmin)&&<Audience/>}{board.canManage&&<Growth area="marketing"/>}</><Details title="Marketing tasks"><CategoryReport tasks={board.tasks} category="marketing" now={now} onOpen={open}/></Details></div>}
 {tab==='reports'&&view==='employees'&&<div className="grid gap-8"><><EmployeeReport/>{board.canManage&&<Growth area="employees"/>}</><Details title="Performance score"><PerformancePanel board={board}/></Details>{board.canManage&&<Details title="Timeline & productivity (all time)"><ReportsPanel show="productivity"/></Details>}</div>}
 {tab==='reports'&&view==='publishing'&&<div className="grid gap-8"><PublishingReport/><Details title="Approved content and its posts"><ReportsPanel show="content"/></Details></div>}
 {tab==='settings'&&view==='team'&&<TeamStructure people={board.people}/>}
 {tab==='settings'&&view==='activity'&&<ActivityLog/>}
 {tab==='settings'&&view==='data'&&board.isSuperAdmin&&<DataManagement onChanged={refresh}/>}
 {tab==='settings'&&view==='api'&&board.isSuperAdmin&&<SocialTeamSetup enabled/>}
 {tab==='settings'&&view==='api'&&board.isSuperAdmin&&<><UploadLimitsSettings/>{board.canManage&&<Growth area="api"/>}</>}
 {tab==='settings'&&view==='api'&&board.isSuperAdmin&&<AccountConnections accounts={accounts.data} connect={connect.endsWith('_ads')?'':connect} result={connect.endsWith('_ads')?'':connectResult} onHandled={settings}/>}
 {tab==='settings'&&view==='api'&&board.isSuperAdmin&&<AdAccountConnections connect={connect} result={connectResult} onHandled={settings}/>}
 {tab==='settings'&&view==='api'&&board.isSuperAdmin&&<div className="rounded-xl border p-5 space-y-4"><h2 className="font-semibold">Manual API settings</h2><p className="text-sm text-muted-foreground">For accounts that cannot use Connect above. Only Super Admin can save these credentials, and existing secrets are never shown again. Saving here replaces a connected account for that platform and does not check it: press Test above, then switch automatic posting on.</p>{accounts.isError&&<p role="alert">{accounts.error.message}</p>}{accounts.data&&!accounts.data.encryptionReady&&<p className="text-sm text-destructive">Set SOCIAL_CREDENTIALS_KEY on Hostinger (64 hexadecimal characters) before saving.</p>}<form className="grid sm:grid-cols-2 gap-4" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);accountSave.mutate(Object.fromEntries(f.entries()),{onSuccess:()=>{e.currentTarget?.reset();}});}}><label className={field}>Platform<select name="platform" className={select} value={accountPlatform} onChange={e=>setAccountPlatform(e.target.value)}>{['instagram','youtube','facebook'].map(v=><option value={v} key={v}>{label(v)}</option>)}</select></label><label className={field}>Account / Page / Channel ID<Input name="accountId" required maxLength={200}/></label>{[['accessToken','Access token'],['clientId','Client / App ID'],['clientSecret','Client / App secret'],['refreshToken','Refresh token']].map(([name,title])=><label key={name} className={field}>{title}<Input type="password" autoComplete="off" name={name} required={name==='accessToken'}/></label>)}<Button disabled={accountSave.isPending||!accounts.data?.encryptionReady}>Save API settings</Button></form>{accounts.data?.accounts.map(a=><p key={a.platform} className="text-sm">{label(a.platform)} · {a.accountId} · saved {when(a.updated_at)}</p>)}{accounts.data&&<PublishingSettings accounts={accounts.data}/>}</div>}
 <AssignWorkDialog board={board} open={creating} onOpenChange={setCreating} onAssigned={refresh}/>
 <Dialog open={!!selected} onOpenChange={open=>{if(!open)setSelected(null);}}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>{selected?.title}</DialogTitle></DialogHeader>{selected&&<><p className="text-sm text-muted-foreground">{statusText(selected.status)} · {selected.assignee} · Due {when(selected.deadline)}</p><p className="whitespace-pre-wrap text-sm">{selected.instructions}</p><TaskWorkPanel task={selected}/>{!adTask&&<PublicNotes key={selected.id} id={selected.id} editable={selected.assignee_id===board.userId&&selected.status==="in_progress"}/>}{adTask&&ad.data&&<AdCampaignPanel key={selected.id} taskId={selected.id} detail={ad.data}/>}<label className={field}>Notes / revision feedback<Textarea value={note} onChange={e=>setNote(e.target.value)}/></label>{selected.assignee_id===board.userId&&selected.status==='in_progress'&&<><MediaUploader taskId={selected.id} kind="work" title={adTask?'Upload the ad image or other files (optional for Google Ads)':'Upload your work (edited video, images, thumbnail)'} onUploaded={id=>{setWorkFile(id);void qc.invalidateQueries({queryKey:['social-detail',selected.id]});void qc.invalidateQueries({queryKey:['social-library']});void qc.invalidateQueries({queryKey:['ads-campaign',selected.id]});}}/>{ownWork.length>0?<label className={field}>File to submit<select className={select} value={submitFile} onChange={e=>setWorkFile(e.target.value)}>{ownWork.map(f=><option key={f.id} value={f.id}>{f.name} · {fileSizeText(f.size)}</option>)}</select></label>:<p className="text-xs text-muted-foreground">{adTask?'Save the campaign above, then submit it for approval.':'Upload at least one work file, then submit.'}</p>}<label className={field}>Completed units<Input type="number" min={1} value={delivered} onChange={e=>setDelivered(e.target.value)}/></label></>}{['under_review','head_review'].includes(selected.status)&&<label className={field}>Quality rating (1–5)<Input type="number" min={1} max={5} value={quality} onChange={e=>setQuality(e.target.value)}/></label>}
 {selected.assignee_id===board.userId&&['assigned','revision_required'].includes(selected.status)&&<p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">{adTask?'Press Start work to prepare the campaign.':'Press Start work to open the upload option for your files.'}</p>}
 <div className="flex flex-wrap gap-2">{selected.assignee_id===board.userId&&['assigned','revision_required'].includes(selected.status)&&<Button disabled={change.isPending} onClick={()=>action('start')}>Start work</Button>}{selected.assignee_id===board.userId&&selected.status==='in_progress'&&<Button disabled={change.isPending||(adTask?!adReady:!submitFile)} onClick={()=>action('submit')}>{adTask?'Submit campaign for approval':'Submit work'}</Button>}{canReview&&<>{selected.status==='submitted'&&<Button disabled={change.isPending} onClick={()=>action('review')}>Start review</Button>}{(selected.status==='under_review'||(board.isHead&&selected.status==='head_review'))&&<><Button disabled={change.isPending} onClick={()=>action('approve')}>Approve content</Button><Button variant="outline" disabled={change.isPending||!note} onClick={()=>action('revise')}>Request revision</Button>{selected.status==='under_review'&&!board.isHead&&<Button variant="outline" disabled={change.isPending} onClick={()=>action('forward')}>Forward to Head</Button>}</>}{READY_TO_PUBLISH.includes(selected.status)&&<Button type="button" onClick={toPublishing}><Send className="size-4"/>{selected.status==='approved'?'Publish':'Open publishing'}</Button>}{((selected.category==='marketing'&&selected.status==='approved')||selected.status==='published')&&<Button disabled={change.isPending} onClick={()=>action('complete')}>{selected.category==='marketing'&&selected.status==='approved'?'Mark delivered internally & complete':'Complete task'}</Button>}</>}</div>
 {detail.isError&&<p role="alert">{detail.error.message}</p>}<h3 className="font-semibold">Files</h3>{detail.data&&<TaskFiles files={detail.data.files} busy={removeFile.isPending} onDelete={canReview&&selected.status!=='completed'?id=>removeFile.mutate(id):undefined}/>}<h3 id="task-publishing" className="font-semibold">Publishing</h3>{['approved','scheduled','published','completed'].includes(selected.status)&&detail.data?<AutoPostPanel key={selected.id} taskId={selected.id} files={detail.data.files} publications={detail.data.publications} open={selected.status!=='completed'} {...(board.isSuperAdmin?{onSettings:()=>{setSelected(null);onView('settings','api');}}:{})}/>:<p className="text-sm text-muted-foreground">Publishing opens once the Manager has approved this work.</p>}<h3 className="font-semibold">Timeline</h3>{detail.data?.events.map(e=><div key={e.id} className="border-l-2 pl-3 py-2"><p className="text-sm font-medium">{label(e.action)} · {e.actor}</p><p className="text-xs text-muted-foreground">{when(e.created_at)}</p><p className="text-sm whitespace-pre-wrap">{e.note}</p></div>)}</>}</DialogContent></Dialog>
 </div>;
}
