import {readFileSync,readdirSync,statSync} from "node:fs";
import {join,relative} from "node:path";
const roots=["app","src"];const files=[];
function walk(d){let es=[];try{es=readdirSync(d)}catch{return}for(const n of es){const p=join(d,n);let st;try{st=statSync(p)}catch{continue}if(st.isDirectory())walk(p);else files.push(p)}}
for(const r of roots)walk(r);
const re=/(Adsgram|adsgram|onReward|onComplete|adNote|setAdNote|grantAdsGramCredit|dvn_grant_adsgram_credit)/;
for(const f of files){let a;try{a=readFileSync(f,"utf8").split(/\r?\n/)}catch{continue}const ix=[];for(let i=0;i<a.length;i++)if(re.test(a[i]))ix.push(i);if(ix.length)console.log("INDEX "+relative(process.cwd(),f)+" "+JSON.stringify(ix.map(i=>[i+1,a[i]])));}
for(const [f,s,e] of [["src/App.tsx",105,175],["src/server/store.ts",90,130],["app/api/adsgram/reward/route.ts",1,30],["src/hooks/useTelegram.ts",1,100]]){
 let a;try{a=readFileSync(f,"utf8").split(/\r?\n/)}catch{continue}
 console.log("EXCERPT "+f+" "+JSON.stringify(a.slice(s-1,e)));
}
