import {describe,it,expect,vi} from 'vitest';
import {evaluateLimits} from '../../deploy/hostinger/mysql/growth-jobs.mjs';
import {suggest} from '../../deploy/hostinger/mysql/captions.mjs';
import {googleCreateSearchCampaign,metaCreateCampaign} from '../../deploy/hostinger/mysql/ads-platforms.mjs';
import {publishToPlatform} from '../../deploy/hostinger/mysql/social-platforms.mjs';
const response=(body:unknown)=>new Response(JSON.stringify(body));
const draft={name:'Example',dailyBudget:50,startDate:'2027-01-01',locations:[{id:'100'}],keywords:['test'],headlines:['First','Second','Third'],descriptions:['About','Here'],link:'https://example.com',keywordMatch:'phrase',stamp:'campaign'};
describe('additional publishing and ad controls',()=>{
 it('keeps limits advisory until pause is approved',()=>{
  expect(evaluateLimits({dayLimit:100},80,80,0)).toMatchObject({pause:false,warn:['Daily spend']});
  expect(evaluateLimits({pause:true,maxCpl:50},80,120,0).pause).toBe(false);
  expect(evaluateLimits({pause:true,maxCpl:50},80,120,2).pause).toBe(true);
  expect(evaluateLimits({monthLimit:100},80,120,2).pause).toBe(false);
 });
 it('does not send titles or private fields to the writing service and falls back on rejection',async()=>{
  const f=vi.fn(async()=>new Response('',{status:403}));
  const result=await suggest('private 1234','Modular kitchen',f,{IHE_CAPTION_AI:'on',IHE_CAPTION_MODEL:'test',LOVABLE_API_KEY:'test'});
  expect(result.source).toBe('CRM');
  expect(JSON.stringify(f.mock.calls)).not.toContain('private');
  expect(f).toHaveBeenCalledOnce();
 });
 it('accepts valid AI suggestions with Hindi tags',async()=>{
  const item={title:'Modular Kitchen',caption:'Public copy',tags:'Kitchen, घर'};
  const items=[item,item,item];
  const f=async()=>response({choices:[{message:{content:JSON.stringify({youtube:items,facebook:items,instagram:items})}}]});
  const result=await suggest('Internal','Kitchen',f,{IHE_CAPTION_AI:'on',IHE_CAPTION_MODEL:'test',LOVABLE_API_KEY:'test'});
  expect(result.source).toBe('AI');
 });
 for(const channel of ['','display','pmax'])it('builds a paused '+(channel||'search')+' campaign',async()=>{
  let body='';
  const f=async(_url:string,init:RequestInit)=>{body=typeof init.body==="string"?init.body:"";return response({mutateOperationResponses:[{campaignResult:{resourceName:'customers/1/campaigns/2'}}]});};
  await googleCreateSearchCampaign(f,{},'1',{...draft,advanced:{channel,business:'Company',longTitle:'Long title',logo:'1',landscape:'2',square:'3',negative:channel?'':'free'}});
  expect(body).toContain('PAUSED');
  expect(body).toContain(channel==='display'?'responsiveDisplayAd':channel?'assetGroupAssetOperation':'"negative":true');
 });
 it('creates two creatives with one shared ad set',async()=>{
  let n=0;
  const f=async()=>response({id:String(++n),images:{test:{hash:'hash'}}});
  const result=await metaCreateCampaign(f,{accountId:'1',currency:'INR',token:'sample'},{...draft,locations:[{id:'city:1'}],advanced:{variant:'Other',video:'100',placement:'reels'}},{},async()=>{},async()=>'image');
  expect(result.adId).not.toBe(result.variantId);
  expect(result.variantId).toBeTruthy();
 });
 it('does not repeat an uploaded video if playlist insertion fails',async()=>{
  const f=vi.fn().mockResolvedValueOnce(response({id:'posted'})).mockResolvedValueOnce(new Response('{}',{status:403}));
  const result=await publishToPlatform('youtube',{fetch:f,credentials:{accessToken:'sample'},file:{mime:'video/mp4',blob:new Blob(['test'])},title:'Test',caption:'Caption',youtube:{playlist:'example',kids:true}});
  expect(result).toMatchObject({externalId:'posted',playlistFailed:true});
  expect(f).toHaveBeenCalledTimes(2);
 });
});
