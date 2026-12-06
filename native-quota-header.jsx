import {nativeQuotaEntries} from "./native-weekly.mjs";
import {mountQuotas} from "./quota-view.mjs";

function Rings({providers,environment}) {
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
  return <span key={environment} ref={mountSlot} hidden data-t3-prism-slot=""/>;
}

export function Header(props) {
  const active = Z.useSyncExternalStore(t3PrismWatchHomeTheme,t3PrismHomeTheme,()=>false);
  return active ? <Rings {...props}/> : null;
}
