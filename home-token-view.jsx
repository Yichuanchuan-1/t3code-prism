import {usageView, projectView, startOf, bookEquivalent, compact, count, chartLine, inputTokens} from "./home-tokens.mjs";
import {createQuotaReader, historical, balance, detailedPercent, resetTime} from "./quotas.mjs";
import upstream from "./vendor/home-studio.css";
import style from "./home-token.css";

const css=upstream+"\n"+style;
const providerNames={codex:"Codex",claude:"Claude",antigravity:"Antigravity",pi:"Pi",cursor:"Cursor",opencode:"OpenCode",grok:"Grok",muse:"Muse"};
function Stat({id,label,value,exact,sub}) {
  return <div className="ag-cs-home-stat" data-stat={id}><span className="ag-cs-home-stat-label">{label}</span>
    <span className="ag-cs-home-stat-value" title={exact??value}>{value}</span>
    {sub&&<span className="ag-cs-home-stat-sub">{sub}</span>}</div>;
}
function Totals({data}) {
  const t=data.totals, local=data.local?"仅本地":"当前环境";
  return <div className="ag-cs-home-stats">
    <Stat id="sessions" label="会话数" value={data.sessions==null?"—":count(data.sessions)} exact={data.local?"所选时段有活动的已保存会话":"T3 用量来源在所选时段记录的会话"}/>
    <Stat id="messages" label={data.messageLabel} value={count(data.messages)} exact={data.local?"所选会话中的用户和助手消息":"服务商记录的用量事件"}/>
    <Stat id="tokens" label="Token 总量" value={data.known?compact(t.totalTokens):"—"} exact={data.known?count(t.totalTokens):"暂无轮次用量读数"} sub={local}/>
    <Stat id="days" label="活跃天数" value={String(data.activeDays)}/>
    <Stat id="cache" label="缓存命中率" value={data.cacheInput?(t.cachedInputTokens/data.cacheInput*100).toFixed(1)+"%":"—"}
      exact={"缓存读取 "+count(t.cachedInputTokens)+" / 有缓存统计的输入 "+count(data.cacheInput)} sub={local}/>
    <Stat id="model" label="最常用模型" value={data.frequent??"—"} exact={data.frequent?(data.frequent+" · "+(data.local?"按轮次数":"按用量记录数")):undefined}/>
  </div>;
}
function Heat({data,today}) {
  const [index,setIndex]=Z.useState(null),[pinned,setPinned]=Z.useState(null),ref=Z.useRef(null);
  const last=data.cells.length-1, shown=index??pinned, cell=shown==null?null:data.cells[shown];
  const indexOf=e=>{const b=e.target.closest?.("[data-cell]");return b?Number(b.dataset.cell):null};
  function keys(e){
    const i=indexOf(e); if(i===null)return;
    const offsets={ArrowLeft:-7,ArrowRight:7,ArrowUp:-1,ArrowDown:1,Home:-last,End:last};
    if(e.key==="Escape"){setPinned(null);setIndex(null);return}
    if(!(e.key in offsets))return;
    e.preventDefault();const target=Math.max(0,Math.min(last,i+offsets[e.key]));
    ref.current.querySelector('[data-cell="'+target+'"]')?.focus();
  }
  const node=cell&&ref.current?.children[shown];
  const caption=cell?cell.date+" · "+(cell.date<data.start?"统计范围外":data.unreportedDays?.has(cell.date)?"缺少用量读数":count(cell.tokens)+" Token"):"";
  return <div className="t3p-heat-block">
    <div className="ag-cs-home-heat" ref={ref} role="group" aria-label="每日 Token 热力图" onKeyDown={keys}
      onFocus={e=>setIndex(indexOf(e))} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setIndex(null)}}
      onPointerOver={e=>setIndex(indexOf(e))} onPointerLeave={()=>setIndex(null)}>
      {data.cells.map((c,i)=><button key={c.date} type="button" className="ag-cs-home-heat-cell" data-cell={i} data-date={c.date}
        data-level={c.level} data-outside={c.date<data.start||undefined} data-today={c.date===today||undefined}
        aria-pressed={pinned===i} tabIndex={i===(index??pinned??last)?0:-1}
        aria-label={c.date+"，"+(c.date<data.start?"统计范围外":data.unreportedDays?.has(c.date)?"缺少用量读数":count(c.tokens)+" Token")} onClick={()=>setPinned(pinned===i?null:i)}/>)}
    </div>
    {cell&&node&&<output className="t3p-ledger-reading" style={{left:Math.max(0,Math.min(ref.current.clientWidth-170,node.offsetLeft-50)),top:node.offsetTop-26}}>{caption}</output>}
  </div>;
}

function Models({data,providers}) {
  const [more,setMore]=Z.useState(false);
  const id=Z.useId().replace(/[^a-z0-9]/gi,"");
  const {series,models}=data;
  const seen=new Set(),repeats=new Set();
  for(const m of models){if(seen.has(m.model))repeats.add(m.model);seen.add(m.model)}
  const chart=chartLine(series.map(d=>d.total));
  return <>
    {chart&&<div className="t3p-trend">
      <div className="t3p-heat-caption"><span>每日模型用量</span><span>{series.length} 天</span></div>
      <div className="ag-cs-home-chart-plot">
        <div className="ag-cs-home-chart-bars">{series.map(d=><div key={d.date} className="ag-cs-home-chart-col"
          title={d.date+" · "+count(d.total)+" Token"} style={{height:(d.total/chart.top*100)+"%"}}>
          {d.segments.map(seg=><i key={seg.key} className="ag-cs-home-chart-seg"
             style={{background:seg.color,height:(seg.value/d.total*100)+"%"}}/>)}</div>)}</div>
        <svg aria-hidden="true" className="ag-cs-home-chart-svg" viewBox="0 0 1000 160" preserveAspectRatio="none">
          <defs><linearGradient id={"t3p-tok-"+id} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".21"/><stop offset="100%" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
          {[0,40,80,120].map(y=><line key={y} className="ag-cs-home-chart-grid" x1="0" x2="1000" y1={y} y2={y} vectorEffect="non-scaling-stroke"/>)}
          <path d={chart.path+" L"+((series.length-.5)*1000/series.length)+" 160 L"+(500/series.length)+" 160 Z"} fill={"url(#t3p-tok-"+id+")"}/>
          <path d={chart.path} fill="none" className="ag-cs-home-chart-line" vectorEffect="non-scaling-stroke"/>
        </svg>
      </div>
      <div className="t3p-chart-labels"><span>{series[0].date.slice(5)}</span><span>{series.at(-1).date.slice(5)}</span></div>
    </div>}
    {models.length?<div className="t3p-model-scroll"><table className="t3p-model-table"><thead><tr><th>模型</th><th>输入</th><th>输出</th><th>占比</th></tr></thead>
      <tbody>{(more?models:models.slice(0,6)).map(m=><tr key={m.provider+"/"+m.model}><th scope="row" title={(providerNames[m.provider]??m.provider)+" · "+m.model}>
        <i style={{background:data.colours.get(JSON.stringify([m.provider,m.model]))}}/>{m.model}
        {repeats.has(m.model)&&<small> · {providers?.find(p=>p.instanceId===m.provider)?.displayName??providerNames[m.provider]??m.provider}</small>}</th>
        <td title={m.reported===0?"缺少用量读数":count(inputTokens(m.tokens))}>{m.reported===0?"—":compact(inputTokens(m.tokens))}</td>
        <td title={m.reported===0?"缺少用量读数":count(m.tokens.outputTokens)}>{m.reported===0?"—":compact(m.tokens.outputTokens)}</td>
        <td>{m.reported===0?"—":(m.tokenShare*100).toFixed(1)+"%"}</td></tr>)}</tbody></table>
      {models.length>6&&<button className="t3p-show-models" type="button" onClick={()=>setMore(!more)}>{more?"收起":"查看其余 "+(models.length-6)+" 个模型"}</button>}
    </div>:<p className="t3p-token-note">这段时间没有已记录的模型用量。</p>}
  </>;
}
function watchSize(update) {
  const query=matchMedia("(max-height:714px), (max-width:600px)");
  query.addEventListener("change",update);return ()=>query.removeEventListener("change",update);
}
const compactSize=()=>matchMedia("(max-height:714px), (max-width:600px)").matches;

function QuotaPage({quota}) {
  const [tick,setNow]=Z.useState(Date.now);
  const now=Date.now();
  const reader=Z.useMemo(()=>createQuotaReader(),[]);
  const entries=Z.useMemo(()=>reader(quota??{}),[reader,quota]);
  Z.useEffect(()=>{
    const resets=entries.flatMap(e=>e.accounts.flatMap(a=>[a.freshUntil,...a.windows.flatMap(w=>[Date.parse(w.reset),w.validUntil])])).filter(t=>t>Date.now());
    if(!resets.length)return;
    const timer=setTimeout(()=>setNow(Date.now()),Math.min(2147480000,Math.max(50,Math.min(...resets)-Date.now()+25)));
    return ()=>clearTimeout(timer);
  },[entries,tick]);
  return <div className="t3p-studio-quotas">{entries.map(e=>{
    const value=balance(e.week,now);
    return <article key={e.key} data-key={e.key} data-tone={e.tone}><div><strong>{e.name}</strong><b>{value==null?"—":detailedPercent(value)}</b></div>
      <div className="t3p-studio-meter" aria-hidden="true"><i style={{width:(value??0)+"%"}}/></div>
      <small>{value==null?e.account?.notice||"暂无有效的周额度读数":historical(e.account,now)?"上次读取 "+resetTime(e.account.checked):"每周剩余额度"}{value!=null&&e.week?.reset?" · "+resetTime(e.week.reset)+" 重置":""}</small>
    </article>;
  })}</div>;
}

export function TokenHome({summary,environmentId,today,aggregate,error,canRead,onRefresh,refreshing,onWindowChange,quota,quotaLink}) {
  const [range,setRange]=Z.useState("all"),[tab,setTab]=Z.useState("overview"),[expanded,setExpanded]=Z.useState(false),[selection,setSelection]=Z.useState("all");
  const small=Z.useSyncExternalStore(watchSize,compactSize,()=>false),open=!small||expanded,bodyId=Z.useId();
  const studio=summary?.prismStudio;
  const scope=!studio?"environment":selection.startsWith("id/")&&!studio.projects.some(p=>"id/"+p.id===selection)?"all":selection;
  const local=scope!=="environment", calendar=local&&studio?studio.day:today;
  Z.useEffect(()=>{if(summary)onWindowChange?.(startOf(local?"all":range,today))},[summary,local,range,today,onWindowChange]);
  const data=Z.useMemo(()=>!summary?null:local?projectView(studio,scope==="all"?null:scope.slice(3),range,tab==="models"):
    usageView(summary,environmentId,range,today,aggregate,tab==="models"),[summary,studio,local,scope,environmentId,range,today,aggregate,tab]);
  const windowReady=local||summary?.sinceDay===startOf(range,today);
  const usable=canRead && data?.supported && windowReady && (local||summary.sources.some(s=>s.status==="ok"||s.status==="partial"));
  const unavailable=!canRead?"当前连接没有查看用量的权限。":error&&!data?"暂时无法读取 T3 用量。":
    data&&!data.supported?"当前环境的用量格式暂不兼容。":data&&windowReady&&!usable&&!data.refreshing?"当前环境还没有可读取的用量记录。":null;
  const book=data?.known?bookEquivalent(data.totals.totalTokens):null;
  return <div className="chat-composer-lane t3p-token-seat"><style>{css}</style><div className="t3p-studio-column"><div className="t3p-studio-inner">
    {!small&&<h2 className="t3p-studio-greeting"><i aria-hidden="true"/><span><span lang="zh-CN">接下来做什么，</span>Chuan?</span></h2>}
    <section className="ag-cs-home-panel t3p-token-panel" aria-label="Token 消耗记录">
    {small&&<button type="button" className="t3p-token-fold" aria-expanded={open} aria-controls={bodyId}
      onClick={()=>setExpanded(!expanded)}><b>Token 消耗记录</b><span>{usable?compact(data.totals.totalTokens):"—"} <i aria-hidden="true">{open?"⌃":"⌄"}</i></span></button>}
    {open&&<div className="t3p-token-body" id={bodyId}>
      <div className="ag-cs-home-panel-head"><div className="ag-cs-home-tabs" role="group" aria-label="用量视图">
        {Object.entries({overview:"概览",models:"模型",quotas:"模型配额"}).map(([key,label])=>
          key==="quotas"&&quotaLink ? <Z.Fragment key={key}>{quotaLink}</Z.Fragment> :
          <button type="button" key={key} className="ag-cs-home-tab" data-active={tab===key?"":undefined}
            aria-pressed={tab===key} onClick={()=>setTab(key)}>{label}</button>)}</div>
        {tab!=="quotas"&&<><select className="t3p-studio-select" aria-label="统计项目" value={scope} onChange={e=>setSelection(e.target.value)}>
          {studio&&<><option value="all">全部项目</option>{studio.projects.map(p=><option key={p.id} value={"id/"+p.id}>{p.title}</option>)}</>}
          <option value="environment">整个环境</option></select>
        <div className="ag-cs-home-ranges" role="group" aria-label="统计时段">
        {Object.entries({all:"全部","30d":"30 天","7d":"7 天"}).map(([key,label])=><button key={key} type="button" className="ag-cs-home-range"
          data-active={range===key?"":undefined} aria-pressed={range===key} onClick={()=>setRange(key)}>{label}</button>)}</div></>}</div>
      {tab==="quotas"?<QuotaPage quota={quota}/>:usable?(tab==="overview"?<><Totals data={data}/><Heat key={scope+range+calendar} data={data} today={calendar}/>
        <p className="ag-cs-home-fun" title={book?.hint}>{book?.text??(data.known?"这段时间还没有记录到 Token 消耗。":"这些轮次暂时没有可用的 Token 读数。")}</p></>:<Models key={scope+range} data={data} providers={quota?.providers}/>)
        :<p role="status" className="t3p-token-note">{unavailable||"正在读取 T3 用量…"}</p>}
      <footer className="t3p-token-foot"><span title={local?data?.coverage:"来自 T3 原生用量页的提供商记录"}>
        {tab==="quotas"?"各接入独立统计周额度":local?"仅统计此环境已保存的 T3 会话"+(data?.partial?" · 部分轮次缺少完整用量":""):
          data?.partial?"T3 用量来源 · 部分记录不完整":"T3 用量来源（含其他客户端）"}</span>
        {canRead&&tab!=="quotas"&&<button type="button" disabled={refreshing} aria-label="刷新 Token 用量" title="刷新用量" onClick={onRefresh}>↻</button>}</footer>
    </div>}
  </section></div></div></div>;
}
