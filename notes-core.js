// notes-core.js — the "pure logic" of the Class Notes add-on.
//
// WHY a separate file: these functions only take text/numbers in and give text/numbers
// out. They never touch the page, the database or Gemini. That makes them easy to test
// (we run them in Node) and easy to explain: this file = "what we ask Gemini and how we
// slice/format text"; notes.js = "how it plugs into the app".

// ---------- small text helpers ----------

export function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Gemini replies in Markdown (## headings, - bullets, **bold**). The page shows HTML, so we
// convert a small subset. We ESCAPE first so nothing Gemini (or a teacher's words) says can
// inject HTML/JS into the page — this is a basic XSS protection step.
export function renderMarkdown(md) {
  const lines = escapeHtml(md).split("\n");
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`(.+?)`/g, "<code>$1</code>");
  let html = "";
  let inList = false;
  const closeList = () => { if (inList) { html += "</ul>"; inList = false; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^(#{1,4})\s+(.*)/))) {
      closeList();
      const level = Math.min(m[1].length + 2, 6); // "#" -> h3 so it sits under the card title
      html += `<h${level}>${inline(m[2])}</h${level}>`;
    } else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) {
      if (!inList) { html += "<ul>"; inList = true; }
      html += `<li>${inline(m[1])}</li>`;
    } else if (!line.trim()) {
      closeList();
    } else {
      closeList();
      html += `<p>${inline(line)}</p>`;
    }
  }
  closeList();
  return html;
}

// ---------- time helpers (for "what did I miss between 10:15 and 10:40") ----------

const pad = (n) => String(n).padStart(2, "0");

// "10:15" -> 615 (minutes since midnight). Returns null if it isn't a valid HH:MM.
export function hhmmToMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

export function minutesOfDay(ts) {
  const d = new Date(ts);
  return d.getHours() * 60 + d.getMinutes();
}

export function fmtTime(ts) {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// "2026-11-03" in the device's local time. Used to tell apart days of the same class.
export function dateKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Keep only the saved lines whose time of day falls inside [from, to] (inclusive).
// WHY the optional date: a class can now continue over several days ("Continue a previous
// class"), and 10:15 on Monday is not 10:15 on Tuesday. With a date, we only look at that day.
export function filterByTimeRange(chunks, fromHHMM, toHHMM, date = "") {
  const from = hhmmToMinutes(fromHHMM), to = hhmmToMinutes(toHHMM);
  if (from === null || to === null || from > to) return [];
  return chunks.filter((c) => {
    if (date && dateKey(c.ts) !== date) return false;
    const m = minutesOfDay(c.ts);
    return m >= from && m <= to;
  });
}

// Turn saved lines into "[10:15] text" lines — the timestamp helps Gemini (and us) place things.
export function transcriptText(chunks) {
  return chunks.map((c) => `[${fmtTime(c.ts)}] ${c.text}`).join("\n");
}

// ---------- database helpers (used by the online/Supabase storage) ----------

// The page uses camelCase names (sessionId); the database uses snake_case (session_id).
// COLS lists only the names that differ; toRow / fromRow translate in each direction.
export const COLS = {
  sessions: { startedAt: "started_at", endedAt: "ended_at", folderId: "folder_id" },
  folders: {},
  reminders: { sessionId: "session_id", dueText: "due_text" },
  files: { sessionId: "session_id", folderId: "folder_id" },
  chunks: { sessionId: "session_id" },
  notes: { sessionId: "session_id", fromTs: "from_ts", toTs: "to_ts", toChunkId: "to_chunk_id" },
};

export const toRow = (kind, obj) =>
  Object.fromEntries(Object.entries(obj).map(([k, v]) => [COLS[kind][k] ?? k, v]));

// Also drops user_id: the page never needs it (the database fills it in and filters by it).
export function fromRow(kind, row) {
  const back = Object.fromEntries(Object.entries(COLS[kind]).map(([js, db]) => [db, js]));
  const out = {};
  for (const [k, v] of Object.entries(row)) if (k !== "user_id") out[back[k] ?? k] = v;
  return out;
}

// The database returns at most 1000 rows per request, and a long class has more lines than that.
// So we ask page by page (1000 at a time) until a page comes back short.
// buildQuery(from, to) must return a promise of { data, error }.
export async function pageAll(buildQuery, size = 1000) {
  const rows = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await buildQuery(from, from + size - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) return rows;
  }
}

// ---------- the prompts (this is the "brain" of the agent) ----------

// 1) Live notes. We pass the tail of the previous notes so Gemini continues under the same
//    headings instead of starting over every 2 minutes.
// `kind` is "class" (default) or "meeting": a meeting gets decisions and action items instead of
// definitions and homework. Everything else (continuity, "only what was said") is identical.
export function notesPrompt(newTranscript, previousNotesTail = "", kind = "class") {
  const meeting = kind === "meeting";
  const setting = meeting ? "meeting" : "class";
  const speaker = meeting ? "the people in the meeting" : "the teacher";
  const focus = meeting
    ? `- Include key points, numbers, dates and names that were mentioned. Add a "### Decisions" list and a "### Action items" list (who and by when, only if they were said) ONLY if decisions or tasks were actually stated.`
    : `- Include definitions, formulas, examples and any homework / deadlines / exam hints the teacher mentions (put those under "### To do" only if actually mentioned).`;
  return `You are a careful note-taker sitting in a live ${setting}.
Below is the newest part of the ${setting} transcript (speech converted to text and translated, one line per phrase, prefixed with the time). It may have recognition or translation mistakes.

Write concise ${meeting ? "meeting" : "study"} notes in English, in Markdown.

Rules:
- Group by topic using "##" headings, then short bullet points. Bold the key terms.
${focus}
- Write ONLY what ${speaker} actually said. Do not add outside knowledge and do not invent anything.
- End each bullet with the time it was said in round brackets, like (10:42), copied from the time at the start of the transcript line it came from. If a bullet joins several lines, use the first line's time. Never make a time up.
- Skip small talk and repeated filler.
- If the topic continues from the previous notes, continue under the same heading name instead of repeating the whole heading.
- Output only the notes, nothing else.

${previousNotesTail ? `PREVIOUS NOTES (for continuity, do not repeat them):\n${previousNotesTail}\n\n` : ""}NEW TRANSCRIPT:
${newTranscript}`;
}

// 2) Questions. Two labelled sections so the student always knows what the TEACHER said
//    versus what the AI is adding from general knowledge.
export function askPrompt(classContext, question) {
  return `You are a study assistant for a student. Below are the notes taken in their class(es) or meeting(s). The student was sometimes distracted and missed parts, so the notes may be incomplete.

Answer the student's question using this exact structure:

**From class**
What the notes say about this. If the class notes do not cover it, say so plainly in one line. Never present anything here that is not in the notes.

**Beyond the class**
Extra explanation from general knowledge that helps answer the question. This part was NOT said in class — keep it clearly separate, accurate and short.

When a point under "From class" comes from a bullet that ends with a time like (10:42), end that sentence with the same time in square brackets, like [10:42], so the student can check it. Use only times that appear in the notes. Never invent a time, and put none under "Beyond the class".

Keep the whole answer clear and concise.

CLASS NOTES:
${classContext || "(no notes saved yet)"}

QUESTION: ${question}`;
}

// 3) Catch-up for a time window.
export function catchupPrompt(transcript, fromHHMM, toHHMM) {
  return `A student was not listening between ${fromHHMM} and ${toHHMM} in class. Below is the saved transcript from that window (translated to text, may contain small errors).

Summarise what was taught, in English, as short bullet points in the order it happened. Use only what is in the transcript. End with one line starting "Review:" naming the most important thing to go back to.

TRANSCRIPT:
${transcript}`;
}

// ---------- study aids: parsing the model's JSON and drawing a mind map ----------
// WHY we draw the mind map ourselves: if Gemini drew the SVG, boxes would overlap and some would run off the
// edge. Instead Gemini only returns the OUTLINE (a tree of short titles) and this code does the layout, so the
// picture is always neat and always safe (we escape every title; nothing from the model is pasted in as markup).

// Pull the first JSON object/array out of a reply (models sometimes wrap it in ``` fences or add a sentence).
export function parseJsonReply(raw) {
  const text = String(raw ?? "").replace(/```(?:json)?/gi, "");
  const a = text.search(/[\[{]/);
  if (a < 0) throw new Error("Gemini did not send a list I could read. Press the button again.");
  const close = text[a] === "[" ? "]" : "}";
  const b = text.lastIndexOf(close);
  if (b < a) throw new Error("Gemini's reply was cut off. Press the button again.");
  try { return JSON.parse(text.slice(a, b + 1)); }
  catch { throw new Error("Gemini's reply was not in the right format. Press the button again."); }
}

const MAP_COLOURS = [["#e0e7ff", "#6366f1"], ["#dcfce7", "#22a05a"], ["#fef3c7", "#d9930d"], ["#fce7f3", "#d6417f"], ["#cffafe", "#0e9bb5"], ["#ede9fe", "#7c4fe0"], ["#ffedd5", "#e0742a"], ["#e2e8f0", "#64748b"]];
const escXml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clipText = (t, n) => { t = String(t ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
// Rough text width at 16px: wide scripts (Telugu, Hindi…) take more room than Latin letters.
const textWidth = (t) => [...t].reduce((w, ch) => w + (ch > "\u0900" ? 15 : 8.6), 0);

export function mindMapSvg(tree) {
  const root = { t: clipText(tree?.title, 34) || "Class", kids: (Array.isArray(tree?.children) ? tree.children : []).slice(0, 8).map((b) => ({
    t: clipText(b?.title, 30), kids: (Array.isArray(b?.children) ? b.children : []).slice(0, 6).map((c) => ({ t: clipText(c?.title, 36) })).filter((c) => c.t) })).filter((b) => b.t) };
  const ROW = 42, PAD = 24, GAP = 64, BOX = 32;
  let row = 0;
  for (const b of root.kids) {
    if (b.kids.length) { for (const c of b.kids) c.y = PAD + (row++) * ROW + BOX / 2; b.y = (b.kids[0].y + b.kids.at(-1).y) / 2; }
    else b.y = PAD + (row++) * ROW + BOX / 2;
  }
  if (!root.kids.length) row = 1;
  root.y = root.kids.length ? (root.kids[0].y + root.kids.at(-1).y) / 2 : PAD + BOX / 2;
  const w = (t) => Math.round(textWidth(t) + 30);
  const rw = w(root.t), bw = Math.max(0, ...root.kids.map((b) => w(b.t))), cw = Math.max(0, ...root.kids.flatMap((b) => b.kids.map((c) => w(c.t))));
  const x0 = PAD, x1 = x0 + rw + GAP, x2 = x1 + bw + (cw ? GAP : 0);
  const width = (cw ? x2 + cw : bw ? x1 + bw : x0 + rw) + PAD, height = PAD * 2 + Math.max(1, row) * ROW - (ROW - BOX);
  const link = (xa, ya, xb, yb, colour) => { const m = (xa + xb) / 2; return `<path d="M${xa} ${ya} C${m} ${ya} ${m} ${yb} ${xb} ${yb}" fill="none" stroke="${colour}" stroke-width="2.5" stroke-linecap="round"/>`; };
  const box = (x, y, wd, text, fill, stroke, ink, bold) =>
    `<rect x="${x}" y="${y - BOX / 2}" width="${wd}" height="${BOX}" rx="16" fill="${fill}" stroke="${stroke}" stroke-width="2"/><text x="${x + wd / 2}" y="${y + 5.5}" text-anchor="middle" font-family="sans-serif" font-size="16"${bold ? ' font-weight="700"' : ""} fill="${ink}">${escXml(text)}</text>`;
  let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="18" fill="#ffffff"/>`;
  root.kids.forEach((b, i) => {
    const [fill, stroke] = MAP_COLOURS[i % MAP_COLOURS.length];
    out += link(x0 + rw, root.y, x1, b.y, stroke);
    for (const c of b.kids) out += link(x1 + bw, b.y, x2, c.y, stroke);
  });
  root.kids.forEach((b, i) => {
    const [fill, stroke] = MAP_COLOURS[i % MAP_COLOURS.length];
    out += box(x1, b.y, bw, b.t, fill, stroke, "#1b1b2f", true);
    for (const c of b.kids) out += box(x2, c.y, cw, c.t, "#ffffff", stroke, "#1b1b2f", false);
  });
  out += box(x0, root.y, rw, root.t, "#4f46e5", "#4338ca", "#ffffff", true);
  return out + "</svg>";
}
