import {createQuotaReader, historical, weekly, balance, percent, detailedPercent, resetTime, formatCodexCredits} from "./quotas.mjs";
import {observeMainQuota} from "./quota-layout.mjs";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function smallWindow(row, now) {
  const value = balance(row, now);
  const label = row.quotaLabel ?? (row.kind === "weekly" ? "每周" :
    row.kind === "session" && /5\s*(h|hour|小时)/i.test(row.id+" "+row.label) ? "5 小时" : row.label);
  const line = el("div","t3p-small-window");
  const name = el("span","",label+"剩余"+(row.modelIds.length ? " · "+row.modelIds.join(" / ") : ""));
  line.append(name, el("strong","",value === null ? "—" : detailedPercent(value)));
  const reset = resetTime(row.reset);
  if (reset) line.append(el("small","t3p-meta", (Date.parse(row.reset) <= now ? "上次重置 " : "重置 ")+reset));
  return line;
}

function accountCard(entry, account, now) {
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
  const reset = resetTime(main?.reset);
  if (reset) weeklyMeta.append(el("span","", (Date.parse(main.reset) <= now ? "上次重置 " : "重置 ")+reset));
  card.append(head,bar,weeklyMeta);
  for (const w of account?.windows || []) {
    if (w !== main) card.append(smallWindow(w,now));
  }
  if (account?.showCredits) {
    const credits=el("div","t3p-small-window t3p-credits");
    const value=el("strong","",formatCodexCredits(account.credits));
    if (account.credits != null) value.title=account.credits;
    value.dataset.t3pCreditBalance="";
    credits.append(el("span","","Credits"),value);
    card.append(credits);
  }
  const notice = account?.notice || (value === null ? "等待新的周额度读数" : historical(account,now) ? "等待刷新" : "");
  if (notice) card.append(el("small","t3p-meta t3p-notice",notice));
  if (account?.diagnostic) card.append(el("small","t3p-meta t3p-notice",account.diagnostic));
  return card;
}

export function mountQuotas(slot, initial, readQuotas=createQuotaReader()) {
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
  heading.append(title,close);
  const list=el("div","t3p-quota-list"), updated=el("p","t3p-source-time");
  popup.append(heading,list,updated); document.body.append(popup);

  let entries=[], opener=null, selected=null, timer=0;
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
    if (popup.matches(":popover-open")) popup.hidePopover();
    expanded();
    if (restoreFocus && origin.isConnected) origin.focus({preventScroll:true});
  }
  function detail(now) {
    const cards=document.createDocumentFragment();
    const sources=entries.flatMap(entry=>(entry.accounts.length ? entry.accounts : [undefined])
      .map(account=>({entry,account,time:resetTime(account?.checked)})));
    const common=sources[0]?.time && sources.every(row=>row.time===sources[0].time);
    for (const {entry,account,time} of sources) {
      const card=accountCard(entry,account,now);
      if (entry.key===selected && (!account || entry.account===account)) card.dataset.selected="";
      if (!common && time) card.append(el("small","t3p-meta t3p-notice","读取于 "+time));
      cards.append(card);
    }
    list.replaceChildren(cards);
    updated.hidden=!common;
    if (common) updated.textContent="读取于 "+sources[0].time;
  }
  function show(button) {
    if (opener===button) return hide(true);
    opener=button; selected=button.dataset.key || null;
    detail(Date.now());
    if (!popup.matches(":popover-open")) popup.showPopover();
    position(); expanded(); popup.focus({preventScroll:true});
    const target=list.querySelector("[data-selected]");
    if (!target) { popup.scrollTop=0; return; }
    const card=target.getBoundingClientRect(), panel=popup.getBoundingClientRect();
    if (card.bottom>panel.bottom-9) popup.scrollTop+=card.bottom-panel.bottom+9;
    else if (card.top<panel.top+6) popup.scrollTop+=card.top-panel.top-6;
  }
  function trigger(label, className) {
    const b=el("button",className,label); b.type="button";
    b.setAttribute("aria-haspopup","dialog"); b.setAttribute("aria-expanded","false"); b.setAttribute("aria-controls",uid);
    on(b,"click",()=>show(b));
    return b;
  }
  const more=trigger("额度详情","t3p-detail-trigger");
  toolbar.append(more);
  on(close,"click",()=>hide(true));
  on(document,"pointerdown",e=>{if(opener && !popup.contains(e.target) && !toolbar.contains(e.target)) hide(false);},{capture:true,passive:true});
  on(document,"focusin",e=>{if(opener && !popup.contains(e.target) && !toolbar.contains(e.target)) hide(false);});
  on(document,"keydown",e=>{
    if(opener && e.key==="Escape") {e.preventDefault();e.stopPropagation();hide(true);}
  },{capture:true});
  on(popup,"toggle",e=>{if(e.newState==="closed" && !popup.matches(":popover-open")) hide(false);});
  on(window,"resize",position);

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
        value===null?"周额度暂无有效读数":(history?"上次记录的周额度剩余 ":"周额度剩余 ")+text+"%",history && resetTime(entry.account.checked)].filter(Boolean).join(" · ");
      node.button.setAttribute("aria-label",node.button.title+"，查看额度详情");
      for (const account of entry.accounts) for(const w of account.windows) {
        const t=Date.parse(w.reset); if (t>now) next=Math.min(next,t);
        if (w.validUntil>now) next=Math.min(next,w.validUntil);
        if (account.freshUntil>now) next=Math.min(next,account.freshUntil);
      }
    }
    if(Number.isFinite(next)) timer=setTimeout(render,Math.min(2147480000,Math.max(50,next-now+25)));
    slot.hidden=!entries.length;
    if (opener && !entries.length) hide(false);
    if(opener){detail(now);position();}
  }
  function update(snapshot) {entries=readQuotas(snapshot);render();}
  update(initial);
  return {update,destroy(){clearTimeout(timer);layout?.destroy();hide(false);events.abort();toolbar.remove();popup.remove();slot.hidden=true;
    if (mainHeader) { delete slot.dataset.t3pQuotaLayout; slot.style.removeProperty("margin-right"); }
  }};
}
mountQuotas.serial=0;
