import rippleCore from "./vendor/ripple-core.js";

const motion = matchMedia("(prefers-reduced-motion: reduce)");

function threadTone(key) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return (hash >>> 0) / 0xffffffff * 2 - 1;
}

// A column owns its light clock and its current velocity, including while T3 replaces the composer.
export function createDockLight() {
  const plate = document.createElement("div");
  plate.className = "t3p-dock-flow";
  plate.setAttribute("aria-hidden", "true");
  const tint = document.createElement("div");
  tint.className = "t3p-dock-tint";
  const canvas = document.createElement("canvas");
  tint.append(canvas);
  plate.append(tint);

  let surface, attempted = false, lost = false, idle = 0, frame = 0, last = 0, phase = 0, visible = true, disposed = false;
  let lastShader = -Infinity;
  let key, tone = 0, velocity = 0, target = 0, activity = 0, activityTarget = 0;
  let dark = document.documentElement.classList.contains("dark");
  const active = () => !disposed && plate.isConnected && visible && !document.hidden && !motion.matches;
  function resize() {
    if (surface && surface.mode !== "none") surface.resize(plate.clientWidth, plate.clientHeight, .72);
  }
  function compile() {
    idle = 0;
    if (!active() || attempted) return;
    attempted = true;
    // Keep the moving CSS spectrum available on software-rendered and context-lost displays.
    try {surface = rippleCore.mountBrandHorizonGlow(canvas, {width:0, height:0, no2DFallback:true})}
    catch {return}
    resize();
  }
  function paint(now) {
    frame = 0;
    if (!active()) {last = 0;return}
    frame = requestAnimationFrame(paint);
    const settling = Math.abs(target-tone)>.008 || Math.abs(velocity)>.025 || Math.abs(activityTarget-activity)>.012;
    if (!settling && last && now-last < 1000/32-1) return;
    const dt = last ? Math.min(.064,(now-last)/1000) : 0;
    last = now;
    // Exact critically damped step. A second selection changes only the destination.
    const distance = tone-target, slope = velocity + 4*distance, decay = Math.exp(-4*dt);
    tone = target+(distance+slope*dt)*decay;
    velocity = (velocity-4*slope*dt)*decay;
    activity += (activityTarget-activity)*(1-Math.exp(-3.4*dt));
    phase += dt*(.68+.13*activity);
    const drift = Math.sin(phase*.52);
    tint.style.transform = "translate3d("+(4*tone+3.8*drift).toFixed(3)+"%,0,0) scaleX(1.18)";
    tint.style.filter = "hue-rotate("+(24*tone+7*Math.sin(phase*.43)).toFixed(2)+"deg)";
    if (!lost && surface?.mode === "webgl2" && now-lastShader >= 1000/32-1 && !surface.isContextLost()) {
      lastShader = now;
      const drew = surface.draw(50000+phase*1000, dark, .74+.05*tone+.055*activity,
        {reach:.98, prism:.59+.08*tone, speed:1, surge:0, spectrum:"cobalt", ambientIntensity:1});
      if (drew && !plate.hasAttribute("data-painted")) plate.setAttribute("data-painted","");
    }
  }
  function wake() {
    if (!active()) {
      cancelAnimationFrame(frame);frame = last = 0;
      if (idle) {cancelIdleCallback(idle);idle = 0}
      return;
    }
    if (!frame) frame = requestAnimationFrame(paint);
    if (!attempted && !idle) idle = requestIdleCallback(compile,{timeout:1600});
  }
  const size = new ResizeObserver(resize);
  size.observe(plate);
  const view = new IntersectionObserver(entries=>{visible = entries[entries.length-1].isIntersecting;wake()});
  view.observe(plate);
  const colors = new MutationObserver(()=>{dark = document.documentElement.classList.contains("dark")});
  colors.observe(document.documentElement,{attributes:true,attributeFilter:["class"]});
  const events = new AbortController();
  canvas.addEventListener("webglcontextlost",()=>{lost = true;plate.removeAttribute("data-painted")},{signal:events.signal});
  canvas.addEventListener("webglcontextrestored",()=>{lost = false;surface?.invalidate();wake()},{signal:events.signal});
  document.addEventListener("visibilitychange",wake,{signal:events.signal});
  motion.addEventListener("change",wake,{signal:events.signal});
  return {
    attach(host,state) {
      const wrap = host?.closest('[data-slot="composer-shell"]')?.parentElement;
      if (!wrap) {if(plate.isConnected)plate.remove();wake();return}
      if (wrap !== plate.parentElement) {wrap.prepend(plate);visible = true}
      const next = state.draft ? "" : String(state.environment)+"/"+String(state.thread);
      if (next !== key) {key = next;target = next ? threadTone(next) : 0}
      activityTarget = state.working ? 1 : 0;
      wake();
    },
    dispose() {
      disposed = true;wake();events.abort();size.disconnect();view.disconnect();colors.disconnect();
      surface?.dispose();plate.remove();
    }
  };
}
