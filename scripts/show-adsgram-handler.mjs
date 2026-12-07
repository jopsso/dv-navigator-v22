import {readFileSync} from "node:fs";
for(const [f,s,e] of [["src/components/AskAiTab.tsx",100,170],["src/App.tsx",500,720],["src/server/telegram-auth.ts",1,150]]){
 let a;try{a=readFileSync(f,"utf8").split(/\r?\n/)}catch{console.log("MISSING "+f);continue}
 console.log("EXCERPT "+f+" "+JSON.stringify(a.slice(s-1,e)));
}
