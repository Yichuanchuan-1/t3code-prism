import style from "./prism.css";
import {mountQuotas} from "./quota-view.mjs";
import {nativeQuotaEntries} from "./native-weekly.mjs";
import {mainHeaderSelector} from "./quota-layout.mjs";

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
  const noProviders = [];
  let slot, popup, sheet, previous, route, frame, timer;
  const reset = () => {
    popup?.destroy();
    slot?.remove();
    sheet?.remove();
    slot = popup = sheet = previous = null;
  };
  function sync() {
    frame = 0;
    clearTimeout(timer);
    const target = [...document.querySelectorAll(mainHeaderSelector)].find(header =>
      !header.closest('[data-workspace-area="panel"],[data-side-chat-pane]'));
    const column = target?.parentElement;
    const native = document.querySelector("[data-t3-prism-slot]:not([data-prism-independent]) .t3p-quotas");
    if (document.documentElement.dataset.themeId !== "prism-glass" || !column || !target || native) {
      reset();
      return;
    }
    // Only the independent reader needs to watch for provider updates in the committed tree.
    // The integrated header already subscribes to T3's provider stream.
    timer = setTimeout(queue, 1500);
    const providers = currentProviders(column) ?? noProviders;
    if (route !== location.pathname || slot?.parentNode !== target) reset();
    route = location.pathname;
    if (!slot) {
      slot = document.createElement("span");
      slot.dataset.prismIndependent = "";
      slot.dataset.t3PrismSlot = "";
      sheet = document.createElement("style");
      sheet.textContent = style;
      document.head.append(sheet);
      target.append(slot);
      popup = mountQuotas(slot, providers, readEntries);
    } else if (providers !== previous) popup.update(providers);
    previous = providers;
  }
  const queue = () => { if (!frame && !document.hidden) frame = requestAnimationFrame(sync); };
  const anchors = mainHeaderSelector + ",[data-chat-column],[data-t3-prism-slot]:not([data-prism-independent]),.t3p-quotas";
  const observer = new MutationObserver(changes => {
    for (const c of changes) {
      if (c.type === "attributes" || [...c.addedNodes,...c.removedNodes].some(n =>
        n.nodeType === 1 && (n.matches(anchors) || n.querySelector(anchors)))) { queue(); break; }
    }
  });
  observer.observe(document.documentElement, {childList:true,subtree:true,attributes:true,attributeFilter:["data-theme-id"]});
  document.addEventListener("visibilitychange", queue);
  window.addEventListener("popstate", queue);
  window.addEventListener("pagehide", event => {
    if (event.persisted) return;
    observer.disconnect();
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    reset();
  }, {once:true});
  queue();
}
