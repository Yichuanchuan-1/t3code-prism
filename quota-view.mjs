import {version} from "./package.json";
import {createQuotaReader, historical, weekly, balance, percent, detailedPercent, resetTime, resetLabel, readingAge, formatCodexCredits} from "./quotas.mjs";
import {observeMainQuota} from "./quota-layout.mjs";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function appendReset(line, reset, now, absolute) {
  const label = resetLabel(reset, now, absolute);
  if (!label) return;
  const time = el("time","t3p-meta",label);
  time.dateTime = reset;
  time.title = "重置时间 " + resetTime(reset);
  line.append(time);
}

function smallWindow(row, now, absolute) {
  const value = balance(row, now);
  const label = row.quotaLabel ?? (row.kind === "weekly" ? "每周" :
    row.kind === "session" && /5\s*(h|hour|小时)/i.test(row.id+" "+row.label) ? "5 小时" : row.label);
  const line = el("div","t3p-small-window");
  const name = el("span","",label+"剩余"+(row.modelIds.length ? " · "+row.modelIds.join(" / ") : ""));
  line.append(name, el("strong","",value === null ? "—" : detailedPercent(value)));
  appendReset(line,row.reset,now,absolute);
  return line;
}

function accountCard(entry, account, now, absolute, refreshable, request) {
  const card = el("section","t3p-quota-card");
  card.dataset.key = entry.key;
  card.dataset.tone = entry.tone;
  const main = account === entry.account ? entry.week : weekly(account);
  const value = balance(main, now);
  const head = el("div","t3p-card-heading");
  const name = el("h3","",entry.name);
  name.prepend(el("i","t3p-family-dot"));
  head.append(name);
  if (account?.name && account.name !== entry.name) head.append(el("span","t3p-account-name",account.name));
  const amount = el("strong","t3p-week-value",value === null ? "—" : detailedPercent(value));
  head.append(amount);
  const bar = el("div","t3p-track");
  bar.setAttribute("aria-hidden","true");
  const fill = el("i");
  fill.style.width = (value ?? 0)+"%";
  bar.append(fill);
  const weeklyMeta = el("div","t3p-week-note");
  weeklyMeta.append(el("span","",value !== null && historical(account,now) ? "上次记录的每周剩余" : "每周剩余"));
  appendReset(weeklyMeta,main?.reset,now,absolute);
  card.append(head,bar,weeklyMeta);
  for (const w of account?.windows || []) {
    if (w !== main) card.append(smallWindow(w,now,absolute));
  }
  if (account?.showCredits) {
    const credits=el("div","t3p-small-window t3p-credits");
    const value=el("strong","",formatCodexCredits(account.credits));
    if (account.credits != null) value.title=account.credits;
    value.dataset.t3pCreditBalance="";
    credits.append(el("span","","Credits"),value);
    card.append(credits);
  }
  const notice = account?.diagnostic || account?.notice || (value === null ? "等待周额度读数" : "");
  const footer = el("div","t3p-card-footer");
  const age = readingAge(account?.checked,now);
  const status = el("span","t3p-meta",[request?.message || notice,age].filter(Boolean).join(" · ") || "读取时间未知");
  if (age) status.title = "读取时间 " + resetTime(account.checked);
  footer.append(status);
  if (refreshable && account?.canRefresh) {
    const button = el("button","t3p-refresh",request?.pending ? "读取中…" : "刷新");
    button.type = "button";
    button.dataset.refresh = entry.key;
    button.setAttribute("aria-label","刷新 " + entry.name + " 额度");
    button.setAttribute("aria-disabled",String(!!request?.pending));
    button.title = "只刷新 " + (account.name || entry.name) + " 的额度";
    footer.append(button);
  }
  if (status.textContent || footer.childElementCount > 1) card.append(footer);
  return card;
}

function pluginStatus(slot) {
  const independent = slot.hasAttribute("data-prism-independent");
  const panel = el("details","t3p-plugin");
  const summary = el("summary","");
  summary.append(el("span","","Prism " + version),el("span","",independent ? "仅额度组件" : "已加载版本适配"));
  const body = el("div","t3p-plugin-info");
  panel.append(summary,body);
  if (independent) {
    panel.dataset.limited = "";
    panel.open = true;
    body.textContent = "当前窗口仅加载独立额度组件。会话详情和首页统计需要匹配当前 T3 版本的插件。";
    return panel;
  }
  const inspect = () => {
    if (!panel.open) return;
    const column = slot.closest("[data-chat-column]");
    const details = document.querySelector('[data-workspace-area="details"]');
    const session = document.querySelector(".t3s-details");
    const sessionState = session?.classList.contains("t3s-native-tools") ? "已切到原生工具" :
      session ? "已显示" : details?.getClientRects().length ? "当前显示原生面板" : "面板未展开";
    const states = [
      ["会话详情",sessionState],
      ["首页统计",column?.querySelector(".t3p-token-panel") ? "已显示" : "当前页面未显示"],
      ["输入框增强",column?.hasAttribute("data-t3p-active") ? "已加载" : "当前页面未加载"],
    ];
    body.replaceChildren(...states.map(([feature,state])=>{
      const row = el("div","");
      row.append(el("span","",feature),el("span","",state));
      return row;
    }));
  };
  panel.addEventListener("toggle",inspect);
  return panel;
}

export function mountQuotas(slot, initial, readQuotas=createQuotaReader(), refreshAccount=null) {
  const events = new AbortController();
  const on = (target, type, handler, options={}) => target.addEventListener(type,handler,{...options,signal:events.signal});
  const toolbar=el("div","t3p-quotas");
  toolbar.setAttribute("role","group");
  toolbar.setAttribute("aria-label","每周剩余额度");
  slot.append(toolbar); slot.hidden=false;
  const popup=el("section","t3p-quota-popover");
  const uid="t3p-quota-"+(++mountQuotas.serial);
  popup.id=uid; popup.setAttribute("popover","manual"); popup.setAttribute("role","dialog");
  popup.setAttribute("aria-labelledby",uid+"-title"); popup.tabIndex=-1;
  const heading=el("div","t3p-popup-heading"), title=el("h2","","额度详情");
  title.id=uid+"-title";
  const close=el("button","t3p-close","×"); close.type="button"; close.setAttribute("aria-label","关闭额度详情");
  const times=el("div","t3p-time-mode");
  times.setAttribute("role","group");
  times.setAttribute("aria-label","重置时间格式");
  const countdown=el("button","","倒计时"), date=el("button","","时刻");
  countdown.type=date.type="button";
  times.append(countdown,date);
  heading.append(title,times,close);
  const list=el("div","t3p-quota-list"), status=pluginStatus(slot);
  const feedback=el("span","t3p-feedback");
  feedback.setAttribute("role","status");
  popup.append(heading,list,status,feedback); document.body.append(popup);

  let entries=[], opener=null, selected=null, timer=0, clock=0, absolute=false;
  const requests=new Map();
  const buttons=new Map();
  const mainHeader = slot.parentElement.matches("[data-chat-header]");
  if (mainHeader) slot.dataset.t3pQuotaLayout = "pending";
  const layout = mainHeader ? observeMainQuota(slot,position) : null;
  function position() {
    if (!opener) return;
    if (!opener.getClientRects().length || slot.closest('[inert],[aria-hidden="true"]')) { hide(false); return; }
    const box=toolbar.getBoundingClientRect();
    const bounds = layout?.getBounds() ?? {left:0,right:document.documentElement.clientWidth};
    popup.style.maxWidth = Math.max(0,bounds.right-bounds.left-16) + "px";
    const top=Math.max(4,Math.round(box.bottom+7));
    popup.style.maxHeight=Math.max(60,innerHeight-top-8)+"px";
    popup.style.left=Math.max(bounds.left+8,Math.min(bounds.right-popup.offsetWidth-8,box.right-popup.offsetWidth))+"px";
    popup.style.top=top+"px";
  }
  function expanded() {
    for (const b of toolbar.children) b.setAttribute("aria-expanded",String(b===opener));
  }
  function hide(restoreFocus) {
    if (!opener) return;
    const origin=opener;
    opener=selected=null;
    clearInterval(clock);
    if (!status.hasAttribute("data-limited")) status.open=false;
    if (popup.matches(":popover-open")) popup.hidePopover();
    // T3 can retain the chat while another page is visible. Drop hidden account data.
    list.replaceChildren();
    feedback.textContent="";
    expanded();
    if (restoreFocus && origin.isConnected) origin.focus({preventScroll:true});
  }
  function detail(now) {
    const focused=document.activeElement?.dataset.refresh;
    const scroll=list.scrollTop;
    const cards=document.createDocumentFragment();
    countdown.setAttribute("aria-pressed",String(!absolute));
    date.setAttribute("aria-pressed",String(absolute));
    times.hidden = !entries.some(entry=>entry.accounts.some(a=>a.windows.some(w=>Date.parse(w.reset)>now)));
    for (const entry of entries) {
      for (const account of entry.accounts.length ? entry.accounts : [undefined]) {
        const card=accountCard(entry,account,now,absolute,!!refreshAccount,requests.get(entry.key));
        if (entry.key===selected && (!account || entry.account===account)) card.dataset.selected="";
        cards.append(card);
      }
    }
    if (!entries.length) cards.append(el("p","t3p-no-accounts","当前环境暂无可显示的 Codex 或 Antigravity 账号。"));
    list.replaceChildren(cards);
    list.scrollTop=scroll;
    if (focused) {
      const replacement=[...list.querySelectorAll("[data-refresh]")].find(b=>b.dataset.refresh===focused);
      (replacement || close).focus({preventScroll:true});
    }
  }
  function show(button) {
    if (opener===button) return hide(true);
    opener=button; selected=button.dataset.key || null;
    clearInterval(clock);
    clock=setInterval(()=>{if (!document.hidden) detail(Date.now());},60_000);
    detail(Date.now());
    if (!popup.matches(":popover-open")) popup.showPopover();
    position(); expanded(); popup.focus({preventScroll:true});
    const target=list.querySelector("[data-selected]");
    if (!target) { list.scrollTop=0; return; }
    const card=target.getBoundingClientRect(), panel=list.getBoundingClientRect();
    if (card.top<panel.top || card.height>panel.height) list.scrollTop+=card.top-panel.top;
    else if (card.bottom>panel.bottom) list.scrollTop+=card.bottom-panel.bottom;
  }
  function trigger(label, className) {
    const b=el("button",className,label); b.type="button";
    b.setAttribute("aria-haspopup","dialog"); b.setAttribute("aria-expanded","false"); b.setAttribute("aria-controls",uid);
    on(b,"click",()=>show(b));
    return b;
  }
  const more=trigger("额度详情","t3p-detail-trigger");
  toolbar.append(more);
  on(countdown,"click",()=>{absolute=false;detail(Date.now());});
  on(date,"click",()=>{absolute=true;detail(Date.now());});
  on(document,"visibilitychange",()=>{if (opener && !document.hidden) render();});
  on(list,"click",event=>{
    const button=event.target.closest("button[data-refresh]");
    if (!button || !refreshAccount || button.getAttribute("aria-disabled")==="true") return;
    const entry=entries.find(item=>item.key===button.dataset.refresh);
    if (entry?.account?.canRefresh) refresh(entry);
  });
  on(close,"click",()=>hide(true));
  on(document,"pointerdown",e=>{if(opener && !popup.contains(e.target) && !toolbar.contains(e.target)) hide(false);},{capture:true,passive:true});
  on(document,"focusin",e=>{if(opener && !popup.contains(e.target) && !toolbar.contains(e.target)) hide(false);});
  on(document,"keydown",e=>{
    if(opener && e.key==="Escape") {e.preventDefault();e.stopPropagation();hide(true);}
  },{capture:true});
  on(popup,"toggle",e=>{if(e.newState==="closed" && !popup.matches(":popover-open")) hide(false);});
  on(window,"resize",position);

  function clearRequest(key) {
    clearTimeout(requests.get(key)?.timer);
    requests.delete(key);
  }
  async function refresh({key,name,account}) {
    if (requests.get(key)?.pending) return;
    clearRequest(key);
    const request={pending:true,checked:Date.parse(account.checked || account.failedAt)};
    requests.set(key,request);
    request.finish=(message,fromStream=false)=>{
      if (!request.pending || requests.get(key)!==request) return;
      clearTimeout(request.timer);
      request.pending=false;
      request.message=message;
      request.timer=setTimeout(()=>{
        clearRequest(key);
        if (opener) detail(Date.now());
      },5000);
      if (opener) {
        feedback.textContent=name+" "+message;
        if (!fromStream) detail(Date.now());
      }
    };
    // A successful command is only an acknowledgement. The new value arrives on T3's provider stream.
    request.timer=setTimeout(()=>request.finish("暂未收到新读数，请稍后重试"),15_000);
    detail(Date.now());
    try {
      const result=await refreshAccount(key);
      if (result?._tag==="Failure") request.finish("刷新失败，请稍后重试");
    } catch {
      request.finish("刷新失败，请稍后重试");
    }
  }

  function addRing(entry) {
    const button=trigger(undefined,"t3p-quota-trigger");
    button.dataset.key=entry.key;
    const ring=el("span","t3p-ring"), number=el("span","t3p-ring-value");
    ring.setAttribute("aria-hidden","true"); ring.append(number);
    const label=el("span","t3p-ring-label"), short=el("span","t3p-ring-short");
    short.setAttribute("aria-hidden","true"); button.append(ring,label,short);
    return {button,ring,number,label,short};
  }
  function render() {
    clearTimeout(timer);
    const now=Date.now(), visible=new Set(entries.map(e=>e.key));
    for(const [key,node] of buttons) if(!visible.has(key)) {
      if (opener===node.button) hide(false);
      node.button.remove(); buttons.delete(key);
    }
    let next=Infinity;
    for(const [index,entry] of entries.entries()) {
      let node=buttons.get(entry.key);
      if (!node) {node=addRing(entry);buttons.set(entry.key,node);}
      if (toolbar.children[index]!==node.button) toolbar.insertBefore(node.button,toolbar.children[index] || more);
      node.button.dataset.tone=entry.tone;
      node.label.textContent=entry.name;
      node.short.textContent=entry.short ?? (entry.key==="codex" ? "C" : entry.name.replace("Gemini ","G"));
      const value=balance(entry.week,now), text=percent(value);
      const history=value!==null && historical(entry.account,now);
      node.ring.dataset.historical=String(history);
      node.ring.style.setProperty("--t3p-percent",(value??0)+"%");
      node.ring.dataset.empty=String(value===null); node.number.textContent=text;
      node.button.title=[entry.name,entry.account?.name!==entry.name && entry.account?.name,
        value===null?entry.account?.notice || "周额度暂无有效读数":(history?"上次记录的周额度剩余 ":"周额度剩余 ")+text+"%",
        entry.account?.checked && resetTime(entry.account.checked)].filter(Boolean).join(" · ");
      node.button.setAttribute("aria-label",node.button.title+"，查看额度详情");
      for (const account of entry.accounts) for(const w of account.windows) {
        const t=Date.parse(w.reset); if (t>now) next=Math.min(next,t);
        if (w.validUntil>now) next=Math.min(next,w.validUntil);
        if (account.freshUntil>now) next=Math.min(next,account.freshUntil);
      }
    }
    if(Number.isFinite(next)) timer=setTimeout(render,Math.min(2147480000,Math.max(50,next-now+25)));
    slot.hidden=false;
    toolbar.toggleAttribute("data-empty",!entries.length);
    if(opener){detail(now);position();}
  }
  function update(snapshot, refresh=refreshAccount) {
    refreshAccount=refresh;
    entries=readQuotas(snapshot);
    for (const [key,request] of requests) {
      const entry=entries.find(item=>item.key===key);
      const account=entry?.account;
      const checked=Date.parse(account?.checked || account?.failedAt);
      if (!refresh || !account?.canRefresh) clearRequest(key);
      else if (Number.isFinite(checked) && (!Number.isFinite(request.checked) || checked>request.checked)) {
        if (account.failedAt || !request.pending || (!account.windows.length && account.credits == null)) {
          clearRequest(key);
          if (opener && account.failedAt) feedback.textContent=entry.name+" 额度读取失败";
        } else {
          request.checked=checked;
          request.finish("额度已更新",true);
        }
      }
    }
    render();
  }
  update(initial);
  return {update,destroy(){clearTimeout(timer);for (const key of requests.keys()) clearRequest(key);
    layout?.destroy();hide(false);events.abort();toolbar.remove();popup.remove();slot.hidden=true;
    if (mainHeader) { delete slot.dataset.t3pQuotaLayout; slot.style.removeProperty("margin-right"); }
  }};
}
mountQuotas.serial=0;
