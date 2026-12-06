// The sheet can cover the right part of the parent without resizing its chat column.
const panels = '[data-workspace-area="panel"][data-preview-panel-mode]';
const controls = "[data-workspace-titlebar-controls]";
export const mainHeaderSelector = "[data-chat-column] > [data-chat-header]";

export function parentQuotaBounds(header, viewportWidth, panels, controls) {
  const left = Math.max(0, header.left);
  let right = Math.min(viewportWidth, header.right);
  const overlaps = box => box.width > 0 && box.bottom > header.top && box.top < header.bottom;
  for (const panel of panels) {
    if (overlaps(panel) && panel.right > left) right = Math.min(right, panel.left);
  }
  right = Math.max(left, right);
  let toolbarEnd = right;
  for (const box of controls) {
    if (overlaps(box) && box.right > left && box.left < right) toolbarEnd = Math.min(toolbarEnd, box.left);
  }
  return {left, right, toolbarEnd:Math.max(left,toolbarEnd)};
}

export function quotaDensity(space, accounts) {
  if (space < 65) return "hidden";
  if (space < 100 + accounts*32) return "summary";
  if (space < 165 + accounts*52) return "rings";
  if (space < 190 + accounts*77) return "compact";
  return "full";
}

export function observeMainQuota(slot, onLayout) {
  const header = slot.parentElement;
  let panelNodes, controlNodes, frame = 0, bounds;
  const resize = new ResizeObserver(schedule);
  function measure() {
    frame = 0;
    const box = header.getBoundingClientRect();
    const rects = nodes => nodes.map(node => node.getBoundingClientRect());
    bounds = parentQuotaBounds(box,document.documentElement.clientWidth,rects(panelNodes),rects(controlNodes));
    const css = getComputedStyle(header);
    const inset = Math.max(0,box.right - parseFloat(css.paddingRight) - bounds.toolbarEnd + 6);
    const space = box.width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - inset;
    const accounts = slot.querySelectorAll(".t3p-quota-trigger").length;
    slot.dataset.t3pQuotaLayout = header.closest("[inert]") ? "hidden" : quotaDensity(space,accounts);
    slot.style.marginRight = inset + "px";
    onLayout(bounds);
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(measure); }
  function bind() {
    panelNodes = [...document.querySelectorAll(panels)];
    controlNodes = [...document.querySelectorAll(controls)];
    resize.disconnect();
    for (const el of [header,slot,...panelNodes,...controlNodes]) resize.observe(el);
    schedule();
  }
  const relevant = panels + "," + controls;
  const observer = new MutationObserver(changes => {
    for (const c of changes) {
      if (c.type === "attributes" || [...c.addedNodes,...c.removedNodes].some(n =>
        n.nodeType === 1 && (n.matches(relevant) || n.querySelector(relevant)))) { bind(); break; }
    }
  });
  observer.observe(document.body, {childList:true,subtree:true,attributes:true,
    attributeFilter:["data-preview-panel-mode","data-preview-panel-maximized","data-chat-column-maximized-away"]});
  // Transforms and the desktop window-control inset can move an edge without resizing it.
  document.addEventListener("transitionend", schedule, true);
  window.addEventListener("resize", schedule);
  bind();
  return {
    getBounds:() => bounds,
    destroy() {
      observer.disconnect(); resize.disconnect(); cancelAnimationFrame(frame);
      document.removeEventListener("transitionend",schedule,true);
      window.removeEventListener("resize",schedule);
    },
  };
}
