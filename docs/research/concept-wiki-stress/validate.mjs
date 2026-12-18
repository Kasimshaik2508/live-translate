// Candidate validator (would live in notes-core.js). Fuzzed below.
export const REL=["is-a","part-of","prerequisite-of","contrasts-with","example-of","used-in"];
export const norm=s=>String(s??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu," ").replace(/\s+/g," ").trim();
export function validate(raw,{transcript="",maxC=60,maxR=120}={}){
  let o; try{o=typeof raw==="string"?JSON.parse(raw.replace(/^```(?:json)?|```$/gm,"")):raw}catch{return{ok:false,reason:"json"}}
  if(!o||typeof o!=="object"||Array.isArray(o))return{ok:false,reason:"shape"};
  const cs=Array.isArray(o.concepts)?o.concepts.slice(0,maxC):[],rs=Array.isArray(o.relations)?o.relations.slice(0,maxR):[];
  const byKey=new Map();
  for(const c of cs){if(!c||typeof c!=="object")continue;const name=String(c.name??"").trim().slice(0,80),k=norm(name);if(!k||byKey.has(k))continue;
    const t=Number.isFinite(+c.time)?+c.time:null;byKey.set(k,{name,key:k,summary:String(c.summary??"").slice(0,300),time:t,quote:String(c.quote??"").slice(0,200)})}
  const rels=[];const seen=new Set();
  for(const r of rs){if(!r||typeof r!=="object")continue;const a=norm(r.from),b=norm(r.to),type=r.type;
    if(!byKey.has(a)||!byKey.has(b)||a===b||!REL.includes(type))continue;
    const q=String(r.quote??"").slice(0,200).trim();
    const grounded=!!q&&norm(transcript).includes(norm(q)); // evidence must really appear in class text
    const id=a+"|"+type+"|"+b;if(seen.has(id))continue;seen.add(id);rels.push({a,b,type,quote:q,grounded})}
  return{ok:true,concepts:[...byKey.values()],relations:rels}}
