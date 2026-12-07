import {readFileSync} from "node:fs";
const targets=[
 ["src/components/AskAiTab.tsx",1,280],
 ["src/App.tsx",250,285],
 ["src/server/request-auth.ts",1,240],
 ["src/server/store.ts",1,130],
 ["app/api/adsgram/reward/route.ts",1,40]
];
for(const [f,s,e] of targets){let a;try{a=readFileSync(f,"utf8").split(/\r?\n/)}catch{console.log("MISSING "+f);continue}
console.log("EXACT "+f+" "+JSON.stringify(a.slice(s-1,e)));
}
