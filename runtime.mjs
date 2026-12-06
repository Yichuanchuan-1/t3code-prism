import style from "./prism.css";
import picker from "./model-picker.css";
import slider from "./vendor/effort-slider.css";
export {mountCodexEffortSlider} from "./vendor/effort-slider.mjs";
import {mountQuotas} from "./quota-view.mjs";
import {acquireConversationLight} from "./conversation-light.mjs";

let users=0, stylesheet, styleTimer;
function acquireStyle() {
  clearTimeout(styleTimer);users++;
  if(!stylesheet){stylesheet=document.createElement("style");stylesheet.dataset.t3PrismStyle="";stylesheet.textContent=[style,slider,picker].join("\n");document.head.append(stylesheet);}
  return ()=>{
    if(--users)return;
    const cleanup=()=>{if(!users){stylesheet?.remove();stylesheet=null}};
    if(document.documentElement.dataset.themeId!=="prism-glass")cleanup();
    else styleTimer=setTimeout(cleanup,450);
  };
}

export function mount(slot, first) {
  const column=slot.closest("[data-chat-column]");
  if(!column) return;
  const release=acquireStyle();
  column.dataset.t3pActive="";
  let state=first, host, pane, light, frame=0, closed=false;
  const quotas=first.nativeQuotas ? null : mountQuotas(slot,state);
  const forced=matchMedia("(forced-colors: active)");
  function sync() {
    frame=0;if(closed)return;
    const nextHost=forced.matches ? null : column.querySelector('[data-slot="composer-host"]');
    const nextPane=forced.matches ? null : column.querySelector('[data-workspace-area="conversation"]');
    host=nextHost;
    pane=nextPane;
    if(!pane){light?.release();light=null}
    else if(light)light.update(pane,state,host);
    else light=acquireConversationLight(column,pane,state,host);
  }
  const schedule=()=>{if(!frame && !closed)frame=requestAnimationFrame(sync);};
  const observer=new MutationObserver(()=>{
    if(forced.matches)return;
    if(!pane?.isConnected || (host ? !host.isConnected : column.querySelector('[data-slot="composer-host"]')))schedule();
  });
  observer.observe(column,{childList:true,subtree:true});
  forced.addEventListener("change",schedule);sync();
  return {
    update(next){
      if(next.environment!==state.environment||next.active!==state.active||next.model!==state.model||
        next.providers!==state.providers||next.sources!==state.sources) quotas?.update(next);
      const layoutChanged=state.draft!==next.draft || state.thread!==next.thread;
      state=next;if(layoutChanged){cancelAnimationFrame(frame);sync()}else if(pane&&light)light.update(pane,next,host);
    },
    destroy(){closed=true;observer.disconnect();forced.removeEventListener("change",schedule);cancelAnimationFrame(frame);light?.release();quotas?.destroy();delete column.dataset.t3pActive;release();},
  };
}
