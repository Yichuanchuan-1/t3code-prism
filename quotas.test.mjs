import test from "node:test";
import assert from "node:assert/strict";
import {headerAccounts, nativeQuotaEntries, nativeWeekly} from "./native-weekly.mjs";
import {codexCreditBalance} from "./codex-credits.mjs";
import {readQuotas, createQuotaReader, historical, weekly, balance, percent, detailedPercent, readingAge, resetLabel, resetTime} from "./quotas.mjs";

const win=(kind,usedPercent,extra={})=>({kind,id:kind,label:kind,usedPercent,...extra});
const provider=(driver,instanceId,options={})=>({driver,instanceId,displayName:instanceId,enabled:true,...options});
const first=provider("antigravity","antigravity",{displayName:"Antigravity1"});
test("Codex spendable credits preserve decimals and distinguish zero, unlimited, and an absent balance",()=>{
  assert.equal(codexCreditBalance({balance:"12345.250000",hasCredits:true}),"12345.250000");
  assert.equal(codexCreditBalance({balance:"0",hasCredits:false}),"0");
  assert.equal(codexCreditBalance({unlimited:true,balance:null}),"unlimited");
  for(const value of [undefined,null,{}, {hasCredits:true}, {balance:""}, {balance:"NaN"}, {availableCount:2}])
    assert.equal(codexCreditBalance(value),null);
});
const second=provider("antigravity","antigravity_2",{displayName:"Antigravity2"});

test("reading age and countdown distinguish a missed reset from a current reading",()=>{
  const now=Date.UTC(2026,11,12,3);
  const at=seconds=>new Date(now+seconds*1000).toISOString();
  assert.equal(readingAge(at(-59),now),"刚刚读取");
  assert.equal(readingAge(at(-60),now),"1 分钟前读取");
  assert.equal(readingAge(at(-7200),now),"2 小时前读取");
  assert.equal(readingAge(at(-86400),now),"1 天前读取");
  assert.equal(readingAge(undefined,now),"");
  assert.equal(resetLabel(null,now,false),"");
  assert.equal(resetLabel(at(0),now,false),"已到重置时间");
  assert.equal(resetLabel(at(1),now,false),"1 分钟内重置");
  assert.equal(resetLabel(at(125*60),now,false),"2 小时 5 分钟后重置");
  assert.equal(resetLabel(at(25*3600),now,false),"1 天 1 小时后重置");
  assert.equal(resetLabel(at(25*3600),now,true),"重置 "+resetTime(at(25*3600)));
});

test("manual refresh distinguishes recoverable errors from missing login, access and support",()=>{
  const limits={windows:[win("weekly",100,{id:"gemini-weekly"})]};
  const account=extra=>nativeQuotaEntries([{...first,usageLimits:limits,...extra}])[0].account;
  assert.equal(account({}).canRefresh,true);
  assert.equal(account({}).windows[0].remaining,0);
  for (const data of [{installed:false},{auth:{status:"unauthenticated"}},{auth:{action:"signIn"}},
    {usageLimits:{...limits,needsUsageAccess:true}},{usageLimits:{...limits,unavailable:{reason:"unsupported"}}}]) {
    const restricted=account(data);
    assert.equal(restricted.canRefresh,false);
    assert.equal(restricted.windows.length,0);
    assert.ok(restricted.notice);
  }
  const failed=account({usageLimits:{...limits,unavailable:{reason:"probeFailed"}}});
  assert.equal(failed.canRefresh,true);
  assert.equal(failed.windows.length,0);
  assert.equal(failed.notice,"上次读取失败");
});

test("Codex session length follows T3 instead of assuming every session lasts five hours",()=>{
  const windows=[300,60,undefined].map(windowDurationMins=>win("session",1,{id:"primary",label:"Session",windowDurationMins}));
  const [entry]=nativeQuotaEntries([provider("codex","codex",{usageLimits:{windows}})]);
  assert.deepEqual(entry.account.windows.map(w=>w.quotaLabel),["5 小时",undefined,undefined]);
});

test("native popup uses distinct Gemini and Claude/GPT windows and keeps Codex Credits with its account",()=>{
  const limits={checkedAt:"2026-12-06T00:00:00Z",windows:[
    win("weekly",82,{id:"3p-weekly"}),win("session",20,{id:"gemini-5h"}),win("weekly",30,{id:"gemini-weekly"})]};
  const codex=provider("codex","codex",{auth:{status:"authenticated"},
    usageLimits:{windows:[win("weekly",50,{id:"secondary"})],codexCreditBalance:"123.45"}});
  const [c,g1,g2]=nativeQuotaEntries([{...second,usageLimits:limits},codex,first]);
  assert.equal(c.account.credits,"123.45");
  assert.equal(nativeQuotaEntries([{...codex,auth:{status:"unauthenticated"}}])[0].account.credits,undefined);
  assert.equal(g1.week,undefined);
  assert.equal(g2.week.remaining,70);
  assert.deepEqual(g2.account.windows.slice(0,2).map(w=>w.quotaLabel),["Claude / GPT · 每周","Gemini · 5 小时"]);
});

test("0.1.14 keeps each native Gemini weekly pool separate from Claude/GPT and the session window",()=>{
  const one={...first,usageLimits:{windows:[win("weekly",10,{id:"3p-weekly"}),win("weekly",100,{id:"gemini-weekly"})]}};
  const two={...second,usageLimits:{windows:[win("session",42,{id:"gemini-5h"}),win("weekly",0,{id:"gemini-weekly"})]}};
  const rows=headerAccounts([two,one]);
  assert.deepEqual(rows.map(r=>[r.name,nativeWeekly(r.provider,0)]),[["Gemini 1",0],["Gemini 2",100]]);
  assert.deepEqual(headerAccounts([two,{...one,enabled:false}]).map(r=>r.name),["Gemini 2"]);
  assert.equal(nativeWeekly({...one,usageLimits:{windows:[one.usageLimits.windows[0]]}},0),null);
});

test("0.1.14 displays missing, expired or inaccessible readings as unknown",()=>{
  const native={...first,usageLimits:{windows:[win("weekly",38,{id:"gemini-weekly",resetsAt:"2026-12-07T00:00:00Z"})]}};
  const now=Date.parse("2026-12-06T00:00:00Z");
  assert.equal(nativeWeekly(native,now),62);
  assert.equal(nativeWeekly(native,Date.parse("2026-12-07T00:00:00Z")),null);
  assert.equal(nativeWeekly({...native,auth:{status:"unauthenticated"}},now),null);
  assert.equal(nativeWeekly({...native,usageLimits:{...native.usageLimits,needsUsageAccess:true}},now),null);
  assert.equal(nativeWeekly({...native,usageLimits:{...native.usageLimits,unavailable:{reason:"probeFailed"}}},now),null);
  assert.equal(nativeWeekly({...native,usageLimits:{windows:[]}},now),null);
});

test("0.1.14 Codex weekly summary selects the native account-wide weekly limit",()=>{
  const codex=provider("codex","codex",{usageLimits:{windows:[win("weekly",21,{modelIds:["model-a"]}),win("weekly",99.5,{id:"secondary"})]}});
  assert.equal(nativeWeekly(codex,0),0.5);
  assert.deepEqual(headerAccounts([codex]).map(r=>r.name),["Codex"]);
});
const codex=provider("codex","codex",{usageLimits:{windows:[win("weekly",8)]}});
const pool=(account,used)=>({providerInstanceId:account.instanceId,id:account.instanceId+"-gemini-antigravity-cli",
  label:account.displayName+" · Gemini",windows:[win("session",7,{id:"gemini-5h"}),win("weekly",used,{id:"gemini-weekly"})]});
const shared={providerInstanceId:second.instanceId,id:"second-claude-gpt-antigravity-cli",label:"Claude / GPT",windows:[win("weekly",0,{id:"3p-weekly"})]};
const source=quotaAccounts=>({id:"gemini-antigravity-cli",kind:"http",quotaAccounts});
const state={providers:[codex,first,second],sources:[source([pool(first,100),pool(second,5),shared])],active:"antigravity_2",model:"gemini"};
const values=state=>readQuotas(state).map(e=>[e.key,e.name,balance(e.week)]);

test("helper collection time controls historical status and expiration independently of the HTTP poll",()=>{
  const now=Date.UTC(2026,11,5,5), checked=new Date(now).toISOString();
  const sample=pool(first,42);
  sample.label+=" · 读取于 "+checked;
  const feed={...source([sample]),checkedAt:new Date(now+120000).toISOString()};
  const entry=createQuotaReader()({providers:[first],sources:[feed]},now+120000)[1];
  assert.equal(entry.account.checked,checked);
  assert.equal(historical(entry.account,now+239999),false);
  assert.equal(historical(entry.account,now+240000),true);
  assert.equal(balance(entry.week,now+899999),58);
  assert.equal(balance(entry.week,now+900000),null);
});

test("failed polls retain an identified sample only until reset and never carry it to a new login or environment",()=>{
  const now=Date.UTC(2026,11,5,5), stamp=new Date(now).toISOString();
  const sample=pool(first,100);
  sample.label+=" · 读取于 "+stamp;
  sample.windows[1].resetsAt=new Date(now+60000).toISOString();
  const login=(email)=>({...first,auth:{status:"authenticated",email}});
  const snapshot=(email,feed,environment="local")=>({environment,providers:[login(email)],sources:[feed]});
  const feed=source([sample]), failed={...source([]),error:"timeout"};
  const reader=createQuotaReader();
  reader(snapshot("a",feed),now);
  const restored=reader(snapshot("a",failed),now+1000)[1];
  assert.equal(balance(restored.week,now+1000),0);
  assert.equal(historical(restored.account,now+1000),true);
  assert.equal(balance(restored.week,now+60000),null);
  assert.equal(balance(reader(snapshot("b",feed),now+1000)[1].week,now),null);
  assert.equal(balance(reader(snapshot("b",failed),now+2000)[1].week,now),null);
  sample.label=first.displayName+" · Gemini · 读取于 "+new Date(now+3000).toISOString();
  assert.equal(balance(reader(snapshot("b",feed),now+3000)[1].week,now+3000),0);
  assert.equal(balance(reader(snapshot("b",failed),now+4000)[1].week,now+4000),0);
  assert.equal(balance(reader(snapshot("b",failed,"other"),now+5000)[1].week,now),null);
});

test("native Codex history expires and sign-out removes it",()=>{
  const now=Date.UTC(2026,11,5,5), reader=createQuotaReader();
  const read=(auth,limits)=>reader({providers:[{...codex,auth,usageLimits:limits}]},now)[0];
  const auth={status:"authenticated",profileId:"p"};
  const limits={checkedAt:new Date(now).toISOString(),windows:[win("weekly",14)]};
  read(auth,limits);
  const entry=read(auth,{unavailable:true});
  assert.equal(balance(entry.week,now),86);
  assert.equal(balance(entry.week,now+900000),null);
  assert.equal(balance(read({status:"unauthenticated"},limits).week,now),null);
  assert.equal(balance(read(auth,{unavailable:true}).week,now),null);
});

test("each configured Gemini has a fixed independent ring through active model, provider and source reordering",()=>{
  const expected=[["codex","Codex",92],["gemini/antigravity","Gemini 1",0],["gemini/antigravity_2","Gemini 2",95]];
  assert.deepEqual(values(state),expected);
  assert.deepEqual(values({...state,active:"codex",model:"o",providers:[second,codex,first],sources:[source([shared,pool(second,5),pool(first,100)])]}),expected);
});
test("missing or exhausted Gemini quotas stay in the appropriate slot",()=>{
  const rings=readQuotas({...state,sources:[source([pool(first,100),shared])]});
  assert.deepEqual(rings.map(e=>balance(e.week)),[92,0,null]);
  assert.equal(rings[2].account.name,"Antigravity2");
  const onlySecond=values({...state,providers:[second,{...first,enabled:false},codex]});
  assert.deepEqual(onlySecond,[["codex","Codex",92],["gemini/antigravity_2","Gemini 2",95]]);
});
test("an unidentified legacy pool is never copied into both accounts and 3p windows are excluded",()=>{
  const mixed={providerInstanceId:first.instanceId,id:"mixed",label:"account",windows:[win("weekly",99,{id:"3p-weekly"}),win("weekly",41,{id:"gemini-weekly"})]};
  const unknown={id:"gemini-antigravity-cli",label:"Gemini",windows:[win("weekly",70,{id:"gemini-weekly"})]};
  const rings=readQuotas({...state,sources:[source([mixed,unknown,shared])]});
  assert.deepEqual(rings.map(e=>balance(e.week)),[92,59,null]);
  assert.equal(rings[1].account.windows.length,1);
  const legacy={...pool(second,61),providerInstanceId:undefined};
  assert.deepEqual(values({...state,sources:[source([legacy])]}).map(r=>r[2]),[92,null,39]);
});
test("repeated readings create one Gemini slot per provider and a failed refresh is marked",()=>{
  const duplicate=source([pool(second,33)]), latest=source([pool(second,20)]);
  duplicate.checkedAt="2026-12-03T03:00:00Z"; latest.checkedAt="2026-12-03T04:00:00Z";latest.error="unavailable";
  const rings=readQuotas({...state,sources:[latest,duplicate]});
  assert.equal(rings.length,3);assert.equal(balance(rings[2].week),80);assert.equal(rings[2].account.stale,true);
});
test("Codex session-only limits, expired windows, exact zero and partial units keep their meaning",()=>{
  const rings=readQuotas({providers:[provider("codex","c",{usageLimits:{windows:[win("session",47),win("weekly",NaN)]}})]});
  assert.equal(balance(rings[0].week),null);
  const account={windows:[{kind:"weekly",remaining:11,modelIds:["a"]}]};
  assert.equal(balance(weekly(account,"a")),11);assert.equal(balance(weekly(account,"b")),null);
  assert.equal(balance({...account.windows[0],reset:"2025-01-01T00:00:00Z"},Date.UTC(2025,1)),null);
  assert.deepEqual([percent(null),percent(0),percent(100),percent(99.99),detailedPercent(68.893)],["—","0","100",">99","68.9%"]);
});
