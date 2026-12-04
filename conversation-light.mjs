import "./vendor/ripple-worker.js";
import {homeLight,composerOptics} from "./optics.mjs";
import {createDockLight} from "./conversation-dock.mjs";

// T3 remounts the pane and header on navigation. Reuse the composer rig and draft artwork within each layout slot.
const slots = new Map();
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
function layer(name, parent) {
  const el=document.createElement("div");
  el.className=name;
  parent?.append(el);
  return el;
}

function createScene() {
  const bed=layer("t3p-light-bed");
  bed.setAttribute("aria-hidden","true");
  const scene={pane:null,state:null,onPress:null};
  const home=homeLight(layer("t3p-home-plate",bed),scene);
  const dock=createDockLight();
  let composer, releaseTimer, releaseIdle;
  function cancelReclaim() {
    clearTimeout(releaseTimer);
    if(releaseIdle!==undefined){cancelIdleCallback(releaseIdle);releaseIdle=undefined}
  }
  function refreshHome() {
    if(scene.state?.draft && scene.pane?.isConnected)home.refresh();
  }
  const appearance=new MutationObserver(refreshHome);
  appearance.observe(document.documentElement,{attributes:true,attributeFilter:["class"]});
  reduce.addEventListener("change",refreshHome);
  scene.onPress=x=>composer?.ripple(x);
  scene.attach=(pane,state,host)=>{
    const old=scene.state, moved=pane!==scene.pane;
    if(moved && scene.pane)delete scene.pane.dataset.t3pHome;
    scene.state=state;scene.pane=pane;
    dock.attach(host,state);
    if(host){
      if(!composer)composer=composerOptics(host,state);
      else {
        composer.attach(host);
        if(!old || old.thread!==state.thread || old.environment!==state.environment || old.draft!==state.draft ||
           old.active!==state.active || old.model!==state.model || old.working!==state.working || old.hasError!==state.hasError)
          composer.update(state);
      }
    }else if(composer){composer.dispose();composer=null}
    pane.toggleAttribute("data-t3p-home",!!state.draft);
    if(state.draft){
      if(moved || !old?.draft){
        cancelReclaim();
        pane.prepend(bed);
        home.show();
      }
    }else if(old?.draft){
      // Disconnect the full-page field before the first message is presented.
      bed.remove();home.park(true);
      releaseTimer=setTimeout(()=>{
        releaseIdle=requestIdleCallback(()=>{if(!scene.state?.draft)home.reclaim()},{timeout:2500});
      },4000);
    }
  };
  scene.dispose=()=>{
    cancelReclaim();appearance.disconnect();reduce.removeEventListener("change",refreshHome);
    dock.dispose();composer?.dispose();home.dispose();bed.remove();
    if(scene.pane)delete scene.pane.dataset.t3pHome;
    scene.pane=scene.state=scene.onPress=null;
  };
  return scene;
}

export function acquireConversationLight(column,pane,state,host) {
  const key=[...document.querySelectorAll("[data-chat-column]")].indexOf(column);
  let record=slots.get(key);
  if(!record){record={scene:createScene()};slots.set(key,record)}
  clearTimeout(record.expiry);
  const owner=Symbol();record.owner=owner;
  const update=(nextPane,nextState,nextHost)=>{if(record.owner===owner)record.scene.attach(nextPane,nextState,nextHost)};
  update(pane,state,host);
  return {update,release(){
    if(record.owner!==owner)return;
    const expire=()=>{if(record.owner===owner){record.scene.dispose();slots.delete(key)}};
    if(document.documentElement.dataset.themeId!=="prism-glass" || matchMedia("(forced-colors: active)").matches)expire();
    else record.expiry=setTimeout(expire,1800);
  }};
}

