// Embedded beside T3 0.1.13 ChatHeader. Z is this bundle's existing React import.
const t3PrismContext=Z.createContext(null);
const t3PrismProbeTimes=new Map();
const t3PrismProbeOptions={reportFailure:false,reportDefect:false};
function t3PrismNeedsProbe(p) {
  return (p.driver==="codex" || p.driver==="antigravity") && p.enabled!==false &&
    (p.status==="error" || p.status==="warning") && p.installed!==false &&
    p.auth?.status!=="unauthenticated" && !p.auth?.action;
}
function T3PrismProviderRecovery({environment, ids}) {
  const allowed=ls(environment,"orchestration:read");
  const connected=V(Zp.statusAtom(environment))==="live";
  const generation=V(Tw.sessionGenerationAtom(environment));
  const refresh=Xs(Fp.refreshProviders,t3PrismProbeOptions);
  Z.useEffect(()=>{
    if (!allowed || !connected || !t3PrismHomeTheme()) return;
    let timer;
    const schedule=()=>{
      clearTimeout(timer);
      if (document.visibilityState!=="visible" || navigator.onLine===false) return;
      timer=setTimeout(()=>{
        if (document.visibilityState!=="visible" || navigator.onLine===false || !t3PrismHomeTheme()) return;
        const now=Date.now();
        for (const [key,entry] of t3PrismProbeTimes) if (!entry.pending && now-entry.at>=60_000) t3PrismProbeTimes.delete(key);
        for (const instanceId of JSON.parse(ids)) {
          const key=JSON.stringify([environment,instanceId]);
          if (t3PrismProbeTimes.has(key)) continue;
          const entry={at:now,pending:true};
          t3PrismProbeTimes.set(key,entry);
          Promise.resolve().then(()=>refresh({environmentId:environment,input:{instanceId,refreshModels:false}}))
            .catch(()=>{}).finally(()=>{entry.at=Date.now();entry.pending=false;});
        }
      },1500);
    };
    schedule();
    window.addEventListener("online",schedule);
    window.addEventListener("focus",schedule);
    document.addEventListener("visibilitychange",schedule);
    return ()=>{clearTimeout(timer);window.removeEventListener("online",schedule);window.removeEventListener("focus",schedule);document.removeEventListener("visibilitychange",schedule);};
  },[allowed,connected,environment,generation,ids,refresh]);
  return null;
}
// The native quota header uses the same scoped command as T3's Usage page.
function t3PrismUseQuotaRefresh(environment) {
  const allowed=V(Fp.refreshProviders.permissionAtom(environment));
  const refresh=Xs(Fp.refreshProviders,t3PrismProbeOptions);
  const {connected}=Z.useContext(t3PrismContext);
  const refreshOne=Z.useCallback(instanceId=>refresh({
    environmentId:environment,input:{instanceId,limitsOnly:true,fresh:true}
  }),[environment,refresh]);
  return allowed && connected ? refreshOne : null;
}
function T3PrismScope(p) {
  const value=Z.useMemo(()=>({environment:p.environment,active:p.active,model:p.model,providers:p.providers,sources:p.sources,
    connected:p.connected,
    draft:p.draft,thread:p.thread,working:p.working,hasError:p.hasError}),
    [p.environment,p.active,p.model,p.providers,p.sources,p.connected,p.draft,p.thread,p.working,p.hasError]);
  const failed=Z.useMemo(()=>(p.providers || []).filter(t3PrismNeedsProbe).map(provider=>provider.instanceId).sort(),[p.providers]);
  const recovery=p.environment && !p.working && failed.length ? Z.createElement(T3PrismProviderRecovery,{environment:p.environment,ids:JSON.stringify(failed)}) : null;
  return Z.createElement(t3PrismContext.Provider,{value},p.children,recovery);
}
let t3PrismRuntime;
function T3PrismSlot() {
  const state=Z.useContext(t3PrismContext), ref=Z.useRef(null), current=Z.useRef(null), mounted=Z.useRef(null);
  Z.useLayoutEffect(()=>{current.current=state;mounted.current?.update(state);},[state]);
  Z.useLayoutEffect(()=>{
    const slot=ref.current;
    let epoch=0,pending=false,closed=false;
    function sync(){
      const active=document.documentElement.dataset.themeId==="prism-glass";
      if(!active){epoch++;pending=false;mounted.current?.destroy();mounted.current=null;return;}
      if(closed||pending||mounted.current||!current.current)return;
      if(t3PrismRuntime){mounted.current=t3PrismRuntime.mount(slot,current.current);return;}
      const version=++epoch;pending=true;
      import("__PRISM_MODULE__").then(mod=>{
        t3PrismRuntime=mod;
        if(closed||version!==epoch||!slot.isConnected)return;
        mounted.current=mod.mount(slot,current.current);
      }).catch(()=>{slot.hidden=true;}).finally(()=>{if(version===epoch)pending=false;});
    }
    const observer=new MutationObserver(sync);
    observer.observe(document.documentElement,{attributes:true,attributeFilter:["data-theme-id"]});sync();
    return ()=>{closed=true;epoch++;observer.disconnect();mounted.current?.destroy();mounted.current=null;};
  },[]);
  return Z.createElement("span",{ref,hidden:true,"data-t3-prism-slot":""});
}
