import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const src=readFileSync('js/auth.js','utf8');
function setup(){
 const el={},user={id:'a'},data={count:0,expired:false,ends:new Date(Date.now()+86400000)};
 const get=id=>el[id]??={dataset:{},textContent:'default',querySelector(){return this}};
 let url;
 const ctx={document:{getElementById:get,body:{classList:{contains:()=>true}}},
 mmUser:user,mmSigningOut:false,window:{location:{assign:v=>url=v}},
 mmSupabase:{rpc:async name=>name==='mep_my_trial_summary'?{data}:{data:null},
 functions:{invoke:async name=>{assert.equal(name,'create-checkout-session');return {data:{url:'https://checkout.stripe.test'}}}}}};
 vm.runInNewContext(src.slice(src.indexOf('let mmTrialRevision'),src.indexOf('function mmShowSubscriptionGate'))+
 src.match(/async function mmStartTrial\(\)[\s\S]*?\n}/)[0],ctx);
 return {get,data,ctx,url:()=>url,draw:(day,gate=false,state='')=>{
 data.started=new Date(Date.now()-(day-1)*86400000);
 return ctx.mmTrialGuide(user,gate,state);
 }};
}
test('day 3 help only for empty accounts, day 7 costs and day 12 reminder',async()=>{
 const {get,data,draw}=setup(),tip=get('mmTrialTip');
 await draw(1);assert.ok(tip.hidden);
 await draw(3);assert.match(tip.textContent,/first dish/);
 data.count=2;await draw(3);assert.ok(tip.hidden);
 await draw(7);assert.match(tip.textContent,/£10/);
 await draw(12);assert.match(tip.textContent,/£9.99/);
});
test('expired count, reset, cancelled checkout and simulated redirect',async()=>{
 const {get,data,draw,ctx,url}=setup();
 Object.assign(data,{expired:true,count:6});
 await draw(15,true,'cancelled');
 assert.match(get('mmTrialIntro').textContent,/6 saved recipes/);
 assert.match(get('mmStartTrial').textContent,/Subscribe/);
 assert.match(get('mmBillingMessage').textContent,/cancelled/);
 await ctx.mmStartTrial();assert.equal(url(),'https://checkout.stripe.test');
 await draw(15,true,'success');assert.equal(get('mmTrialIntro').textContent,'default');
});
test('ignore stale account responses and unavailable RPC',async()=>{
 const {get,data,draw,ctx}=setup();
 data.expired=true;data.count=6;
 const pending=draw(15,true);ctx.mmUser={id:'b'};await pending;
 assert.equal(get('mmTrialIntro').textContent,'default');
 ctx.mmUser={id:'a'};ctx.mmSupabase.rpc=async()=>{throw Error()};
 await draw(15,true);assert.equal(get('mmStartTrial').textContent,'default');
});
