import usageCore from "./vendor/usage-core.cjs";

export function localDay(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
}
export function offsetDay(key, count) {
  const day = new Date(key+"T12:00:00Z");
  day.setUTCDate(day.getUTCDate()+count);
  return day.toISOString().slice(0,10);
}
export const compact = n => n>=1e9 ? (n/1e9).toFixed(3)+"B" : usageCore.formatCompactTokens(n);
export const count = n => Number(n).toLocaleString("zh-CN");
export const inputTokens = totals => totals.uncachedInputTokens + totals.cachedInputTokens + totals.cacheCreationTokens;
export const startOf = (range,today) => range === "all" ? "1970-01-01" : offsetDay(today,range==="7d"?-6:-29);
const book=usageCore.HOME_BOOKS.find(b=>b.key==="redchamber");
export function bookEquivalent(total) {
  if (!total) return null;
  const amount=total/book.tokens;
  const quantity=amount<0.1?"不到 0.1":amount<1?amount.toFixed(1):count(Math.round(amount));
  return {text:"你的 Token 用量相当于 "+quantity+" 本"+usageCore.homeBookTitle(book,"zh-CN")+"。",
          hint:"Prism 按每本 "+count(book.tokens)+" Token 估算"};
}

export function usageView(summary, environmentId, range, today, aggregate, withTrend) {
  const start = range === "all" ? summary.sinceDay : offsetDay(today,range==="7d"?-6:-29);
  const buckets = summary.buckets.filter(b => b.day >= start && b.day <= today);
  const rollup = data => aggregate([{environmentId, label:environmentId, summary:{...summary,buckets:data}}],6);
  const totals = rollup(buckets);
  const models = [...totals.models].sort((a,b) => b.totalTokens-a.totalTokens || a.model.localeCompare(b.model));
  const colours=assignColors(summary.buckets);
  const days = new Map(totals.daily.map(d => [d.day,d.totalTokens]));
  const cells = usageCore.homeHeatGrid(Object.fromEntries(days),new Date(today+"T12:00:00")).cells;
  const series = [];
  if (withTrend) {
    const duration = range === "7d" ? 7 : 30;
    for (let i=duration-1;i>=0;i--) {
      const date=offsetDay(today,-i);
      series.push({date,total:days.get(date)??0,segments:[]});
    }
    const byDate=new Map(series.map(d=>[d.date,d]));
    const byModel=new Map();
    for (const b of buckets) if (byDate.has(b.day)) {
      const key=JSON.stringify([b.provider,b.model]);
      if (!byModel.has(key)) byModel.set(key,[]);
      byModel.get(key).push(b);
    }
    for (const model of models) {
      const key=JSON.stringify([model.provider,model.model]);
      const entries=byModel.get(key);
      if (!entries) continue;
      for (const d of rollup(entries).daily) if (d.totalTokens>0)
        byDate.get(d.day)?.segments.push({key,value:d.totalTokens,model:model.model,color:colours.get(key)});
    }
  }
  const frequent=frequentModel(models);
  return {totals,models,colours,cells,series,activeDays:totals.daily.filter(d=>d.totalTokens>0).length,start,
    sessions:summary.sinceDay===start || range==="all"?totals.sessions:null, messages:totals.records, messageLabel:"用量记录数",
    frequent, known:totals.records>0, cacheInput:inputTokens(totals), local:false,
    partial:summary.sources.some(s=>["failed","partial"].includes(s.status)),refreshing:summary.sources.some(s=>s.refreshing),
    supported:summary.contractVersion>=4 && summary.contractVersion<=6};
}

function frequentModel(models) {
  const all=new Map();
  for(const m of models)all.set(m.model,(all.get(m.model)??0)+m.records);
  return [...all].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0]?.[0];
}

export function projectView(studio, projectId, range, withTrend) {
  const today=studio.day, start=startOf(range,today);
  const belongs=r=>projectId==null||r.project===projectId;
  const visible=r=>belongs(r)&&r.day>=start&&r.day<=today;
  const scoped=studio.usage.filter(belongs), rows=scoped.filter(visible), activity=studio.activity.filter(visible);
  const colours=assignColors(studio.usage), byModel=new Map(),daily=new Map(),reportedByDay=new Map(),segments=new Map();
  let input=0,output=0,cached=0,cacheInput=0,calls=0,reported=0,complete=0;
  for(const r of rows) {
    const key=JSON.stringify([r.provider,r.model]), total=r.input+r.output;
    const model=byModel.get(key)??{provider:r.provider,model:r.model,totalTokens:0,records:0,reported:0,
      tokens:{uncachedInputTokens:0,cachedInputTokens:0,cacheCreationTokens:0,outputTokens:0}};
    model.records+=r.turns;model.reported+=r.reported;model.totalTokens+=total;
    model.tokens.uncachedInputTokens+=r.input-r.cached;model.tokens.cachedInputTokens+=r.cached;model.tokens.outputTokens+=r.output;
    byModel.set(key,model);
    input+=r.input;output+=r.output;cached+=r.cached;cacheInput+=r.cacheInput;
    calls+=r.turns;reported+=r.reported;complete+=r.complete;
    daily.set(r.day,(daily.get(r.day)??0)+total);
    reportedByDay.set(r.day,(reportedByDay.get(r.day)??0)+r.reported);
    if(withTrend&&total) {
      const list=segments.get(r.day)??[];
      const segment=list.find(s=>s.key===key);
      if(segment)segment.value+=total;
      else list.push({key,value:total,model:r.model,color:colours.get(key)});
      segments.set(r.day,list);
    }
  }
  const total=input+output, models=[...byModel.values()].sort((a,b)=>b.totalTokens-a.totalTokens||a.model.localeCompare(b.model));
  for(const model of models)model.tokenShare=total?model.totalTokens/total:0;
  const frequent=frequentModel(models);
  const duration=range==="7d"?7:30;
  const series=withTrend?Array.from({length:duration},(_,i)=>{
    const date=offsetDay(today,i-duration+1);
    return {date,total:daily.get(date)??0,segments:segments.get(date)??[]};
  }):[];
  return {local:true,supported:true,partial:complete<calls,known:reported>0||calls===0,cacheInput,
    totals:{totalTokens:total,cachedInputTokens:cached,outputTokens:output,uncachedInputTokens:input-cached,cacheCreationTokens:0},
    sessions:activity.reduce((n,r)=>n+r.sessions,0),messages:activity.reduce((n,r)=>n+r.messages,0),messageLabel:"消息数",
    activeDays:new Set(activity.map(r=>r.day)).size,frequent,models,colours,series,start,
    unreportedDays:new Set([...reportedByDay].filter(([,reported])=>!reported).map(([day])=>day)),
    cells:usageCore.homeHeatGrid(Object.fromEntries(daily),new Date(today+"T12:00:00")).cells,
    coverage:count(complete)+" / "+count(calls)+" 个轮次有完整的 Token 读数"};
}

const swatches=["#90b2e4","#b5a7e0","#78bda8","#d7ab7c","#a4b57e","#ce94ab","#86b9c8","#a892c8","#c38d71","#83a3c1","#bba56c","#e4afbb"];
function assignColors(buckets) {
  const keys=[...new Set(buckets.map(b=>JSON.stringify([b.provider,b.model])))].sort();
  const colours=new Map(),taken=new Set();
  for (const key of keys) {
    let hash=17;
    for (const ch of key) hash=(hash*31+ch.charCodeAt(0))>>>0;
    let i=hash%swatches.length;
    if (taken.size<swatches.length) while(taken.has(i)) i=(i+1)%swatches.length;
    taken.add(i);colours.set(key,swatches[i]);
  }
  return colours;
}

// Curvature and bounded control points follow the model chart in Obsidian Prism's
// home-studio-panel.js. The resulting line tracks the totals of the stacked bars.
export function chartLine(values) {
  const peak=Math.max(0,...values);
  if (!peak) return null;
  const top=usageCore.axisMax(peak), n=values.length, fmt=v=>v.toFixed(1);
  const points=values.map((v,i)=>[(i+.5)*1000/n,Math.max(2,160-v/top*160)]);
  let path="M"+fmt(points[0][0])+" "+fmt(points[0][1]);
  for(let i=0;i<n-1;i++){
    const a=points[Math.max(0,i-1)],b=points[i],c=points[i+1],d=points[Math.min(n-1,i+2)];
    const clamp=v=>Math.min(Math.max(b[1],c[1]),Math.max(Math.min(b[1],c[1]),v));
    path+=` C${fmt(b[0]+(c[0]-a[0])/6)} ${fmt(clamp(b[1]+(c[1]-a[1])/6))} ${fmt(c[0]-(d[0]-b[0])/6)} ${fmt(clamp(c[1]-(d[1]-b[1])/6))} ${fmt(c[0])} ${fmt(c[1])}`;
  }
  return {path,top,peakIndex:values.indexOf(peak)};
}
