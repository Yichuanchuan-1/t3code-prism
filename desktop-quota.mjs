import style from "./prism.css";
import {mountQuotas} from "./quota-view.mjs";
import {nativeQuotaEntries} from "./native-weekly.mjs";

// The launcher loads this entry only in the T3 application window.
// Read the current committed tree so a previous account cannot survive a route change.
function committedFiber(element) {
  if (!element) return null;
  const key = Object.keys(element).find(name => name.startsWith("__reactFiber$"));
  const fiber = element[key];
  if (!fiber) return null;
  let root = fiber;
  while (root.return) root = root.return;
  return root === root.stateNode?.current ? fiber : fiber.alternate;
}

function isProviders(list) {
  return Array.isArray(list) && list.length > 0 && list.every(p =>
    typeof p?.instanceId === "string" && typeof p.driver === "string" && Array.isArray(p.models));
}

function readEntries(providers) {
  const checked = providers.map(p => {
    const windows = p.usageLimits?.windows;
    if (!Array.isArray(windows) || windows.every(w => w && typeof w.id === "string" &&
        (!w.modelIds || Array.isArray(w.modelIds)))) return p;
    return {...p,usageLimits:null};
  });
  return nativeQuotaEntries(checked);
}

function currentProviders(column) {
  const panel = document.querySelector('[data-workspace-area="details"]');
  const env = location.pathname.split("/")[1];
  for (let f = committedFiber(panel); f; f = f.return) {
    const p = f.memoizedProps;
    if (p?.environmentId === env && isProviders(p.usage?.providers)) return p.usage.providers;
  }
  // The composer remains mounted when the optional details panel is closed.
  // Use a unique provider list from this chat column. Ambiguous input stays unavailable.
  for (let f = committedFiber(column); f; f = f.return) {
    const choices = new Set();
    for (const block of f.updateQueue?.memoCache?.data ?? []) {
      for (const value of block) if (isProviders(value)) choices.add(value);
    }
    if (choices.size) return choices.size === 1 ? [...choices][0] : null;
  }
  return null;
}

export function startDesktopQuota() {
  const active = Symbol.for("t3code-prism.desktop-quota");
  if (window[active]) return;
  window[active] = true;
  let slot, popup, sheet, previous, route, frame;
  const reset = () => {
    popup?.destroy();
    slot?.remove();
    sheet?.remove();
    slot = popup = sheet = previous = null;
  };
  function sync() {
    frame = 0;
    const column = document.querySelector("[data-chat-column]");
    const tabs = document.querySelector("[data-right-panel-tabbar]");
    const target = tabs ?? document.querySelector("[data-workspace-titlebar-controls]");
    const native = document.querySelector("[data-t3-prism-slot]:not([data-prism-independent]) .t3p-quotas");
    if (document.documentElement.dataset.themeId !== "prism-glass" || !column || !target || native) {
      reset();
      return;
    }
    const providers = currentProviders(column);
    if (!providers) { reset(); return; }
    if (route !== location.pathname || slot?.parentNode !== target) reset();
    route = location.pathname;
    if (!slot) {
      slot = document.createElement("span");
      slot.dataset.prismIndependent = "";
      slot.dataset.t3PrismSlot = "";
      if (tabs) slot.dataset.t3PrismSideQuotas = "";
      slot.style.order = tabs ? "1" : "-1";
      slot.style.pointerEvents = "auto";
      sheet = document.createElement("style");
      sheet.textContent = style;
      document.head.append(sheet);
      target.append(slot);
      popup = mountQuotas(slot, providers, readEntries);
    } else if (providers !== previous) popup.update(providers);
    previous = providers;
  }
  const queue = () => { if (!frame && !document.hidden) frame = requestAnimationFrame(sync); };
  const anchors = "[data-right-panel-tabbar],[data-workspace-titlebar-controls],[data-chat-column],[data-t3-prism-slot]:not([data-prism-independent])";
  const observer = new MutationObserver(changes => {
    for (const c of changes) {
      if (c.type === "attributes" || [...c.addedNodes,...c.removedNodes].some(n =>
        n.nodeType === 1 && (n.matches(anchors) || n.querySelector(anchors)))) { queue(); break; }
    }
  });
  observer.observe(document.documentElement, {childList:true,subtree:true,attributes:true,attributeFilter:["data-theme-id"]});
  document.addEventListener("visibilitychange", queue);
  window.addEventListener("popstate", queue);
  const timer = setInterval(queue, 1500);
  window.addEventListener("pagehide", event => {
    if (event.persisted) return;
    observer.disconnect();
    clearInterval(timer);
    cancelAnimationFrame(frame);
    reset();
  }, {once:true});
  queue();
}
