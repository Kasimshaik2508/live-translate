# Research: a concept wiki and graph for ClassEcho

Date: 2026-12-18. Method: the `research` skill from mattpocock/skills (primary sources first, every claim cited, secondary sources flagged).

**Question.** What do existing graph-RAG systems do that we should copy, skip or avoid when adding a concept wiki and relationship graph (with lecture-time evidence) to ClassEcho, a static browser app that calls Gemini with the user's own key?

## Findings

### 1. Microsoft GraphRAG: the reference pipeline (primary)
- Indexing splits text into units, uses an LLM to extract entities, relationships and (optionally) claims, then runs the Hierarchical Leiden algorithm to find communities. Source: https://docsearch.algolia.com/mcp/docs/repo/microsoft/graphrag (index of the official repo docs).
- It offers four search modes: Global (holistic questions, via community summaries), Local (a specific entity, fanning out to neighbours), DRIFT (Local plus community context) and Basic (plain top-k vector search). The docs also say out-of-the-box results may not be best and strongly recommend prompt tuning. Source: https://microsoft.github.io/graphrag/
- A cost-focused paper notes the graph index links each text chunk to its extracted entities and relationships, and Local search pulls context in the order seed entities, relationships, text chunks. Source: https://arxiv.org/pdf/2502.09304 (KET-RAG; describes GraphRAG, secondary).
- **For ClassEcho:** copy the chunk-to-entity link (it is our "evidence": class, lecture time, quote) and the Local-search idea (concept, then neighbours, then source lines). Skip community detection and summaries in v1: a student's graph is small and the extra LLM calls cost quota.

### 2. LightRAG: graph plus vectors with cheap updates (primary)
- Dual-level retrieval (specific entities and broader themes), graph structures combined with vectors, and an incremental update algorithm so new data can be integrated without rebuilding. Source: https://arxiv.org/abs/2410.05779
- Entities use their names as the only index key; a deduplication step identifies and merges identical entities and relations from different text segments. New documents go through the same indexing steps and are merged into the existing graph's nodes and edges. Source: https://lightrag.github.io
- **For ClassEcho:** name-keyed concepts with a merge step is the right model for cross-class duplicates ("mean" in two classes becomes one concept). Re-extract only the class that changed.

### 3. ApeRAG: a server platform (secondary only)
- I could not read the ApeRAG README: GitHub fetches were rate-limited twice. What follows comes from secondary listings and should be treated as unverified.
- Its Product Hunt page says it started from LightRAG and added knowledge-base isolation, concurrency, multi-process deployment and agent support, with five indexes (Graph, Vector, Full-text, Summary, Vision). Source: https://www.producthunt.com/posts/1011960
- A registry listing gives minimum requirements of 2 CPU cores, 4 GiB RAM and Docker, and says it needs a PostgreSQL connection. Source: https://lobehub.com/bg/mcp/apecloud-aperag
- **For ClassEcho:** it cannot run inside a static app. The one idea worth keeping is isolation between collections, which matches our "Scope" (this class, a folder, everything).

### 4. MothRag: graph-free multi-hop answering (primary README, early project)
- A Python package for multi-hop question answering over documents that returns a proof tree for each answer. Updates re-embed only the changed documents. It extracts OpenIE triples internally for re-scoring, but its README does not describe a persistent graph, ontology or wiki. Early-stage (35 stars, 20 commits); benchmark numbers are self-reported. Source: https://github.com/juliangeymonat-jpg/mothrag
- **For ClassEcho:** copy the proof-tree idea as a visible "how this answer was found" path (concepts and lecture times). Do not rely on its benchmarks.

### 5. Gemini structured output (primary)
- Gemini can be constrained to a JSON Schema. Asking for JSON only in the prompt is not guaranteed to give JSON and nothing else; passing a schema gives a more deterministic response. Source: https://ai.google.dev/gemini-api/docs/structured-output?lang=rest
- Google announced JSON Schema support for all actively supported Gemini models, and the API preserves the schema's property order for Gemini 2.5 models and beyond. Source: https://blog.google/technology/developers/gemini-api-structured-outputs/
- The docs show different parameter names on different API surfaces (for example `responseFormat.text.mimeType/schema` for generateContent in JavaScript, and `response_format` for the Interactions API). Source: https://ai.google.dev/gemini-api/docs/generate-content/structured-output
- **For ClassEcho:** the mind map and flashcards currently ask for JSON in the prompt and then strip fences. A schema would make that more reliable, and concept extraction needs it. Which parameter name our CDN-loaded SDK version accepts is **not yet checked**.

## What this changes in the plan
1. v1 = extraction, concept pages, relation edges with evidence, a drawn graph. No communities, no vectors.
2. Every relation stores evidence (class, lecture time, quote). No evidence, no edge.
3. Concepts keyed by normalised name, with an alias list and a manual merge.
4. Extraction uses a JSON Schema and a fixed list of relation types; validate and drop anything outside it.
5. Re-extract per changed class only.
6. Measure before replacing the current whole-class answers: 5 real questions across 2 or 3 classes.

## Open questions (not answered by this research)
- ApeRAG's own README (primary source not read).
- Free-tier request limits for the models we would use for extraction, and whether structured output changes them.
- Whether Gemini's embedding models are on the free tier (only needed if we add semantic search later).
- Extraction quality on Telugu or mixed Telugu/English notes. This needs a trial on real notes.
- Whether a fixed set of six relation types is enough for real classes.
