import rippleCore from "./vendor/ripple-core.js";
import rippleHost from "./vendor/home-ripple-host.js";
import mascotRig from "./vendor/dual-mascot-rig.js";
import prismRim from "./vendor/prism-rim-canvas.js";

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const darkTheme = () => document.documentElement.classList.contains("dark");
const setAttribute = (el, key, value) => {
  if (el.getAttribute(key) !== value) el.setAttribute(key, value);
};

function element(tag, className) {
  const el = document.createElement(tag);
  el.className = className;
  return el;
}

function modelCamp(state) {
  const provider = state.providers?.find(p => p.instanceId === state.active);
  const model = String(state.model || "").toLowerCase();
  if (model.includes("claude") || provider?.driver === "claudeAgent") return "claude";
  if (model.includes("gemini") || provider?.driver === "antigravity") return "gemini";
  return provider?.driver === "codex" ? "gpt" : "gemini";
}

export function composerOptics(host, first) {
  const controller = new AbortController();
  const signal = controller.signal;
  const shelf = element("div", "t3p-companions");
  shelf.setAttribute("role", "group");
  shelf.setAttribute("aria-label", "像素伙伴");
  const rimLayer = element("div", "t3p-rim");
  rimLayer.setAttribute("aria-hidden", "true");
  const edge = element("div", "t3p-rim-face surface-composer-card");
  const reflection = element("div", "t3p-rim-face");
  for (const layer of [edge, reflection]) layer.dataset.agCsPrismBox = "1";
  reflection.dataset.agCsPrismReflect = "bottom";
  rimLayer.append(edge, reflection);
  host.append(rimLayer, shelf);
  host.dataset.t3pLiveRim = "";
  const stage = mascotRig.mountDualMascotStage(shelf, {
    mascot: "crab", camp: modelCamp(first), streaming: !!first.working,
    hasError: !!first.hasError, reducedMotion: reducedMotion()
  });
  let live = true;
  const rim = prismRim.createPrismRimCanvasController({
    scope: rimLayer, isDestroyed: () => !live, isDarkTheme: darkTheme,
    motionReduced: reducedMotion, getMinFrameGapMs: () => 0, getAmbientIntensity: () => 1,
    canMountRealCanvas: box => rimLayer.contains(box), setAttrIfChanged: setAttribute,
    runGuardedMut: apply => apply(), onComposerRimUpdate: info => stage.setRimLight(info)
  });
  rim.mountNewBoxes();
  // Shell decorations accept no pointer events. Only the small opaque actor hit areas are draggable.
  let hostEvents;
  const clearRim = () => rim.onPointerMove({clientX:-9999,clientY:-9999});
  function bind(nextHost) {
    hostEvents?.abort();
    hostEvents = new AbortController();
    const options={signal:hostEvents.signal,passive:true};
    const column=nextHost.closest("[data-chat-column]") || nextHost;
    column.addEventListener("pointermove",event=>{
      if(event.pointerType!=="touch")rim.onPointerMove(event);
    },options);
    column.addEventListener("pointerleave",clearRim,options);
    nextHost.addEventListener("input",event=>{
      if(!event.isComposing && event.target.closest('textarea,[contenteditable="true"]'))
        stage.onUserType(typeof event.data==="string"?event.data.slice(-4):"");
    },options);
  }
  bind(host);
  for (const actor of shelf.querySelectorAll("[data-mascot-id]")) {
    const id = actor.dataset.mascotId;
    actor.setAttribute("aria-label", id === "cat" ? "逗一下紫猫" : "逗一下小蟹");
    actor.tabIndex = 0;
    // Real pointer taps and drags are handled by the upstream rig. AT and keyboard clicks have detail 0.
    actor.addEventListener("click", event => { if (event.detail === 0) stage.poke(id); }, {signal});
    actor.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      stage.poke(id);
    }, {signal});
  }
  const appearance = new MutationObserver(() => rim.invalidateMetrics());
  appearance.observe(document.documentElement, {attributes:true, attributeFilter:["class"]});
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => rim.invalidateMetrics(), {signal});
  let suspended = false;
  const view = new IntersectionObserver(entries => {
    const entry=entries.findLast(e=>e.target===host);
    if(!entry)return;
    if (suspended !== !entry.isIntersecting) {
      suspended = !entry.isIntersecting;
      stage.park(suspended);
      if (suspended) clearRim();
    }
  });
  view.observe(host);
  let state = first;
  return {
    attach(nextHost) {
      if(host===nextHost)return;
      view.unobserve(host);delete host.dataset.t3pLiveRim;
      host=nextHost;host.append(rimLayer,shelf);host.dataset.t3pLiveRim="";
      bind(host);view.observe(host);rim.invalidateMetrics();
    },
    ripple(clientX) { stage.notify("ripple", {x: clientX - shelf.getBoundingClientRect().left}); },
    update(next) {
      const camp = modelCamp(next);
      stage.setState({camp, streaming: !!next.working, hasError: !!next.hasError});
      if (state.thread === next.thread && !suspended && !reducedMotion()) {
        if (next.working && !state.working) stage.notify("send");
        else if (!next.working && state.working) stage.notify("streamDone", {error:!!next.hasError});
      }
      state = next;
    },
    dispose() {
      live = false;
      controller.abort(); hostEvents.abort(); appearance.disconnect(); view.disconnect();
      rim.teardown(); stage.dispose();
      delete host.dataset.t3pLiveRim;
      shelf.remove(); rimLayer.remove();
    }
  };
}

const protectedUI = 'button,a,input,textarea,select,summary,[contenteditable="true"],[role="button"],[role="dialog"],[role="menu"],[role="listbox"],[data-slot="composer-shell"],[data-thread-details-card],.t3p-token-seat';

export function homeLight(plate, scene) {
  let disposed = false;
  const engine = rippleHost.createHomeRippleController({
    rippleCore, homePane:plate, interactionRoot:document,
    greeting:()=>scene.pane?.closest("[data-chat-column]")?.querySelector(".t3p-studio-greeting"),
    acceptsPointer(event) {
      if (!scene.state?.draft || !scene.pane?.isConnected || event.target?.closest?.(protectedUI)) return false;
      const canvas=scene.pane.closest("[data-chat-canvas]") || scene.pane;
      return canvas.contains(event.target);
    },
    performanceMode:"balanced", isDestroyed:()=>disposed, isAllowed:()=>true,
    isGlowAllowed:()=>true, isConvAllowed:()=>false, isDarkTheme:darkTheme,
    getAmbientIntensity:()=>1, motionReduced:reducedMotion, setAttrIfChanged:setAttribute,
    onPointerPressMascot:x=>scene.onPress?.(x)
  });
  return {show:engine.sync, park:engine.park, refresh:engine.refreshTheme,
    reclaim:()=>{const m=engine.getMount();if(m?.parked)m.reclaim?.()},
    dispose(){disposed=true;engine.unmount()}};
}
