import { readFileSync } from "node:fs";

const targets = [
  ["src/App.tsx", /(adsgram|reward|adNote|credit|quota|ai_credits|onReward)/i],
  ["src/server/store.ts", /(grantAdsGramCredit|adsgram|ai_credits_left)/i],
  ["app/api/adsgram/reward/route.ts", /.*/],
  ["src/hooks/useTelegram.ts", /(Adsgram|WebApp|initData)/i],
];
for (const [file, pattern] of targets) {
  let lines;
  try { lines = readFileSync(file, "utf8").split(/\r?\n/); } catch { console.log("\nMISSING "+file); continue; }
  console.log("\n===== FILE "+file+" lines="+lines.length+" =====");
  const hits = [];
  for (let i=0;i<lines.length;i++) if (pattern.test(lines[i])) hits.push(i);
  if (file.endsWith("route.ts")) {
    console.log(lines.map((x,i)=>String(i+1).padStart(4)+": "+x).join("\n"));
    continue;
  }
  const ranges = [];
  for (const i of hits) {
    const s=Math.max(0,i-12), e=Math.min(lines.length-1,i+16);
    const prev=ranges[ranges.length-1];
    if (prev && s<=prev[1]+1) prev[1]=Math.max(prev[1],e);
    else ranges.push([s,e]);
  }
  let count=0;
  for (const [s,e] of ranges) {
    const block=lines.slice(s,e+1).map((x,n)=>String(s+n+1).padStart(4)+": "+x).join("\n");
    console.log(block+"\n---");
    count += e-s+1;
    if (count>360) { console.log("TRUNCATED"); break; }
  }
}
