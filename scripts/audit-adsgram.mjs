import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const roots = ["app", "src", "supabase"];
const extensions = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".sql"]);
const pattern = /adsgram|подтверждаем просмотр|начислен|onReward|\breward\b|quota|extra.?request|additional.?request|ai.?request/i;
const files = [];
function walk(dir) {
  let entries = [];
  try { entries = readdirSync(dir); } catch { return; }
  for (const name of entries) {
    const full = join(dir, name);
    let st;
    try { st = statSync(full); } catch { continue; }
    if (st.isDirectory()) walk(full);
    else if (extensions.has(full.slice(full.lastIndexOf(".")))) files.push(full);
  }
}
for (const root of roots) walk(root);
let printed = 0;
console.log("ADSGRAM AUDIT START");
for (const file of files) {
  let lines;
  try { lines = readFileSync(file, "utf8").split(/\r?\n/); } catch { continue; }
  const hits = [];
  for (let i = 0; i < lines.length; i++) if (pattern.test(lines[i])) hits.push(i);
  if (!hits.length) continue;
  console.log("\n### " + relative(process.cwd(), file) + " (" + hits.length + " matches)");
  let lastEnd = -1;
  for (const i of hits) {
    const start = Math.max(0, i - 2), end = Math.min(lines.length - 1, i + 2);
    if (start <= lastEnd) continue;
    console.log(lines.slice(start, end + 1).map((line, n) => String(start+n+1).padStart(4) + ": " + line).join("\n"));
    console.log("---");
    lastEnd = end;
    if (++printed >= 120) { console.log("OUTPUT LIMIT REACHED"); break; }
  }
  if (printed >= 120) break;
}
console.log("ADSGRAM AUDIT END; snippets=" + printed + "; filesScanned=" + files.length);
