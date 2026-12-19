import { createFileRoute, redirect } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { AppShell, useCurrentUser } from '@/components/crm/AppShell';
import { socialLevel, socialSection } from '@/components/crm/social/sections';
import { HostingerSocialDesk } from '@/components/crm/HostingerSocialDesk';
import { socialApi } from '@/lib/crm/social';
import { socialSearch } from '@/components/crm/social/search';
import { db } from '@/lib/crm/db';
const options=()=>({queryKey:['social-board'],queryFn:socialApi.board,refetchInterval:30000});
export const Route=createFileRoute('/_authenticated/social-media')({
 validateSearch:socialSearch,
 // Only the Social Media team and the Super Admin open this page; everyone else goes to their dashboard. The server refuses them as well.
 // The signed-in user is read once and reused, so changing a filter does not reload the page.
 beforeLoad:async({context})=>{const me=await context.queryClient.ensureQueryData({queryKey:['me'],queryFn:()=>db.getCurrentUser()});if(!me?.socialMedia) throw redirect({to:'/dashboard'});},
 loader:({context})=>context.queryClient.ensureQueryData(options()),
 pendingComponent:()=> <p className="p-8">Loading social work…</p>,
 errorComponent:({error,reset})=><div className="p-8"><h1>Social work unavailable</h1><p>{error instanceof Error?error.message:'Unable to load this workspace.'}</p><button onClick={reset}>Try again</button></div>,
 notFoundComponent:()=> <p>Social workspace not found.</p>,
 head:()=>({meta:[{title:'Social Media & Marketing — Interior Home Expert CRM'},{name:'description',content:'Shared creative work, reviews, timelines and performance.'},{property:'og:title',content:'Social Media & Marketing — Interior Home Expert CRM'},{property:'og:description',content:'Shared creative work, reviews, timelines and performance.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary'}]}),
 component:SocialPage,
});
function SocialPage(){const {data}=useSuspenseQuery(options());const search=Route.useSearch();const navigate=Route.useNavigate();const me=useCurrentUser();const tab=socialSection(search.tab,socialLevel({superAdmin:me.data?.isSuperAdmin??false,head:me.data?.socialHead??false,manager:me.data?.socialManager??false})).tab;return <AppShell><HostingerSocialDesk board={data} tab={search.tab??tab} sub={search.sub??''} onView={(next,sub)=>{void navigate({to:'.',search:{tab:next,sub},resetScroll:false});}} status={search.status??''} connect={search.connect??''} connectResult={search.result??''} plan={{month:search.month??'',person:search.person??'',work:search.work??'',type:search.type??''}} onPlan={next=>{void navigate({to:'.',search:{tab:'tasks',sub:'plan',...(next.month?{month:next.month}:{}),...(next.person?{person:next.person}:{}),...(next.work?{work:next.work}:{}),...(next.type?{type:next.type}:{})},resetScroll:false});}} onFilter={(tab,status)=>{void navigate({to:'.',search:{tab,...(status?{status}:{})},resetScroll:false});}}/></AppShell>;}
