// Embedded beside T3 0.1.13 ChatHeader. Z is this bundle's existing React import.
const t3PrismContext=Z.createContext(null);
function T3PrismScope(p) {
  const value=Z.useMemo(()=>({environment:p.environment,active:p.active,model:p.model,providers:p.providers,sources:p.sources,
    draft:p.draft,thread:p.thread,working:p.working,hasError:p.hasError}),
    [p.environment,p.active,p.model,p.providers,p.sources,p.draft,p.thread,p.working,p.hasError]);
  return Z.createElement(t3PrismContext.Provider,{value},p.children);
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
