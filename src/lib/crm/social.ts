export interface SocialPerson { id:string; name:string; designation:string; departmentId:string; department:string }
export interface SocialTask { id:string; title:string; category:string; priority:string; instructions:string; assignee_id:string; manager_id:string; assignee:string; status:string; target:number; delivered:number; quality:number|null; start_at:string; deadline:string; created_at:string; started_at:string|null; submitted_at:string|null; approved_at:string|null; completed_at:string|null; published_at:string|null; group_id:string|null; needs_shoot:boolean; videographer_id:string|null; videographer:string|null; shoot_status:string|null; shoot_location:string|null; footage_url:string|null; blocked_by:string|null; blocked_title:string|null; blocked_status:string|null; subtasks_total:number; subtasks_done:number; tracked_seconds:number; running:boolean; deadline_requests:number }
export interface SocialScore { completion:number; onTime:number; quality:number; firstApproval:number; target:number; total:number }
export interface SocialBoard { userId:string; canManage:boolean; isHead:boolean; isSuperAdmin:boolean; people:SocialPerson[]; tasks:SocialTask[]; performance:SocialScore; employeePerformance:(SocialScore & {id:string;name:string})[] }
export interface SocialDetail { events:{id:string;action:string;note:string;created_at:string;actor:string}[]; files:{id:string;name:string;mime:string;kind:string;size:number;uploadedBy:string|null;stored:boolean}[]; publications:{platform:string;status:string;scheduled_at:string|null;published_at:string|null;url:string|null;title:string;caption:string;keywords:string}[] }
/** One connected platform. method is 'oauth' after Connect, 'manual' when the settings were typed in by hand. */
export interface SocialAccount { platform:string; accountId:string; configured:boolean; updated_at:string; method:string; accountName:string|null; connectedAt:string|null; tokenExpiresAt:string|null; lastSyncAt:string|null; lastError:string|null; needsReconnect:boolean }
export interface SocialAccounts { encryptionReady:boolean; publishingEnabled:boolean; accounts:SocialAccount[] }
export async function socialRequest<T>(action:string,data?:unknown,upload=false):Promise<T>{const res=await fetch('/api/hostinger/account',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',...(upload?{'x-crm-upload':'social'}:{})},body:JSON.stringify({action,...(data===undefined?{}:{data})})});const body=await res.json();if(!res.ok)throw new Error(body.error??'Request failed');return body;}
const request=socialRequest;
export interface SocialPublishJob { format:string; visibility:string|null; stage:string|null; externalId:string|null; platform:string; status:string; runAt:string|null; attempts:number; failure:string|null; url:string|null; finishedAt:string|null; caption:string; title:string; fileId:string|null; fileName:string|null; extraFiles:string[]; thumbnailName:string|null; tags:string[] }
/** One attempt to publish: what happened, the reason and the platform's own words. Managers only. */
export interface SocialPublishLogEntry { platform:string; attempt:number; outcome:string; reason:string|null; detail:string|null; at:string|null }
/** Automatic posting for one task: the Super Admin switch, the connected platforms, the file types each takes and the queued posts. */
export interface SocialPlatformAccount { platform:string; connected:boolean; name:string|null; needsReconnect:boolean }
export interface SocialPublishing { channels?:{platform:string;id:string;name:string}[]; enabled:boolean; canManage:boolean; platforms:string[]; accounts:SocialPlatformAccount[]; media:Record<string,string[]>; carousel:Record<string,string[]>; thumbnails:Record<string,string[]>; formats:Record<string,string[]>; jobs:SocialPublishJob[]; log:SocialPublishLogEntry[] }
export interface SocialConnectionTest { ok:boolean; name?:string; reason?:string }
export interface SocialQueueInput { account?:string|undefined; youtube?:{category?:string|undefined;playlist?:string|undefined;kids:boolean}; id:string; platform:string; fileId?:string; format?:string; visibility?:string; caption:string; title?:string; runAt?:string; extraFileIds?:string[]; thumbnailFileId?:string; tags?:string[] }
export interface SocialResolveInput { id:string; platform:string; outcome:'published'|'not_published'; url?:string }
export const socialPublishingApi={
 read:(id:string)=>request<SocialPublishing>('social-publishing',{id}),
 setEnabled:(enabled:boolean)=>request<{enabled:boolean}>('social-set-publishing',{enabled}),
 test:(platform:string)=>request<SocialConnectionTest>('social-test-account',{platform}),
 queue:(data:SocialQueueInput)=>request<{ok:boolean}>('social-queue-publish',data),
 cancel:(data:{id:string;platform:string})=>request<{ok:boolean}>('social-cancel-publish',data),
 deleteEntry:(data:{id:string;platform:string})=>request<{ok:boolean}>('social-delete-publication',data),
 retry:(data:{id:string;platform:string})=>request<{ok:boolean}>('social-retry-publish',data),
 resolve:(data:SocialResolveInput)=>request<{ok:boolean}>('social-resolve-publish',data),
};
export const socialApi={board:()=>request<SocialBoard>('social-board'),detail:(id:string)=>request<SocialDetail>('social-detail',{id}),deleteFile:(id:string)=>request<{ok:boolean}>('social-delete-file',{id}),create:(data:unknown)=>request('social-create',data),change:(data:unknown)=>request('social-change',data,true),accounts:()=>request<SocialAccounts>('social-accounts'),saveAccount:(data:unknown)=>request('social-save-account',data),file:(id:string)=>request<{file:{name:string;mime:string;data:string}}>('social-file',{id})};

export interface SocialTeamSetup { team:{name:string;headAppointed:boolean;members:number}|null; designations:{title:string;exists:boolean}[]; linked:boolean; ready:boolean }
export const socialTeamApi={read:()=>request<SocialTeamSetup>('social-team'),create:()=>request<SocialTeamSetup&{created:string[];linkedNow:boolean}>('social-setup-team')};

export type SocialPeriod = "daily" | "weekly" | "monthly";
export interface SocialAttachment { name: string; mime: string; data: string }
export interface SocialSubtask { id: string; title: string; afterPrevious: boolean; done: boolean; doneAt: string | null; open: boolean }
export interface SocialDeadlineRequest { id: string; requestedDeadline: string; reason: string; status: string; decisionNote: string | null; createdAt: string; decidedAt: string | null; requestedBy: string | null; decidedBy: string | null }
/** What the task window shows beyond the brief: the shoot, the steps, tracked time and deadline requests. */
export interface SocialExtras {
  shoot: { status: string; location: string | null; footageUrl: string | null; footageAt: string | null; videographer: string | null; mine: boolean } | null;
  blocker: { id: string; title: string; status: string } | null;
  subtasks: SocialSubtask[];
  time: { seconds: number; running: boolean; entries: { id: string; startedAt: string; endedAt: string | null; seconds: number }[] };
  deadlineRequests: SocialDeadlineRequest[];
  canManage: boolean;
  isAssignee: boolean;
}
export interface SocialRecurring { id: string; title: string; category: string; priority: string; instructions: string; target: number; frequency: SocialPeriod; durationHours: number; nextRun: string; active: boolean; assignee: string | null }
export interface SocialTarget { userId: string; name: string; period: SocialPeriod; units: number; achieved: number }
export interface SocialPlanning { canManage: boolean; recurring: SocialRecurring[]; targets: SocialTarget[] }
export interface SocialLibraryFile { id: string; name: string; mime: string; size: number; createdAt: string; kind: string; uploadedBy: string | null; taskId: string; taskTitle: string; taskStatus: string; category: string; assignee: string | null }
export interface SocialPlatformReport { platform: string; published: number; scheduled: number; measuredPosts: number; views: number | null; likes: number | null; comments: number | null; shares: number | null; reach: number | null; followers: number | null; accountViews: number | null; accountPosts: number | null; fetchedAt: string | null }
export interface SocialReports {
  canManage: boolean;
  summary: { period: SocialPeriod; assigned: number; submitted: number; approved: number; completed: number; published: number }[];
  productivity: { id: string; name: string; tasks: number; completed: number; onTime: number; revisions: number; trackedSeconds: number; turnaroundMinutes: number | null }[];
  content: { id: string; title: string; category: string; status: string; approvedAt: string | null; assignee: string | null; publications: { platform: string; status: string; url: string | null; publishedAt: string | null; scheduledAt: string | null }[] }[];
  platforms: SocialPlatformReport[];
  connected: string[];
  analyticsReady: boolean;
}
/** Plain monthly counts: completed against assigned, with nothing weighted. */
export interface SocialMonthCounts { total: number; completed: number; inProgress: number; pending: number; underReview: number; overdue: number; percent: number; workedSeconds: number }
/** The month's targets, counted by the server from approvals and confirmed posts. */
export interface SocialMonthTargets { work: { assigned: number; completed: number; remaining: number }; publishing: { assigned: number; published: number; remaining: number } }
export interface SocialMonthTask { id: string; title: string; category: string; workType: string; assigneeId: string; assignee: string | null; status: string; stage: string; deadline: string; overdue: boolean; stepsDone: number; stepsTotal: number; workedSeconds: number; target: number; posts: number; published: number }
export interface SocialMonthly { month: string; canManage: boolean; totals: SocialMonthCounts; targets: SocialMonthTargets; employees: (SocialMonthCounts & { id: string; name: string })[]; tasks: SocialMonthTask[] }
/** The kinds of work a task can be, in the order the dropdowns show them. */
export const SOCIAL_WORK_TYPES: readonly (readonly [string, string])[] = [["video_shoot", "Video Shoot"], ["video_editing", "Video Editing"], ["graphic_design", "Graphic Design"], ["thumbnail", "Thumbnail"], ["reels", "Reels"], ["youtube_video", "YouTube Video"], ["marketing_creative", "Marketing Creative"], ["ad_campaign", "Ad Campaign"], ["other", "Other"]];
export const socialWorkType = (value: string) => SOCIAL_WORK_TYPES.find(([key]) => key === value)?.[1] ?? "Other";
export interface SocialMonthPlan { month: string; tasks: { title: string; category: string; workType: string; instructions: string; assigneeId: string; deadline: string }[] }
export interface SocialActivityEvent { id: string; action: string; note: string; createdAt: string; actor: string | null; taskId: string; taskTitle: string; category: string }
export interface SocialAnalyticsRefresh { ready: boolean; platforms: { platform: string; ok: boolean; posts: number; listed?: number; reason?: string; skipped?: boolean }[] }
export interface SocialFigures { views: number | null; reach: number | null; likes: number | null; comments: number | null; shares: number | null }
/** Figures as the platforms reported them for posts published in the chosen days, made in the CRM or outside it. */
export interface SocialAnalytics {
  ready: boolean; from: string; to: string; platform: string;
  platforms: (SocialFigures & { platform: string; posts: number; followers: number | null; growth: number | null; growthSince: string | null })[];
  posts: (SocialFigures & { platform: string; id: string; title: string; url: string | null; publishedAt: string | null; fromCrm: boolean; fetchedAt: string | null })[];
}
export interface SocialCreateInput {
  title: string; category: string; workType: string; priority: string; instructions: string; target: number; assigneeIds: string[]; startAt: string; deadline: string;
  needsShoot: boolean; videographerId?: string; shootLocation?: string; blockedBy?: string; subtasks: { title: string; afterPrevious: boolean }[];
}
export const socialWorkApi = {
  create: (data: SocialCreateInput) => request<{ id: string; ids: string[] }>("social-create", data),
  extras: (id: string) => request<SocialExtras>("social-extras", { id }),
  work: (data: Record<string, unknown>) => request<{ ok?: boolean; id?: string }>("social-work", data),
  upload: (data: { id: string; kind: "brief" | "footage"; file: SocialAttachment }) => request<{ id: string }>("social-upload", data, true),
  planning: () => request<SocialPlanning>("social-planning"),
  library: () => request<{ files: SocialLibraryFile[] }>("social-library"),
  reports: () => request<SocialReports>("social-reports"),
  monthly: (data: { month?: string; userId?: string; category?: string; workType?: string }) => request<SocialMonthly>("social-monthly", data),
  planMonth: (data: SocialMonthPlan) => request<{ created: number; ids: string[] }>("social-plan-month", data),
  activity: () => request<{ events: SocialActivityEvent[] }>("social-activity"),
  analytics: (data: { platform?: string; from?: string; to?: string }) => request<SocialAnalytics>("social-analytics", data),
  refreshAnalytics: () => request<SocialAnalyticsRefresh>("social-refresh-analytics"),
};

/** The company's own Google and Meta app: the ID and the return address to register at the provider. The secret is never sent back. */
export interface SocialApp { provider: string; clientId: string | null; savedAt: string | null; redirectUri: string }
export interface SocialConnectOption { id: string; name: string; detail: string }
export const socialConnectApi = {
  apps: () => request<{ encryptionReady: boolean; apps: SocialApp[] }>("social-apps"),
  saveApp: (data: { provider: string; clientId: string; clientSecret: string }) => request<{ saved: boolean }>("social-save-app", data),
  start: (platform: string) => request<{ url: string }>("social-connect-start", { platform }),
  options: (platform: string) => request<{ options: SocialConnectOption[] }>("social-connect-options", { platform }),
  choose: (data: { platform: string; accountId: string;extra?:boolean }) => request<{ connected: boolean; accountName: string }>("social-connect-choose", data),
  disconnect: (platform: string) => request<{ disconnected: boolean; revoked: boolean }>("social-disconnect", { platform }),
};
