import {headerAccounts, nativeWeekly} from "./native-weekly.mjs";
import {percent} from "./quotas.mjs";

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

function Rings({providers}) {
  const minute = Il();
  const toolbar = Z.useSyncExternalStore(watchControls,controls,()=>null);
  const now = Date.parse(minute + ":00Z");
  const entries = headerAccounts(providers);
  if (!entries.length) return null;
  const rings = <div className="t3p-quotas" style={{order:-1,pointerEvents:"auto"}} role="group" aria-label="每周剩余额度">
    {entries.map(({provider,name,short,tone}) => {
      const remaining = nativeWeekly(provider, Number.isFinite(now) ? now : Date.now());
      const value = percent(remaining);
      const title = name + (remaining === null ? " 暂无每周额度读数" : " 每周剩余 " + value + "%");
      return <Fl key={provider.instanceId} to="/usage" hash="limits" title={title}
        aria-label={title} className="t3p-quota-trigger" data-tone={tone} data-key={provider.instanceId}>
        <span className="t3p-ring" data-empty={remaining === null} style={{"--t3p-percent":(remaining ?? 0) + "%"}}>
          <span className="t3p-ring-value">{value}</span>
        </span>
        <span className="t3p-ring-label">{name}</span><span className="t3p-ring-short">{short}</span>
      </Fl>;
    })}
    <Fl to="/usage" hash="limits" className="t3p-detail-trigger" aria-label="打开原生额度详情">详情</Fl>
  </div>;
  return toolbar ? iA.createPortal(rings,toolbar) : rings;
}

export function Header({providers}) {
  const active = Z.useSyncExternalStore(t3PrismWatchHomeTheme,t3PrismHomeTheme,()=>false);
  return active ? <Rings providers={providers}/> : null;
}
