// Appended to the pinned native ChatMarkdown ESM so the details panel and chat
// use the same Markdown syntax tree and path rules, including Windows worktrees.
export function t3PrismResultFile(href, cwd) {
  if (typeof href !== "string" || !href.trim() || /^(?:\/\/|#)|[\\/]$/.test(href)) return null;
  const scheme = /^[a-z][a-z0-9+.-]*:/i.test(href);
  if (scheme && !/^(?:[a-z]:[\\/]|file:\/\/)/i.test(href)) return null;
  const file = Bf(Gg(href), cwd, cwd);
  if (!file?.filePath || !file.basename || file.basename === "." || file.basename === "..") return null;
  return {name: file.basename, path: file.filePath, line: file.line};
}
export function t3PrismResultLinks(text, cwd) {
  if (!text || !/[[<]/u.test(text)) return [];
  const options = __(Rg, {math: false, breaks: false, escapeHtml: true, insights: false});
  const stack = [y_(options).parse(Al(text)).tree];
  const out = [];
  while (stack.length) {
    const node = stack.pop();
    if (node.tagName === "code" || node.tagName === "pre") continue;
    if (node.tagName === "a" || node.tagName === "img") {
      const target = node.properties?.[node.tagName === "a" ? "href" : "src"];
      const file = t3PrismResultFile(target, cwd);
      if (file) out.push(file);
    }
    if (node.children) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
  return out;
}
