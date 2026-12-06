// Render only on the native draft/home route, with T3's own diagnostics permission,
// usage atom, model filter and aggregation from its Usage page.
function t3PrismWatchHomeTheme(update) {
  const observer=new MutationObserver(update);
  observer.observe(document.documentElement,{attributes:true,attributeFilter:["data-theme-id"]});
  return ()=>observer.disconnect();
}
function t3PrismHomeTheme(){return document.documentElement.dataset.themeId==="prism-glass"}
function t3PrismToday(){
  const d=new Date();
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
}
function T3PrismTokenGate(props) {
  const {environment}=props;
  const enabled=Z.useSyncExternalStore(t3PrismWatchHomeTheme,t3PrismHomeTheme,()=>false);
  return enabled&&environment?Z.createElement(T3PrismTokenBoundary,{key:environment},Z.createElement(T3PrismTokenQuery,props)):null;
}
class T3PrismTokenBoundary extends Z.Component {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?null:this.props.children}
}
function T3PrismTokenQuery({environment,providers,sources,active,model}) {
  const permitted=ls(environment,"diagnostics:read");
  const projectsPermitted=ls(environment,"orchestration:read");
  const [sinceDay,setSinceDay]=Z.useState("1970-01-01");
  const filter=V(Fp.usageModelFilterAtom(environment));
  const [today,setToday]=Z.useState(t3PrismToday);
  Z.useEffect(()=>{
    const midnight=new Date();midnight.setHours(24,0,0,30);
    const sync=()=>setToday(t3PrismToday());
    const timer=setTimeout(sync,Math.max(100,midnight-Date.now()));
    document.addEventListener("visibilitychange",sync);
    return ()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",sync)};
  },[today]);
  const atom=Z.useMemo(()=>permitted?Fp.usageSummary({environmentId:environment,input:{sinceDay,
    untilDay:today,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC",resolution:"day",
    ...(projectsPermitted?{prismStudio:true}:{}),...(filter===undefined?{}:{modelFilter:filter})}}):null,
    [permitted,projectsPermitted,environment,filter,today,sinceDay]);
  const query=Bm(atom);
  Z.useEffect(()=>{
    if(!query.data?.sources.some(s=>s.refreshing)||query.isPending||!permitted)return;
    const timer=setTimeout(()=>{if(document.visibilityState==="visible")query.refresh()},10_000);
    return ()=>clearTimeout(timer);
  },[query.data,query.isPending,query.refresh,permitted]);
  return Z.createElement(T3PrismTokenUI.TokenHome,{summary:query.data,environmentId:environment,today,aggregate:t3PrismAggregateUsage,
    error:query.error,canRead:permitted,onRefresh:query.refresh,refreshing:query.isPending,onWindowChange:setSinceDay,
    quota:{environment,providers,sources,active,model}});
}
