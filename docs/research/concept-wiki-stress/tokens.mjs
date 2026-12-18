// Estimates. chars/4 ≈ tokens is a rough rule for English; Telugu/code-mixed uses MORE tokens (unmeasured here).
const notesPromptChars=1400; // measured: notesPrompt template ≈ 1.4k chars (read from notes-core.js lines 133-156)
const classes={lecture60:{notesChars:9000},lecture90:{notesChars:14000}};
const extractTemplate=1800; // proposed extraction prompt incl. schema, chars (estimate)
const outPerConcept=60, conceptsPerClass=25, relsPerClass=30, outPerRel=40; // tokens, estimate
const tok=c=>Math.round(c/4);
for(const [k,v] of Object.entries(classes)){
  const inTok=tok(extractTemplate+v.notesChars);const outTok=conceptsPerClass*outPerConcept+relsPerClass*outPerRel;
  console.log(k,{requestsPerClass:1,inputTokens:inTok,outputTokens:outTok});
}
// Cross-class merge: send only new names vs existing names list (names ~ 4 tokens each)
for(const n of [1,10,50]){const existing=n*25*0.7; // ~30% overlap across classes
  const nameList=Math.round(existing*5);console.log({classes:n,totalConcepts:Math.round(n*25*0.7),mergeCallInputTokensIfWholeListSent:nameList+500,
   wholeClassContextTokensToday:Math.round(n*14000/4)});}
// IDB write volume for one class, bytes
const c=25,r=30,per=400; console.log("graph bytes per class ≈",(c+r)*per,"B; 50 classes ≈",Math.round(50*(c+r)*per/1024),"KB");
