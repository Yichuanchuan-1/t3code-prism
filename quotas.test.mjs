import test from "node:test";
import assert from "node:assert/strict";
import {readQuotas, weekly, balance, percent, detailedPercent} from "./quotas.mjs";

const win=(kind,usedPercent,extra={})=>({kind,id:kind,label:kind,usedPercent,...extra});
const provider=(driver,instanceId,options={})=>({driver,instanceId,displayName:instanceId,enabled:true,...options});
const first=provider("antigravity","antigravity",{displayName:"Antigravity1"});
const second=provider("antigravity","antigravity_2",{displayName:"Antigravity2"});
const codex=provider("codex","codex",{usageLimits:{windows:[win("weekly",8)]}});
const pool=(account,used)=>({providerInstanceId:account.instanceId,id:account.instanceId+"-gemini-antigravity-cli",
  label:account.displayName+" · Gemini",windows:[win("session",7,{id:"gemini-5h"}),win("weekly",used,{id:"gemini-weekly"})]});
const shared={providerInstanceId:second.instanceId,id:"second-claude-gpt-antigravity-cli",label:"Claude / GPT",windows:[win("weekly",0,{id:"3p-weekly"})]};
const source=quotaAccounts=>({id:"gemini-antigravity-cli",kind:"http",quotaAccounts});
const state={providers:[codex,first,second],sources:[source([pool(first,100),pool(second,5),shared])],active:"antigravity_2",model:"gemini"};
const values=state=>readQuotas(state).map(e=>[e.key,e.name,balance(e.week)]);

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