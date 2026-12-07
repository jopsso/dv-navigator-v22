import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const roots=["app","src"];
const extensions=new Set([".ts",".tsx",".js",".jsx",".mjs"]);
const re=/(adsgram|reward|adNote|setAdNote|credit|quota|onReward|onComplete|initData|Authorization|Bearer|dvn_grant_adsgram_credit)/i;
const files=[];
function walk(dir){ let entries=[]; try{entries=readdirSync(dir)}catch{return}
 for(const name of entries){const full=join(dir,name);let st;try{st=statSync(full)}catch{continue}
 if(st.isDirectory())walk(full);else if(extensions.has(full.slice(full.lastIndexOf("."))))files.push(full);}
}
for(const root of roots)walk(root);
console.log("ADSGRAM SOURCE INSPECTION START files="+files.length);
for(const file of files){
 let lines;try{lines=readFileSync(file,"utf8").split(/\r?\n/)}catch{continue}
 const hits=[];for(let i=0;i<lines.length;i++)if(re.test(lines[i]))hits.push(i);
 if(!hits.length)continue;
 console.log("\n===== "+relative(process.cwd(),file)+" ("+lines.length+" lines; "+hits.length+" keyword hits) =====");
 if(file.endsWith("src/App.tsx")){
  console.log("APP KEYWORD INDEX:");
  for(const i of hits)console.log(String(i+1).padStart(4)+": "+lines[i].slice(0,240));
 }
 const windows=[];
 for(const i of hits){const s=Math.max(0,i-8),e=Math.min(lines.length-1,i+15);const p=windows[windows.length-1];if(p&&s<=p[1]+1)p[1]=Math.max(p[1],e);else windows.push([s,e]);}
 let total=0;
 for(const [s,e] of windows){
  const block=lines.slice(s,e+1).map((x,n)=>String(s+n+1).padStart(4)+": "+x).join("\n");
  console.log(block+"\n---");total+=e-s+1;if(total>220){console.log("FILE TRUNCATED");break;}
 }
}
console.log("ADS GRAM SOURCE INSPECTION END");
