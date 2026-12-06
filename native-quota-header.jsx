import {nativeQuotaEntries} from "./native-weekly.mjs";
import {mountQuotas} from "./quota-view.mjs";

const controlsSelector = "[data-workspace-titlebar-controls]";
const tabBarSelector = "[data-right-panel-tabbar]";
const observedSelector = `${tabBarSelector},${controlsSelector}`;
const controls = () => document.querySelector(tabBarSelector) ?? document.querySelector(controlsSelector);
function watchControls(update) {
  let previous = controls();
  const observer = new MutationObserver(changes => {
    for (const change of changes) {
      for (const node of [...change.addedNodes,...change.removedNodes]) {
        if (node.nodeType === 1 && (node.matches(observedSelector) || node.querySelector(observedSelector))) {
          const next = controls();
          if (next !== previous) {
            previous = next;
            update();
          }
          return;
        }
      }
    }
  });
  observer.observe(document.body,{childList:true,subtree:true});
  return () => observer.disconnect();
}

function Rings({providers,environment}) {
  const toolbar = Z.useSyncExternalStore(watchControls,controls,()=>null);
  const mount = Z.useRef(null);
  const latest = Z.useRef(providers);
  Z.useLayoutEffect(() => {
    latest.current = providers;
    mount.current?.update(providers);
  }, [providers]);
  const mountSlot = Z.useCallback(slot=>{
    if (!slot) return;
    const popup = mountQuotas(slot,latest.current,nativeQuotaEntries);
    mount.current = popup;
    return ()=>{popup.destroy();mount.current=null;};
  }, []);
  const inTabBar = toolbar?.matches(tabBarSelector);
  const slot = <span key={environment} ref={mountSlot} hidden data-t3-prism-slot=""
    data-t3-prism-side-quotas={inTabBar ? "" : undefined}
    style={{order:inTabBar ? 1 : -1,pointerEvents:"auto"}}/>;
  return toolbar ? iA.createPortal(slot,toolbar) : slot;
}

export function Header(props) {
  const active = Z.useSyncExternalStore(t3PrismWatchHomeTheme,t3PrismHomeTheme,()=>false);
  return active ? <Rings {...props}/> : null;
}
