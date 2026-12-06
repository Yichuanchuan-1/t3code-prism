import {nativeQuotaEntries} from "./native-weekly.mjs";
import {mountQuotas} from "./quota-view.mjs";

const controlsSelector = "[data-workspace-titlebar-controls]";
const controls = () => document.querySelector(controlsSelector);
function watchControls(update) {
  let previous = controls();
  const observer = new MutationObserver(changes => {
    if (previous?.isConnected) return;
    for (const change of changes) {
      for (const node of [...change.addedNodes,...change.removedNodes]) {
        if (node.nodeType === 1 && (node.matches(controlsSelector) || node.querySelector(controlsSelector))) {
          previous = controls();
          update();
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
  const slot = <span key={environment} ref={mountSlot} hidden data-t3-prism-slot=""
    style={{order:-1,pointerEvents:"auto"}}/>;
  return toolbar ? iA.createPortal(slot,toolbar) : slot;
}

export function Header(props) {
  const active = Z.useSyncExternalStore(t3PrismWatchHomeTheme,t3PrismHomeTheme,()=>false);
  return active ? <Rings {...props}/> : null;
}
