import {validate} from "./validate.mjs";
let r=1;const rnd=()=> (r=(r*1664525+1013904223)>>>0)/4294967296;
const pick=a=>a[Math.floor(rnd()*a.length)];
const junk=[null,undefined,0,-1,NaN,"",[], {}, "x".repeat(5000),"<img src=x onerror=alert(1)>","__proto__","constructor",{toString(){throw 1}},[1,2],true];
const T="the mitochondria makes ATP. photosynthesis happens in chloroplast";
let crashes=0,ok=0,bad=0,htmlLeak=0,N=20000,groundedFalse=0;
for(let i=0;i<N;i++){
  const mk=()=>({name:pick([...junk,"Mitochondria","ATP","Chloroplast"]),summary:pick(junk),time:pick([...junk,642]),quote:pick([...junk,"the mitochondria makes ATP","invented"])});
  const raw=rnd()<.15?pick(["{","[]","null","```json\n{\"concepts\":[]}\n```","{\"concepts\":\"x\"}",'{"__proto__":{"a":1},"concepts":[]}']):{concepts:Array.from({length:Math.floor(rnd()*8)},mk),relations:Array.from({length:Math.floor(rnd()*8)},()=>({from:pick([...junk,"Mitochondria","ATP"]),to:pick([...junk,"ATP","Chloroplast"]),type:pick(["is-a","used-in","likes",...junk]),quote:pick([...junk,"the mitochondria makes ATP","invented"])}))};
  try{const v=validate(typeof raw==="string"?raw:JSON.stringify(raw),{transcript:T});v.ok?ok++:bad++;if(v.ok){for(const c of v.concepts)if(/<img/.test(c.name))htmlLeak++;for(const x of v.relations)if(!x.grounded)groundedFalse++}}catch(e){crashes++;if(crashes<4)console.log("CRASH",String(e).slice(0,100))}
}
console.log({N,ok,rejected:bad,crashes,conceptNamesStillContainingHtml:htmlLeak,ungroundedRelationsKept:groundedFalse});
console.log("Note: names with HTML pass the validator by design; safety comes from textContent/SVG escaping at render time, tested separately.");
