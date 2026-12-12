import {nativeQuotaEntries} from "./native-weekly.mjs";
import {mountQuotas} from "./quota-view.mjs";

function Rings({providers,environment}) {
  const refresh = t3PrismUseQuotaRefresh(environment);
  const mount = Z.useRef(null);
  const latest = Z.useRef({providers,refresh});
  Z.useLayoutEffect(() => {
    latest.current = {providers,refresh};
    mount.current?.update(providers,refresh);
  }, [providers,refresh]);
  const mountSlot = Z.useCallback(slot=>{
    if (!slot) return;
    const popup = mountQuotas(slot,latest.current.providers,nativeQuotaEntries,latest.current.refresh);
    mount.current = popup;
    return ()=>{popup.destroy();mount.current=null;};
  }, []);
  return <span ref={mountSlot} hidden data-t3-prism-slot=""/>;
}

export function Header(props) {
  const active = Z.useSyncExternalStore(t3PrismWatchHomeTheme,t3PrismHomeTheme,()=>false);
  return active && props.environment ? <Rings key={props.environment} {...props}/> : null;
}
