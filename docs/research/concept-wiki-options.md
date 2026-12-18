# Concept wiki and graph for ClassEcho: alternative development strategies

Date: 2026-12-18. Companion to `concept-graph.md` (what existing systems do) and to the parallel `concept-wiki-strategy.md` (one detailed plan plus red team). This file does **not** repeat that plan. It asks: *what else could we build, in what order, and what would we regret?*

Method: Matt Pocock's "design it twice" (compare two interfaces for the same module) and wayfinder (turn the open choices into ordered decision tickets with a default). Outside sources are cited by URL; anything I could not verify is marked **[unverified]**.

## 0. The seams that already exist in the code

Read from the real files (`notes.js`, `notes-core.js`, `library.js`, `supabase-setup.sql`):

- `classContext(ids)` already joins every note of the chosen classes into one string, and `askPrompt` already asks for `[HH:MM]` citations that `linkTimes`/`showSource` turn into clickable lecture-time buttons. So **evidence links already work**; any concept feature should reuse them.
- `studyAid(ids, kind)` already does "ask Gemini for JSON, parse with `parseJsonReply`, draw it ourselves" for the mind map. A concept extractor is the same pattern with a bigger schema.
- `notes-core.js` is pure functions (testable in Node); `notes.js` owns IndexedDB (`class-notes` v5) and the Gemini client; `library.js` only calls `window.cnApi`. A new module fits as **pure core + one `cnApi` method group + one new page**.
- `MODEL = "gemini-3.5-flash-lite"`; the SDK is `@google/genai@2.29.1` loaded from jsDelivr. Which structured-output parameter that version accepts is **not checked** (I could not reach jsDelivr from the sandbox; the docs name different parameters per API surface: https://ai.google.dev/gemini-api/docs/generate-content/structured-output). A fallback exists: today's prompt-JSON plus `parseJsonReply`.

## 1. Experiments (throwaway, in a scratch folder; no app file touched)

All inputs are **synthetic** (no real class notes were available to the sandbox). Treat them as order-of-magnitude, not as measurements of Kasim's classes.

| # | Question | Result |
|---|---|---|
| E1 | How many tokens is one class's notes? | A 1,400-word note is about 8.0k characters, **about 2.0k tokens** (chars/4 rule of thumb). The word count is my assumption; a real count is missing. |
| E2 | How big is an extraction reply? | 20 concepts (1 evidence quote each, some aliases) plus 28 relations (type, time, quote) is **9.9 KB, about 2.5k tokens**. So one extraction call is about 2.0k in, 2.5k out. |
| E3 | Does a name-keyed merge duplicate concepts? | On 42 surface forms of 13 real concepts ("Net present value", "NPV", "net present value (NPV)", "Std dev", "Mean"/"Average"...): lowercase+trim gives **38 nodes (25 duplicates)**; adding punctuation/parenthesis/hyphen cleanup gives 29 (16); plus plural stripping 25 (12); plus acronym-from-parenthesis 22 (**9 duplicates left, 0 wrong merges**). The leftovers are synonyms and abbreviations never defined in the text (Mean/Average, TVM, ML, Std dev, Bayesian updating). |
| E4 | Is a drawn graph too slow in the browser? | A plain force layout (O(n²), 300 iterations) in Chromium: 30 nodes 18 ms, 100 nodes 16 ms, 300 nodes 88 ms, 800 nodes 296 ms. **Layout is not a constraint** at student scale (a few hundred concepts). |

What E3 settles: **string rules alone leave about 40% duplicate nodes (9 of 22) on this sample.** The LightRAG approach (name as key plus a dedupe step: https://lightrag.github.io) only works if the dedupe step is smarter than strings. Cheapest fix: give Gemini the list of existing concept names when extracting the next class, and ask it to reuse a name or return an alias. That was **not tested** (no Gemini call from the sandbox); it is the first thing to test on real notes.

What E1/E2 settle: extraction is cheap per class (about 4.5k tokens, 1 request). The real unknown is how often it would run.

## 2. The strategies

Each is described for ClassEcho's constraints: static PWA, the user's own Gemini key, IndexedDB first, optional Supabase.

**A. Wiki-first, no Gemini extraction, no graph store.** Concept pages are built in code from what the notes already contain (headings and bold terms), with a `[[link]]` wherever another concept's name appears in a page. The graph is derived at view time from those links. Zero extra requests. Weak: links are literal string matches, so synonyms are missed (E3) and "relation types" do not exist; the wiki feels like a keyword index.

**B. Eager extraction into an IndexedDB graph.** Each time notes update (during the class), also call Gemini with a schema for concepts and relations; merge into new `concepts`/`relations` stores (DB v6). Always fresh. Costs one extra request per notes update, and notes update many times per class (**cadence not measured**); relations get re-derived from partial notes and can flip as the class goes on.

**C. Lazy extraction, cached.** Nothing runs until the student opens the Concepts page (or taps "Build concepts" on a finished class). One call per class, result cached in IndexedDB with a hash of the notes; re-extract only when the hash changes. Same stores as B, so B is a later switch, not a rewrite.

**D. Graph plus Gemini embeddings.** C, plus embedding every note chunk for semantic search and for fuzzy concept matching (this would fix the E3 leftovers). More requests, a vector index in IndexedDB, and whether embeddings are free-tier is **unverified**. GraphRAG and LightRAG both pair graphs with vectors (https://microsoft.github.io/graphrag/, https://arxiv.org/abs/2410.05779), but for a few hundred concepts a prompt that lists known names may do the same job.

**E. Backend later.** Keep the front end static, but move heavy work to Supabase (pgvector, or an edge function that holds the extraction) or to a self-hosted LightRAG/ApeRAG. ApeRAG needs Docker, PostgreSQL and about 4 GiB RAM per secondary listings **[unverified: README not read]** (https://www.producthunt.com/posts/1011960, https://lobehub.com/bg/mcp/apecloud-aperag). Conflicts with device-first privacy and the "no server" simplicity.

**F. No graph: cross-class retrieval with citations.** Extend `classContext` to a folder or "all classes", and have the answer cite `[HH:MM]` plus class name. No new storage. It does not give the wiki or graph the user asked for, but it is the **baseline** every graph option must beat (the earlier research already said: measure against whole-class answering). MothRag's graph-free proof-tree idea points the same way (https://github.com/juliangeymonat-jpg/mothrag, early project, self-reported benchmarks).

**H. Glossary only (extra option I added).** Per class, ask Gemini for a flat list: term, one-sentence definition, lecture time. No relations. Cross-class pages group the same term. Gives the wiki's reading value with the least trust risk, because a wrong relation is the main way a graph lies.

**G. Build order (applies to any of the above).**
- G1 UI-first on fake data: draw the Concepts page and graph from a hard-coded JSON file (Pocock's prototype idea). Fast feedback on whether it feels useful; nothing about extraction quality.
- G2 Extraction-first: build the extractor and look at its raw JSON on real notes before any UI. Answers "is the data good?" first; nothing visible for a while.
- G3 Search-first: ship F, then grow the index into a wiki. Most useful at every step, but the graph arrives last and may never.

## 3. Option matrix

Weights add to 100. Scores 1 (bad) to 5 (good) so "effort" and "risk" are already inverted: 5 means cheap or safe. Total = (sum of weight × score) / 5, so the best possible is 100.

| Criterion (weight) | A wiki, no extraction | B eager graph | C lazy graph | D graph + embeddings | E backend | F retrieval only | H glossary only |
|---|---|---|---|---|---|---|---|
| User value for the stated goal (25) | 2 | 4 | 4 | 4 | 4 | 3 | 3 |
| Effort, one maintainer (15) | 5 | 3 | 3 | 2 | 1 | 4 | 4 |
| Gemini request/token cost (10) | 5 | 2 | 4 | 2 | 3 | 4 | 4 |
| Failure modes and trust (15) | 3 | 3 | 3 | 3 | 3 | 4 | 4 |
| Privacy (5) | 5 | 4 | 4 | 3 | 2 | 4 | 4 |
| Offline/device-only fit (5) | 5 | 4 | 4 | 3 | 2 | 4 | 4 |
| Reversibility (10) | 5 | 3 | 4 | 2 | 2 | 5 | 5 |
| Fit with existing code (15) | 4 | 4 | 4 | 2 | 2 | 5 | 4 |
| **Weighted sum** | 380 | 340 | 370 | 275 | 260 | 400 | 385 |
| **Score /100** | **76** | **68** | **74** | **55** | **52** | **80** | **77** |

Arithmetic for C as an example: 25×4 + 15×3 + 10×4 + 15×3 + 5×4 + 5×4 + 10×4 + 15×4 = 100+45+40+45+20+20+40+60 = 370; 370/5 = 74.

How to read it honestly:
- The matrix rewards cheap and safe, so F and H win. It under-weights the fact that the user **asked for a wiki-style graph**. If the "value" weight goes to 40 (effort 10, cost 5, fit 10, others unchanged): C = (160+30+20+45+20+20+40+40)/5 = 75, F = (120+40+20+60+20+20+50+50)/5 = 76, H = (120+40+20+60+20+20+50+40)/5 = 74, B = (160+30+10+45+20+20+30+40)/5 = 71, A = 68. So **F and C are within one point and the ranking depends on one weight.** That is the real decision (Ticket D1 below), and it is why the path builds F first and C second rather than choosing.
- Quota cost for B vs C: extraction is about 4.5k tokens and 1 request per run (E1, E2). C runs once per class (1 request). B runs once per notes update; if notes update about 6 times in a class (assumption), that is 6 requests per class. The free-tier daily request limits I quoted earlier (flash-lite about 500/day, newer flash models about 20/day) came from third-party pages and are **[unverified]**; check AI Studio. At 20/day, B uses 6 of them per class, C uses 1.
- Trust (all graph options score 3): E3 shows duplicate nodes from synonyms, and the relation types are the model's judgement. Mitigation common to all: no edge without a stored quote and lecture time, and the edge is clickable to the source.

### Build-order comparison (G)

| | G1 UI-first, fake data | G2 Extraction-first | G3 Search-first |
|---|---|---|---|
| First visible value | day 1 (mock) | late | day 1 (real) |
| Learns whether data is good | no | yes | partly |
| Risk of throwaway UI | high | low | low |
| Fits "design it twice" | yes: compare two page layouts | yes: compare two extractors | no |

## 4. Two competing interfaces for the core module

The module must hide: extraction prompt, schema, validation (drop unknown relation types, drop edges without evidence), name normalisation and merge, storage, staleness. The UI should know almost none of it.

**Design 1: store-shaped (wide, shallow).** The module is a typed graph store; the caller orchestrates.

```js
conceptStore.putConcept({ name, aliases, summary })
conceptStore.putRelation({ from, to, type, evidence })
conceptStore.concepts(scope)            // [{id,name,aliases,classIds}]
conceptStore.relations(scope)
conceptStore.evidence(conceptId)        // [{classId,time,quote}]
extractor.run(classId)                  // raw JSON -> caller validates and calls put*
```

**Design 2: question-shaped (deep, narrow).** The module answers the questions the UI actually asks; extraction, merge and staleness are internal.

```js
const book = createConceptBook({ extract, store, now })   // extract: (classText, knownNames) => rawJson  (injected seam)
await book.ensure(classIds)             // extract+merge only the classes whose notes changed
book.page(name)       // { title, aliases, summary, evidence:[{classId,time,quote}], related:[{name,type,evidence}] }
book.graph(scope)     // { nodes:[{id,label,degree}], edges:[{from,to,type}] }  already validated
book.find(text)       // [{name, why}]
```

| | 1 store-shaped | 2 question-shaped |
|---|---|---|
| Depth (behaviour per unit of interface) | shallow: 6 verbs, each tiny | deep: 4 verbs hide extraction, merge, validation, staleness |
| Testability | pure store is easy; the real logic (validate, merge) lives in the caller and is hard to test | one seam (`extract`) can be faked with canned JSON; tests assert on `page` and `graph` outputs, no Gemini needed |
| What UI code must know | relation types, evidence rules, merge timing, when to re-extract | page shape only |
| Cost of changing strategy (B to C, add embeddings) | callers change | only `ensure` internals change |
| Weakness | leaks every decision into `library.js` | one larger module; `ensure` needs a clear failure contract (partial results) |

**Pick Design 2.** The strategy choices (eager vs lazy, strings vs embeddings) all live behind `ensure` and `find`, so this interface keeps options B, C and D open. The injected `extract` function is the seam; the real one calls Gemini through the existing client, the test one returns canned JSON. Pure parts (validate, normalise, merge, graph from relations) go in `notes-core.js`; IndexedDB access stays in `notes.js` behind `cnApi.concepts.*`.

## 5. Decision tickets (wayfinder style), in order

Each ticket: question, options, default, how to settle it.

- **D1. What is the goal?** (a) browse a wiki, (b) ask cross-class questions, (c) both. Default: (c), but ship (b)'s baseline first because it is nearly free. Settle: ask Kasim (already an open grilling question).
- **D2. Where does the data live?** device only / Supabase from day one. Default: device (IndexedDB v6, two stores), sync later by adding two tables beside `class_reminders`. Reversible either way.
- **D3. When does extraction run?** eager / lazy / manual button. Default: lazy plus a manual "Rebuild" per class (option C). Settle: count real notes-update cadence per class.
- **D4. How are duplicates handled?** strings only / known-names in the prompt / embeddings. Default: normalise strings (E3: cuts 25 to 12) then pass known names to Gemini, with a manual merge button. Settle: run extraction on 3 real classes and count duplicates.
- **D5. Which relation types?** the six (is-a, part-of, prerequisite-of, contrasts-with, example-of, used-in) / fewer / free text. Default: start with **three** (prerequisite-of, part-of, contrasts-with) plus "related"; add the rest when real notes demand them. Settle: 3 real classes.
- **D6. Structured output method?** schema parameter / JSON in prompt. Default: prompt JSON plus `parseJsonReply` first (works today), switch to a schema once the SDK parameter is checked in the browser. Settle: a 10-line test in the live app.
- **D7. What does the graph view show?** all concepts / one concept's neighbours / one class. Default: neighbours of the chosen concept (readable at any size; layout is cheap per E4).
- **D8. How do we judge success?** Default: 5 real questions across 2 to 3 classes, answered by F and by the graph path; the graph option stays only if it wins on evidence quality, not on looks.
- **D9. Backend?** Default: no. Revisit only if lazy extraction hits quota or the graph exceeds a few thousand concepts.

## 6. Recommended path

**Path: F as baseline, then C (lazy graph) behind Design 2, then graph view; glossary-first data model; no backend, no embeddings.**

Why: it is the only path that is useful at every step, keeps reversal cheap (F needs no storage; C's stores are two tables), and gives a fair test of whether a graph beats whole-notes answering (D8).

**Slice 1: Concepts for one class (H inside C).** Pure core: schema, `validate`, `normalise`, `buildPage`, tested in Node with canned JSON. Seam: `extract`. Gemini returns concepts only (name, aliases, one-sentence summary, evidence time and quote). IndexedDB v6 `concepts` store. UI: a "Concepts" page listing concepts of the open class; each evidence time opens the existing transcript viewer. Done when 5 concepts from a real class each open the right lecture moment.

**Slice 2: Relations and cross-class merge.** Add relations (three types plus "related"), no edge without a quote. Extraction receives the known concept names so Gemini reuses names or returns an alias; merge by normalised name plus alias. Concept pages gain "Related" and "Also appears in" (backlinks). Done when the same concept from two real classes is one page and the duplicate count on 3 real classes is under 15%.

Then: graph view of one concept's neighbours (slice 3), baseline comparison run (D8), and only then Supabase sync.

## 7. Evidence still missing

- Real notes: token size per real class, duplicates after the known-names prompt, extraction quality on Telugu or mixed Telugu/English.
- Notes-update cadence per class (decides B vs C cost).
- Current free-tier request limits for the extraction model, and whether embeddings are free.
- Which structured-output parameter `@google/genai@2.29.1` accepts (jsDelivr was blocked from the sandbox).
- Whether students actually browse a wiki or just ask questions (D1).
- ApeRAG's own README (still unread; its facts above are secondary).

## 8. What would change my mind

- If real notes give under 10% duplicates with strings only, skip the known-names step.
- If extraction on real notes gives relations that are wrong more than about 1 in 5 when spot-checked, drop relations and ship the glossary (H) with backlinks.
- If the 5-question test shows F answers as well as the graph path, stop at F plus the glossary.
- If a student routinely has hundreds of classes or shares a graph between people, then E (backend) and D (embeddings) become worth their cost.
- If free-tier limits are as low as 20/day for the model that extracts well, switch to a smaller model for extraction or run it only from the manual button.

## Sources

- https://microsoft.github.io/graphrag/
- https://arxiv.org/abs/2410.05779
- https://lightrag.github.io
- https://github.com/juliangeymonat-jpg/mothrag
- https://ai.google.dev/gemini-api/docs/generate-content/structured-output
- https://www.producthunt.com/posts/1011960 (secondary, ApeRAG)
- https://lobehub.com/bg/mcp/apecloud-aperag (secondary, ApeRAG)
