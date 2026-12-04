function t3PrismFolderTheme() {return document.documentElement.dataset.themeId === "prism-glass"}
function t3PrismFolderSubscription(update) {
  const observer=new MutationObserver(update);
  observer.observe(document.documentElement,{attributes:true,attributeFilter:["data-theme-id"]});
  return ()=>observer.disconnect();
}

