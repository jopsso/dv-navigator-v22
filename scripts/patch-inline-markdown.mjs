import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const layoutPath = resolve(process.cwd(), "app/layout.tsx");
if (!existsSync(layoutPath)) {
  throw new Error("Cannot install AI Markdown renderer: app/layout.tsx was not found after source restore.");
}

const marker = "dvn-inline-markdown-renderer";
let layout = readFileSync(layoutPath, "utf8");
if (layout.includes(marker)) {
  console.log("AI Markdown renderer already installed.");
  process.exit(0);
}

const bodyClose = layout.lastIndexOf("</body>");
if (bodyClose < 0) {
  throw new Error("Cannot install AI Markdown renderer: closing </body> tag was not found in app/layout.tsx.");
}

const browserScript = "(() => {\n  const boldPattern = /\\*\\*([^*\\r\\n](?:[^*\\r\\n]|\\*(?!\\*))*?)\\*\\*/g;\n\n  function formatTextNode(node) {\n    if (!node || node.nodeType !== Node.TEXT_NODE || !node.parentNode) return;\n    const parent = node.parentElement;\n    if (\n      !parent ||\n      parent.closest(\"script,style,pre,code,textarea,input,button,[contenteditable='true'],[data-no-inline-markdown]\")\n    ) return;\n\n    const value = node.nodeValue || \"\";\n    if (!value.includes(\"**\")) return;\n\n    boldPattern.lastIndex = 0;\n    const fragment = document.createDocumentFragment();\n    let cursor = 0;\n    let changed = false;\n    let match;\n\n    while ((match = boldPattern.exec(value)) !== null) {\n      if (!match[1].trim()) continue;\n      if (match.index > cursor) {\n        fragment.appendChild(document.createTextNode(value.slice(cursor, match.index)));\n      }\n      const strong = document.createElement(\"strong\");\n      strong.textContent = match[1].trim();\n      fragment.appendChild(strong);\n      cursor = boldPattern.lastIndex;\n      changed = true;\n    }\n\n    if (!changed) return;\n    if (cursor < value.length) {\n      fragment.appendChild(document.createTextNode(value.slice(cursor)));\n    }\n    node.parentNode.replaceChild(fragment, node);\n  }\n\n  function scan(root) {\n    if (!root) return;\n    if (root.nodeType === Node.TEXT_NODE) {\n      formatTextNode(root);\n      return;\n    }\n\n    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {\n      acceptNode(node) {\n        const parent = node.parentElement;\n        if (\n          !parent ||\n          parent.closest(\"script,style,pre,code,textarea,input,button,[contenteditable='true'],[data-no-inline-markdown]\")\n        ) return NodeFilter.FILTER_REJECT;\n        return (node.nodeValue || \"\").includes(\"**\")\n          ? NodeFilter.FILTER_ACCEPT\n          : NodeFilter.FILTER_REJECT;\n      }\n    });\n\n    const matches = [];\n    while (walker.nextNode()) matches.push(walker.currentNode);\n    for (const node of matches) formatTextNode(node);\n  }\n\n  if (!document.body) return;\n  scan(document.body);\n\n  const observer = new MutationObserver((records) => {\n    for (const record of records) {\n      if (record.type === \"characterData\") {\n        formatTextNode(record.target);\n        continue;\n      }\n      for (const node of record.addedNodes) {\n        if (node.nodeType === Node.TEXT_NODE) formatTextNode(node);\n        else if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) scan(node);\n      }\n    }\n  });\n\n  observer.observe(document.body, { childList: true, subtree: true, characterData: true });\n})();";
const scriptTag = `<script id="${marker}" dangerouslySetInnerHTML={{ __html: ${JSON.stringify(browserScript)} }} />\n`;
layout = layout.slice(0, bodyClose) + scriptTag + layout.slice(bodyClose);
writeFileSync(layoutPath, layout, "utf8");
console.log("Installed AI Markdown bold renderer in app/layout.tsx.");
