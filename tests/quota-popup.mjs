// This entry runs twice in the isolated Electron window from test_desktop_recovery.py.
import {mountQuotas} from "../quota-view.mjs";
import {nativeQuotaEntries} from "../native-weekly.mjs";

function check(condition,message) {
  if (!condition) throw new Error(message);
}

export async function startDesktopQuota() {
  const slot=document.createElement("span");
  document.body.append(slot);
  const find=selector=>document.querySelector(selector);
  const refresh=()=>find(".t3p-refresh");
  const pending=()=>refresh()?.getAttribute("aria-disabled")==="true";
  const sample=(time,used,status="authenticated")=>[{
    instanceId:"fixture",driver:"codex",auth:{status},
    usageLimits:{checkedAt:new Date(time).toISOString(),codexCreditBalance:"100",
      windows:[{kind:"weekly",id:"secondary",usedPercent:used}]}
  }];
  let popup;
  try {
    const calls=[];
    popup=mountQuotas(slot,sample(1,25),nativeQuotaEntries,async id=>{
      calls.push(id);
      return {_tag:"Success"};
    });
    find(".t3p-quota-trigger").click();
    check(find(".t3p-quota-popover:popover-open"),"popup did not open");
    check(!find(".t3p-plugin[data-limited]"),"unexpected standalone mode");
    refresh().focus();
    refresh().click();
    refresh().click();
    await Promise.resolve();
    popup.update(sample(1,25));
    check(calls.length===1 && calls[0]==="fixture","refresh was repeated or unscoped");
    check(pending() && document.activeElement===refresh(),"acknowledgement consumed as fresh data or focus lost");
    popup.update(sample(2,100));
    check(!pending() && find(".t3p-ring-value").textContent==="0","new exhausted balance not shown");
    check(find(".t3p-card-footer").textContent.includes("额度已更新"),"new reading was not acknowledged");
    find(".t3p-close").click();
    check(!find(".t3p-quota-card") && !find(".t3p-feedback").textContent,"hidden account data retained");
    find(".t3p-quota-trigger").click();
    refresh().click();
    popup.update(sample(3,80,"unauthenticated"));
    check(!refresh() && find(".t3p-ring-value").textContent==="—","signed out account can still refresh");
    check(find("[data-t3p-credit-balance]").textContent==="—","previous user's credits stayed visible");
    popup.destroy();
    slot.dataset.prismIndependent="";
    popup=mountQuotas(slot,[],nativeQuotaEntries);
    find(".t3p-detail-trigger").click();
    check(find(".t3p-plugin[data-limited][open]") && find(".t3p-no-accounts"),"missing independent status");
    popup.update(sample(4,60));
    check(!refresh() && find(".t3p-ring-value").textContent==="40","independent reader must be read-only");
    popup.destroy();
    popup=null;
    check(!find(".t3p-quota-popover"),"stale popup after disposal");
    document.documentElement.dataset.prismTest="ok";
  } catch (error) {
    document.documentElement.dataset.prismTest=error.message;
  } finally {
    popup?.destroy();
    slot.remove();
  }
}
