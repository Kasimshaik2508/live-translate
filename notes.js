// notes.js — Class Notes add-on for ClassEcho (formerly Live Translate).
//
// WHAT IT DOES
//   1. Watches the translation lines Live Translate shows on screen (the #log list) and saves
//      each finished line.
//   2. Every ~2 minutes asks Gemini to turn the new lines into structured notes, saved too.
//   3. Lets you ask questions (answers are split into "From class" / "Beyond the class").
//   4. Catch-up: summarise what was said between two clock times.
//   5. Rename / delete classes, continue a previous class.
//
// WHERE THE DATA LIVES (two "storage adapters" with the SAME functions)
//   - cloud : a Supabase (Postgres) database. You sign in with an email code, and every row
//             carries your user id. Database rules (row-level security) make sure each person
//             can only ever read their own rows. Notes follow your account, on any device.
//   - local : IndexedDB, a database built into the browser. Used automatically if the Supabase
//             settings below are left empty. Notes stay on that one device.
//   The rest of the file only calls dbAdd / dbPut / dbAll / dbBySession / dbDeleteSession, so it
//   does not care which one is behind them. (This is called the adapter pattern.)
//
// WHY IT DOES NOT TOUCH app.js: it only reads the page (#log rows), so the working translation
// code cannot be broken by it. The Gemini key is still each person's own, kept in their browser
// and never saved to the database.

import { GoogleGenAI } from "https://cdn.jsdelivr.net/npm/@google/genai@2.29.1/+esm";
import {
  renderMarkdown, filterByTimeRange, transcriptText, fmtTime, dateKey,
  notesPrompt, askPrompt, catchupPrompt, parseJsonReply, mindMapSvg, toRow, fromRow, pageAll,
} from "./notes-core.js?v=10";
import { retrieveForQuestion, wikiAskPrompt, checkAnswer, suggestMerges, mergeConcepts, unmergeConcept, skipPair, nameKey, validateExtraction, mergeClass, removeClass, emptyWiki, extractionPrompt, exportFiles, zipFiles, pageOf, listConcepts } from "./wiki-core.js?v=9";

// ---------- settings you may want to change ----------
// Supabase project settings. The "anon / publishable" key is MEANT to be public (it sits in browser
// code); the row-level-security rules in the database are what protect the data. NEVER put the
// secret / service_role key here.
const SUPABASE_URL = "https://pqwiwtaoxuwmmmkzbnnt.supabase.co";
const SUPABASE_KEY = "sb_publishable_yfQ8JtNB4i-xi8WP5OIbvQ_emos0d7-"; // public key: safe in a browser because row-level security protects the data
const CLOUD = /^https:\/\//.test(SUPABASE_URL) && !/^PASTE/.test(SUPABASE_KEY);

// Text model for notes/answers. This is the SAME model gemini.js uses for translation, so we know
// your key can use it. Google retires models over time: if you ever see a "404 / no longer available"
// message, change this one line to a current model name.
const MODEL = "gemini-3.5-flash-lite";
const KEY_NAME = "gemini_api_key"; // same localStorage key app.js uses
const POLL_MS = 4000;              // how often we look at the screen for new lines
const STABLE_MS = 6000;            // a line is "finished" once its text stops changing this long
const NOTES_EVERY_MS = 120000;     // make notes at most every 2 minutes
const PREV_NOTES_CHARS = 1500;     // how much old notes we show Gemini for continuity

const byId = (a, b) => a.id - b.id;

// =====================================================================================
// STORAGE ADAPTER 1: local (IndexedDB)
// Three "tables" (object stores):
//   sessions: one per class   {id, title, startedAt, endedAt}
//   chunks:   raw saved lines {id, sessionId, text, src, ts}   <- the full transcript
//   notes:    generated notes {id, sessionId, markdown, fromTs, toTs, toChunkId}
// =====================================================================================
let dbPromise = null;
function openLocalDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    // Version 2 adds the "folders" store. Upgrading keeps every existing class, line and note.
    const open = indexedDB.open("class-notes", 5);
    open.onupgradeneeded = () => {
      const db = open.result;
      const has = (n) => db.objectStoreNames.contains(n);
      if (!has("sessions")) db.createObjectStore("sessions", { keyPath: "id", autoIncrement: true });
      if (!has("chunks")) db.createObjectStore("chunks", { keyPath: "id", autoIncrement: true }).createIndex("bySession", "sessionId");
      if (!has("notes")) db.createObjectStore("notes", { keyPath: "id", autoIncrement: true }).createIndex("bySession", "sessionId");
      if (!has("folders")) db.createObjectStore("folders", { keyPath: "id", autoIncrement: true });
      // Version 3: attached files (photos, PDFs, slides, video). The file itself is stored in the row.
      if (!has("files")) db.createObjectStore("files", { keyPath: "id", autoIncrement: true }).createIndex("bySession", "sessionId");
      // Version 4: reminders the teacher gives in class (homework, "revisit this", "research that").
      if (!has("reminders")) db.createObjectStore("reminders", { keyPath: "id", autoIncrement: true }).createIndex("bySession", "sessionId");
      // Version 5: "device files". While signed in, big files (videos, slides) and anything over the online size cap are
      // kept here, on this device only, so they never use up the online storage.
      if (!has("devfiles")) db.createObjectStore("devfiles", { keyPath: "id" }).createIndex("bySession", "sessionId");
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return dbPromise;
}

const asPromise = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function run(name, mode, fn) {
  const db = await openLocalDb();
  const tx = db.transaction(name, mode);
  const result = await fn(tx.objectStore(name));
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return result;
}

const local = {
  add: (kind, obj) => run(kind, "readwrite", (s) => asPromise(s.add(obj))),
  put: (kind, obj) => run(kind, "readwrite", (s) => asPromise(s.put(obj))),
  del: (kind, id) => run(kind, "readwrite", (s) => asPromise(s.delete(id))),
  all: (kind) => run(kind, "readonly", (s) => asPromise(s.getAll())),
  async bySession(kind, id, afterId = 0) {
    const rows = await run(kind, "readonly", (s) => asPromise(s.index("bySession").getAll(id)));
    return rows.filter((r) => r.id > afterId).sort(byId);
  },
  // Delete one class AND everything that belongs to it in a single transaction: all or nothing.
  async deleteSession(id) {
    const db = await openLocalDb();
    const tx = db.transaction(["sessions", "chunks", "notes", "files", "reminders", "devfiles"], "readwrite");
    for (const name of ["chunks", "notes", "files", "reminders", "devfiles"]) {
      const s = tx.objectStore(name);
      const keys = await asPromise(s.index("bySession").getAllKeys(id));
      for (const key of keys) s.delete(key);
    }
    tx.objectStore("sessions").delete(id);
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  },
};

// =====================================================================================
// STORAGE ADAPTER 2: cloud (Supabase / Postgres)
// The page uses camelCase names (sessionId); the database uses snake_case (session_id). toRow /
// fromRow (in notes-core.js) translate between the two, and pageAll reads long classes page by
// page. We never send user_id: the database fills it in from the logged-in user (default
// auth.uid()), and the security rules only show you your own rows.
// =====================================================================================
let sb = null; // the Supabase client, created after the library loads
const TABLES = { sessions: "class_sessions", chunks: "class_chunks", notes: "class_notes", folders: "class_folders", files: "class_files", reminders: "class_reminders" };

const cloud = {
  async add(kind, obj) {
    const { id, ...rest } = obj;
    const { data, error } = await sb.from(TABLES[kind]).insert(toRow(kind, rest)).select("id").single();
    if (error) throw error;
    return data.id;
  },
  async put(kind, obj) {
    const { id, ...rest } = obj;
    const { error } = await sb.from(TABLES[kind]).update(toRow(kind, rest)).eq("id", id);
    if (error) throw error;
  },
  async del(kind, id) {
    const { error } = await sb.from(TABLES[kind]).delete().eq("id", id);
    if (error) throw error;
  },
  async all(kind) {
    const rows = await pageAll((a, b) => sb.from(TABLES[kind]).select("*").order("id").range(a, b));
    return rows.map((r) => fromRow(kind, r));
  },
  async bySession(kind, sessionId, afterId = 0) {
    const rows = await pageAll((a, b) => sb.from(TABLES[kind]).select("*")
      .eq("session_id", sessionId).gt("id", afterId).order("id").range(a, b));
    return rows.map((r) => fromRow(kind, r));
  },
  // One delete is enough: the tables are linked with "on delete cascade", so removing the class
  // row makes the database remove its lines and notes too.
  async deleteSession(id) {
    const { error } = await sb.from(TABLES.sessions).delete().eq("id", id);
    if (error) throw error;
  },
};

// The rest of the file talks to "store", never to a specific database.
let store = local;
const dbAdd = (kind, obj) => store.add(kind, obj);
const dbPut = (kind, obj) => store.put(kind, obj);
const dbAll = (kind) => store.all(kind);
const dbBySession = (kind, id, afterId = 0) => store.bySession(kind, id, afterId);
const dbDeleteSession = (id) => store.deleteSession(id);
const dbDel = (kind, id) => store.del(kind, id);

// ---------- Gemini ----------
let client = null, clientKey = "";
function getClient() {
  let key = "";
  try { key = localStorage.getItem(KEY_NAME) || ""; } catch { /* storage blocked */ }
  if (!key) throw new Error("Add your Gemini key first (Settings button at the top).");
  if (!client || key !== clientKey) { client = new GoogleGenAI({ apiKey: key }); clientKey = key; }
  return client;
}

// Every Gemini call goes through here. Google answers "busy" (503) or "slow down" (429) in short spikes, and a class that is
// being listened to uses the same key, so a second request at that moment can be turned away. We wait and try again
// (up to 3 more times) instead of showing the error. A daily-limit message is not retried, because waiting will not help.
async function generate(args) {
  for (let attempt = 0; ; attempt++) {
    try { return await getClient().models.generateContent({ model: MODEL, ...args }); }
    catch (err) {
      const msg = String(err?.message ?? err);
      const spike = /503|UNAVAILABLE|high demand|overloaded|429|RESOURCE_EXHAUSTED/i.test(msg) && !/PerDay|per day/i.test(msg);
      if (!spike || attempt >= 3) throw err;
      const said = Number((msg.match(/retry in ([\d.]+)s/i) ?? msg.match(/"retryDelay":\s*"(\d+)s"/) ?? [])[1]); // Google sometimes says how long to wait
      const wait = window.__wikiRetryMs ?? (Number.isFinite(said) && said > 0 ? Math.min(said, 40) * 1000 : 4000 * (attempt + 1));
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

// Same as askGemini but asks Gemini to answer in strict JSON mode (responseMimeType), which stops it putting stray
// quote marks or chatter that break the JSON. If the reply still cannot be read, we ask once more before giving up.
async function askGeminiJson(prompt) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await generate({ contents: prompt, config: { responseMimeType: "application/json" } });
    const text = (res.text ?? "").trim();
    if (!text) { lastErr = new Error("Gemini returned an empty answer. Try again."); continue; }
    try { return parseJsonReply(text); } catch (err) { lastErr = err; }
  }
  throw lastErr;
}
async function askGemini(prompt) {
  const res = await generate({ contents: prompt });
  const text = (res.text ?? "").trim();
  if (!text) throw new Error("Gemini returned an empty answer. Try again.");
  return text;
}

function friendly(err) {
  const msg = String(err?.message ?? err);
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return "Could not reach the server. Check your internet connection and try again.";
  if (/JWT|not authenticated|row-level security/i.test(msg)) return "Your sign-in expired. Use Account, then Sign out, and sign in again.";
  if (/404|NOT_FOUND|no longer available/i.test(msg)) return `The Gemini model "${MODEL}" is not available for your key. Change MODEL at the top of notes.js to a current model name.`;
  if (/503|UNAVAILABLE|high demand|overloaded/i.test(msg)) return "Gemini is very busy right now (a Google-side spike), and it still said no after a few automatic tries. Wait a minute and press send again.";
  if (/PerDay|per day/i.test(msg)) return "Today's free Gemini requests for this key are used up. They come back tomorrow, or you can use another key in Settings.";
  if (/429|quota|RESOURCE_EXHAUSTED|rate/i.test(msg)) return "Gemini's free limit is reached for now (it allows only a few requests a minute, and a class you are listening to uses some of them). Wait a minute and press send again.";
  if (/API key|API_KEY|401|403|PERMISSION/i.test(msg)) return "There is a problem with your Gemini key. Check it in Settings.";
  return msg.slice(0, 200);
}

// ---------- the panel (injected into the page, so index.html barely changes) ----------
// Layout: a class picker, four tabs (Record / Notes / Ask / Catch up) and a status line that is always
// visible. Only the tab buttons and the "pane" sections are new; every control keeps its old id, so the
// logic further down does not care how things are arranged.
const css = document.createElement("style");
css.textContent = `
  #cn { margin-top: 24px; }
  #cn h2 { margin: 0 0 14px; font-size: 1.2rem; }
  #cn h3 { font-size: 1rem; margin: 18px 0 8px; }
  #cn h4, #cn h5, #cn h6 { margin: 12px 0 4px; }
  #cn ul { margin: 0 0 8px; padding-left: 20px; }
  #cn p { margin: 0 0 8px; }
  #cn .keyrow { align-items: center; margin-bottom: 10px; }
  #cn .box { border: 1px solid var(--line); border-radius: 12px; padding: 12px 16px; margin-top: 10px; background: var(--bg); }
  #cn .notes { max-height: min(60vh, 520px); overflow: auto; }
  #cn input[type=time], #cn input[type=email], #cn input[type=date] { font: inherit; color: var(--text);
    background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 9px 12px; min-width: 0; }
  #cn .inline { flex-direction: row; align-items: center; gap: 8px; }

  /* class picker + tabs */
  #cn .cn-bar { margin-bottom: 14px; }
  #cn .cn-tabs { display: flex; gap: 4px; padding: 4px; margin-bottom: 14px; background: var(--bg);
    border: 1px solid var(--line); border-radius: 14px; }
  #cn .cn-tabs button { flex: 1; min-height: 40px; padding: 8px 6px; border-radius: 10px; background: transparent;
    color: var(--muted); font-weight: 600; font-size: .95rem; white-space: nowrap; }
  @media (hover: hover) {
    #cn .cn-tabs button:hover:not([aria-selected=true]) { background: var(--accent-soft, transparent); filter: none; }
  }
  #cn .cn-tabs button[aria-selected=true] { background: var(--accent-soft, var(--panel)); color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent); }
  #cn .cn-pane { margin-top: 4px; }
  #cn #cnTitle.need { border-color: var(--error); box-shadow: 0 0 0 3px color-mix(in srgb, var(--error) 22%, transparent); }
  #cn #cnStatus { min-height: 1.5em; margin: 12px 0 0; }
  #cn .cn-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  #cn .cn-manage { margin-top: 16px; }
  #cn .cn-manage summary { cursor: pointer; font-weight: 600; padding: 6px 0; }
  #cn .cn-mrow { display: flex; gap: 10px; align-items: center; justify-content: space-between;
    padding: 8px 0; border-top: 1px solid var(--line); }
  #cn .cn-mrow span { overflow-wrap: anywhere; min-width: 0; }
  #cn .cn-mrow small { color: var(--muted); }
  #cn .cn-mrow button { flex: none; color: var(--error); }
  #cn .cn-catch { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; }
  #cn .cn-catch label { flex: 1 1 150px; }
  #cn .cn-catch label input { width: 100%; }
  #cn .cn-catch button { flex: 0 0 auto; }

  /* Sign-in gate: a full-screen cover shown until the user is signed in */
  #cnGate { position: fixed; inset: 0; z-index: 1000; overflow: auto;
    background: radial-gradient(1200px 600px at 50% -10%, var(--accent-soft, transparent), transparent 70%), var(--bg);
    display: flex; align-items: center; justify-content: center; padding: 20px; }
  #cnGate .card { width: 100%; max-width: 460px; padding: clamp(22px, 5vw, 34px); text-align: center; }
  #cnGate .brand { width: 64px; height: 64px; border-radius: 16px; box-shadow: 0 6px 20px rgba(0,0,0,.2); }
  #cnGate h2 { font-size: 1.6rem; margin: 14px 0 4px; letter-spacing: -.02em; }
  #cnGate .tag-line { color: var(--muted); margin: 0 0 18px; }
  #cnGate ul { list-style: none; margin: 0 0 22px; padding: 0; text-align: left; display: grid; gap: 10px; }
  #cnGate li { display: flex; gap: 12px; align-items: flex-start; font-size: .95rem; }
  #cnGate li span.ic { flex: none; width: 32px; height: 32px; border-radius: 10px; display: grid; place-items: center;
    background: var(--accent-soft, var(--bg)); font-size: 1rem; }
  #cnGate li b { display: block; }
  #cnGate li small { color: var(--muted); font-size: .85rem; }
  #cnGate form, #cnGate .signin { display: flex; flex-direction: column; gap: 10px; text-align: left; }
  #cnGate input[type=email] { width: 100%; font: inherit; font-size: 1rem; color: var(--text); background: var(--panel);
    border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; min-width: 0; }
  #cnGate button { width: 100%; min-height: 48px; }
  #cnGate .note { text-align: center; margin: 12px 0 0; }
  #cnGate input[type=password], #cnGate input[type=text] { width: 100%; font: inherit; font-size: 1rem; color: var(--text); background: var(--panel);
    border: 1px solid var(--line, rgba(128,128,128,.35)); border-radius: 12px; padding: 12px 14px; min-height: 48px; box-sizing: border-box; }
  #cnGate .authtabs { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; margin-bottom: 14px; border-radius: 14px; background: var(--soft, rgba(128,128,128,.12)); }
  #cnGate .authlinks { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 4px 12px; }
  #cnGate .authlinks[hidden] { display: none; }
  #cnGate .authtabs[hidden] { display: none; }
  #cnGate .authtabs button { min-height: 40px; border-radius: 10px; background: transparent; color: var(--muted); font-weight: 600; box-shadow: none; }
  #cnGate .authtabs button[aria-selected=true] { background: var(--panel); color: var(--text); box-shadow: 0 1px 4px rgba(0,0,0,.15); }
  .pwwrap { position: relative; }
  .pwwrap input { padding-right: 64px !important; }
  .pwwrap .linklike { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: auto !important; min-height: 36px !important; padding: 0 10px; }
  .linklike { background: transparent !important; color: var(--accent) !important; border: 0 !important; box-shadow: none !important; font-weight: 600; cursor: pointer; font: inherit; font-size: .88rem; }
  #cnGate .authlinks { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  #cnGate .authlinks .linklike { width: auto; min-height: 36px; padding: 0 4px; }
  .pwbar { display: block; height: 6px; border-radius: 99px; background: var(--soft, rgba(128,128,128,.2)); overflow: hidden; margin-top: 8px; }
  .pwbar i { display: block; height: 100%; width: 0; background: #d93025; transition: width .2s, background .2s; }
  [data-level="3"] .pwbar i { background: #e8a200; } [data-level="4"] .pwbar i, [data-level="5"] .pwbar i { background: #1e9e5a; }
  [id$="Meter"] small, #cnNewMeter small { display: block; margin-top: 4px; font-size: .82rem; color: var(--muted); text-align: left; }
  #cnPwBox { display: grid; gap: 8px; margin-bottom: 8px; }
  #cnPwBox input { width: 100%; box-sizing: border-box; }

  /* Account button (top right, next to Settings) and its small menu */
  #cnAcct { position: relative; }
  #cnAcctBtn { max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #cnAcctBtn .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%;
    background: var(--level); margin-right: 6px; }
  #cnAcctMenu { position: absolute; right: 0; top: calc(100% + 8px); z-index: 50; width: min(280px, 86vw);
    background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px;
    box-shadow: 0 10px 32px rgba(0,0,0,.28); }
  #cnAcctMenu p { margin: 0 0 8px; overflow-wrap: anywhere; }

  @media (max-width: 480px) {
    #cn .cn-tabs button { font-size: .85rem; padding: 8px 2px; }
    #cn .cn-actions button { flex: 1 1 calc(50% - 8px); }
    #cn .keyrow button { flex: 1 1 100%; }
    #cn .cn-catch button { flex: 1 1 100%; }
  }
`;
document.head.append(css);

const panel = document.createElement("section");
panel.id = "cn";
panel.className = "card";
panel.hidden = true;
panel.innerHTML = `
  <h2 style="font-size:1rem;margin-bottom:10px">Class name</h2>

  <div id="cnMain" hidden>
    <p id="cnImport" class="note" hidden></p>
    <select id="cnSession" hidden></select>
    <div class="keyrow">
      <input id="cnTitle" type="text" placeholder="Class name (required)" aria-required="true" maxlength="120">
      <button id="cnStart">Start recording notes</button>
      <button id="cnEnd" class="secondary" hidden>End class</button>
    </div>
    <p id="cnMatch" class="note" hidden></p>
    <p id="cnStatus" class="note"></p>
    <details class="more" id="cnOpts">
      <summary>Class options: add to an old class, online class, meeting</summary>
      <p class="note" id="cnIntro" style="margin-top:0">To add to an existing class, choose it in <b>Start as</b>. For Zoom or Meet, set <b>Where</b> to online.</p>
      <label>Start as <select id="cnPick"></select></label>
      <p id="cnFolderNote" class="note" hidden></p>
      <div style="margin-top:10px">
        <label>Where is the class? <select id="cnWhere">
          <option value="mic">In person (microphone)</option>
          <option value="meeting">Online on Zoom / Meet (share the tab's sound)</option>
        </select></label>
        <p class="note" id="cnWhereNote" style="margin:4px 0 0" hidden>When you start, the browser asks which tab to share. Pick the Zoom/Meet tab and tick "Also share tab audio". Works on a computer in Chrome, Edge or Brave, not on phones.</p>
      </div>
      <div id="cnKindRow" style="margin-top:10px">
        <label>Type <select id="cnKind">
          <option value="class">Class (lecture notes)</option>
          <option value="meeting">Meeting (notes with decisions and action items)</option>
        </select></label>
      </div>
      <p id="cnUsage" class="note" style="margin:10px 0 0"></p>
    </details>
  </div>
`;
// The class name sits right under the language row, next to the Start button, instead of far below the captions.
{ const hero = document.querySelector("#app .hero"); if (hero) hero.after(panel); else document.querySelector("main").append(panel); }
const $ = (id) => panel.querySelector("#" + id);

let lastStatus = { text: "", bad: false };
const setStatus = (text, bad = false) => { lastStatus = { text, bad }; $("cnStatus").textContent = text; $("cnStatus").style.color = bad ? "var(--error)" : ""; };
function show(box, html) { box.hidden = false; box.innerHTML = html; }
const plain = (t) => `<p class="note">${t}</p>`;

// ---------- state ----------
let current = null;       // the class being recorded right now (null if none)
let busy = false;         // true while Gemini is writing notes (prevents two at once)
let lastNotesAt = Date.now();
let sessions = [];        // all saved classes, newest first
let userEmail = "";       // who is signed in (cloud mode)

// ---------- 1. capture lines from the screen ----------
// Live Translate keeps adding/updating ".row" elements inside #log. A row's ".dst" text is the
// translated line. While Gemini is still streaming, the text keeps changing, so we only save
// a row once its text has stayed the same for STABLE_MS. We tag rows with data-* attributes
// (cnSaved etc.) so we never save one twice.
//
// Saves go through a one-at-a-time queue. With an online database, saving lines in parallel could
// let a later line get an earlier id, and "notes cover everything up to id N" would skip it.
let saveQueue = Promise.resolve();
const enqueue = (fn) => (saveQueue = saveQueue.then(fn, fn));

let savedCount = 0; // lines saved in the class being recorded (shown in the status line)
async function saveRow(row, text) {
  if (!current) return; // the class was ended or deleted while this save was waiting in the queue
  row.dataset.cnSaved = "1";
  const src = row.querySelector(".src")?.textContent.trim() ?? "";
  try {
    await dbAdd("chunks", { sessionId: current.id, text, src, ts: Number(row.dataset.cnT) || Date.now() });
  } catch (err) {
    delete row.dataset.cnSaved; // not saved: try this line again on the next check
    throw err;
  }
  savedCount += 1;
  if (current) setStatus(`Recording "${current.title}" — ${savedCount} line${savedCount === 1 ? "" : "s"} saved.`);
}

const isErrorLine = (t) => /^\[.*\]$/.test(t); // app.js shows failures as "[message]"

function scanRows({ force = false } = {}) {
  const now = Date.now();
  const jobs = [];
  for (const row of document.querySelectorAll("#log .row")) {
    if (row.dataset.cnSaved || row.classList.contains("interim")) continue;
    const text = row.querySelector(".dst")?.textContent.trim() ?? "";
    if (!row.dataset.cnT) row.dataset.cnT = String(now);
    if (text !== row.dataset.cnText) { row.dataset.cnText = text; row.dataset.cnChanged = String(now); }
    const stable = now - Number(row.dataset.cnChanged) >= STABLE_MS;
    if (text && !isErrorLine(text) && (stable || force)) jobs.push(enqueue(() => saveRow(row, text)));
  }
  return Promise.all(jobs);
}

// Show the (hidden-from-view) setup panel as soon as it can be used: signed in, or the translate screen is open.
// session.js treats a hidden panel as "notes not available", so waiting for the 4-second timer lost early clicks.
function syncPanel() {
  panel.hidden = store === cloud ? !activeUserId : (document.getElementById("app")?.hidden ?? true);
}
const appEl = document.getElementById("app");
if (appEl) new MutationObserver(syncPanel).observe(appEl, { attributes: true, attributeFilter: ["hidden"] });

setInterval(async () => {
  // Show our panel only when the main translate screen is visible (not on the key setup screen).
  // Online mode: the notes are available as soon as you are signed in, even before a Gemini key is saved
  // or the translator is open, so you can just read old notes. Device-only mode keeps the old rule.
  syncPanel();
  if (!current) return;
  try {
    await scanRows();
    if (!busy && Date.now() - lastNotesAt >= NOTES_EVERY_MS) await makeNotes(current);
  } catch (err) { setStatus(friendly(err), true); }
}, POLL_MS);

// ---------- 2. turn new lines into notes ----------
// We remember (toChunkId) the last line each note covered, so every run only sends NEW lines.
async function makeNotes(session, { manual = false } = {}) {
  while (busy) await new Promise((r) => setTimeout(r, 300)); // wait our turn
  busy = true;
  lastNotesAt = Date.now();
  try {
    const notes = (await dbBySession("notes", session.id)).sort(byId);
    const doneUntil = notes.at(-1)?.toChunkId ?? 0;
    const fresh = (await dbBySession("chunks", session.id, doneUntil)).sort(byId);
    if (!fresh.length) {
      // Say WHY nothing happened, instead of staying silent.
      if (manual) {
        setStatus(notes.length
          ? "All saved lines are already in the notes. Say or type something new."
          : "No lines saved in this class yet. Switch on Class notes FIRST, then speak or type; lines from before notes started are not saved.", true);
      }
      return;
    }
    setStatus("Writing notes…");
    const previous = notes.map((n) => n.markdown).join("\n\n").slice(-PREV_NOTES_CHARS);
    let markdown = await askGemini(notesPrompt(transcriptText(fresh), previous, session.kind));
    // If this class is being continued on a later day, mark where the new day starts.
    const lastDay = notes.length ? dateKey(notes.at(-1).toTs) : null;
    if (lastDay && lastDay !== dateKey(fresh[0].ts)) {
      markdown = `## Continued on ${new Date(fresh[0].ts).toLocaleDateString()}\n\n${markdown}`;
    }
    await dbAdd("notes", {
      sessionId: session.id, markdown,
      fromTs: fresh[0].ts, toTs: fresh.at(-1).ts, toChunkId: fresh.at(-1).id,
    });
    setStatus(current ? `Recording — notes updated at ${fmtTime(Date.now())}.` : "Notes saved.");
    try { await findReminders(session, fresh, previous); } catch { /* reminders are a bonus: never let them break the notes */ }
    await refresh();
  } catch (err) {
    setStatus(friendly(err), true);
  } finally {
    busy = false;
  }
}

// ---------- start / end a class ----------
$("cnStart").onclick = async () => {
  const pick = $("cnPick").value;
  // A new class MUST have a name: it is how you tell classes apart, and how you decide between starting a new
  // class and adding to an existing one. (Continuing an old class needs no name: it already has one.)
  if (pick === "new" && !$("cnTitle").value.trim()) {
    setStatus("Give the class a name first (for example “EDA – Outliers”), or pick an existing class in “Start as” to add to it.", true);
    $("cnTitle").classList.add("need");
    $("cnTitle").scrollIntoView({ block: "center", behavior: "smooth" });
    $("cnTitle").focus();
    return;
  }
  // Rows already on screen belong to earlier talk — mark them so they are not saved into this class.
  document.querySelectorAll("#log .row").forEach((r) => { r.dataset.cnSaved = "1"; });
  try {
    if (pick === "new") {
      const started = Date.now();
      const kind = $("cnKind").value === "meeting" ? "meeting" : "class";
      const folder = folders.find((f) => f.id === nextFolderId); // set by "Start class in this folder"
      const title = $("cnTitle").value.trim();
      const folderId = folder ? folder.id : null;
      const id = await dbAdd("sessions", { title, kind, startedAt: started, endedAt: null, ...(foldersOk ? { folderId } : {}) });
      current = { id, title, kind, startedAt: started, endedAt: null, folderId };
      setNextFolder(null);
    } else {
      // CONTINUE a previous class: reuse the same session, so new lines and new notes are
      // added to it. Its old transcript and notes stay untouched, and the last notes are shown
      // to Gemini for continuity (see makeNotes).
      current = sessions.find((s) => s.id === Number(pick));
      current.endedAt = null;
      await dbPut("sessions", current);
    }
  } catch (err) { current = null; setStatus(friendly(err), true); return; }
  lastNotesAt = Date.now();
  savedCount = 0;
  // A meeting needs the tab's sound too, so switch the Audio source for the person (only if this browser can share tab audio).
  const src = document.getElementById("audioSource");
  if (current.kind === "meeting" && src && !src.querySelector('option[value="meeting"]')?.disabled && src.value !== "meeting") {
    src.value = "meeting"; src.dispatchEvent(new Event("change", { bubbles: true }));
  }
  $("cnStart").hidden = true; $("cnEnd").hidden = false; $("cnTitle").disabled = true; $("cnPick").disabled = true;
  setStatus(pick === "new"
    ? `Recording notes for "${current.title}". Lines are saved automatically${current.kind === "meeting" ? "; when asked, pick the Meet/Zoom tab and tick Also share tab audio" : ""}.`
    : `CONTINUING "${current.title}" (first started at ${fmtTime(current.startedAt)}). New lines and notes are added to it.`);
  await refresh(current.id);
};

// Picking an existing class hides the title box (the title already exists).
$("cnPick").onchange = () => {
  $("cnTitle").hidden = $("cnPick").value !== "new";
  if ($("cnPick").value !== "new") setNextFolder(null); // continuing an old class: it keeps its own folder
  checkSameName();
};

// "Start class in this folder": the NEXT new class is saved inside that folder. A line in the setup card
// says so, with a button to undo it. null = no folder.
let nextFolderId = null;
function setNextFolder(id) {
  nextFolderId = id;
  const box = $("cnFolderNote");
  const folder = folders.find((f) => f.id === id);
  if (!folder) { box.hidden = true; box.replaceChildren(); return; }
  const undo = document.createElement("button");
  undo.type = "button"; undo.className = "secondary small"; undo.textContent = "Don't use the folder";
  undo.onclick = () => setNextFolder(null);
  box.replaceChildren(document.createTextNode(`The new class will be saved in the folder "${folder.name}". `), undo);
  box.hidden = false;
}

// "Where is the class?" drives the Live page's Audio source (the one place app.js reads), and follows it back,
// so an online class translates and takes notes from the Zoom/Meet tab exactly like a meeting does.
{
  const where = $("cnWhere"), src = document.getElementById("audioSource");
  const canTab = () => !!src && !src.querySelector('option[value="meeting"]')?.disabled;
  const show = () => {
    if (!src) { where.parentElement.parentElement.hidden = true; return; }
    where.value = src.value === "meeting" ? "meeting" : "mic";
    where.querySelector('option[value="meeting"]').disabled = !canTab();
    $("cnWhereNote").hidden = where.value !== "meeting";
    where.disabled = $("cnPick").disabled; // locked while recording
  };
  where.onchange = () => { if (src) { src.value = where.value; src.dispatchEvent(new Event("change", { bubbles: true })); } show(); };
  if (src) src.addEventListener("change", show);
  new MutationObserver(show).observe($("cnPick"), { attributes: true, attributeFilter: ["disabled"] });
  show();
}

// Same-name check. If you type a title that matches a class you already have, we do NOT silently make a
// second copy. We tell you and offer one click to add to the old class (the same thing as picking
// "Continue: ..." in the list). Pressing Start class anyway still makes a separate class.
function checkSameName() {
  $("cnKindRow").hidden = $("cnPick").value !== "new"; // the type is only chosen for a NEW class
  $("cnKind").disabled = $("cnPick").disabled;          // locked while a class is being recorded
  const box = $("cnMatch");
  const wanted = $("cnTitle").value.trim().toLowerCase();
  const hit = $("cnPick").value === "new" && wanted
    ? sessions.find((s) => s.title.trim().toLowerCase() === wanted)
    : null;
  if (!hit) { box.hidden = true; return; }
  const when = `${new Date(hit.startedAt).toLocaleDateString()} ${fmtTime(hit.startedAt)}`;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "secondary small";
  btn.textContent = "Add to that class";
  btn.onclick = () => {
    $("cnPick").value = String(hit.id);
    $("cnTitle").value = "";
    $("cnPick").onchange(); // hides the title box and clears this message
  };
  box.replaceChildren(
    document.createTextNode(`You already have a class called "${hit.title}" (${when}). `), btn,
    document.createTextNode(" Or press Start class to make a separate one."),
  );
  box.hidden = false;
}
$("cnTitle").addEventListener("input", () => { $("cnTitle").classList.remove("need"); if ($("cnTitle").value.trim() && lastStatus.bad) setStatus(""); checkSameName(); });

$("cnEnd").onclick = async () => {
  const session = current;
  if (!session) return;
  $("cnEnd").disabled = true;
  try {
    await scanRows({ force: true });          // save whatever is still on screen
    session.endedAt = Date.now();
    markBack(session.id);                     // an unfinished "I'm away" ends with the class
    await dbPut("sessions", session);
    current = null;
    setStatus(`Ended "${session.title}". Everything is saved.`);
    await makeNotes(session);                 // final notes for the last few minutes
  } catch (err) {
    setStatus(friendly(err), true);
  } finally {
    $("cnStart").hidden = false; $("cnEnd").hidden = true; $("cnEnd").disabled = false;
    $("cnTitle").disabled = false; $("cnPick").disabled = false;
    $("cnTitle").value = "";
    $("cnPick").value = "new"; // next time starts a fresh class unless you choose to continue one
    checkSameName();           // clears the "you already have a class with this name" message
    await refresh(session.id).catch(() => {});
  }
};

// ---------- 3. show notes / switch class / export ----------
async function refresh(selectId) {
  sessions = (await dbAll("sessions")).sort((a, b) => b.id - a.id);
  const select = $("cnSession");
  const keep = selectId ?? (Number(select.value) || sessions[0]?.id);
  // A class is shown by the NAME you gave it. The date and time are added only when two classes share
  // the same name, so you can still tell those apart.
  const titleCount = new Map();
  for (const s of sessions) {
    const k = s.title.trim().toLowerCase();
    titleCount.set(k, (titleCount.get(k) ?? 0) + 1);
  }
  const label = (s) => titleCount.get(s.title.trim().toLowerCase()) > 1
    ? `${s.title} · ${new Date(s.startedAt).toLocaleDateString()} ${fmtTime(s.startedAt)}`
    : s.title;
  select.replaceChildren(...sessions.map((s) => new Option(label(s), s.id)));
  if (keep) select.value = String(keep);

  // The "Start as" picker: a brand-new class, or continue one of the saved classes.
  const pick = $("cnPick");
  const chosen = pick.value;
  pick.replaceChildren(
    new Option("New class", "new"),
    ...sessions.map((s) => new Option(`Continue: ${label(s)}`, s.id)),
  );
  pick.value = [...pick.options].some((o) => o.value === chosen) ? chosen : "new";
  $("cnTitle").hidden = pick.value !== "new";
  checkSameName(); // also shows/hides the Type choice to match the "Start as" picker
  showUsage();
  await loadFolders();
  await loadReminders();
  syncPanel();
  document.dispatchEvent(new CustomEvent("cn-change")); // the Class notes page redraws itself
}

// Cloud mode: who is signed in. Local mode: how much browser storage is used.
async function showUsage() {
  if (store === cloud) {
    $("cnUsage").textContent = `Signed in as ${userEmail}. Notes are saved to your online account.`;
    return;
  }
  try {
    const { usage, quota } = await navigator.storage.estimate();
    const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 2 : 0);
    $("cnUsage").textContent = `Saved on this device only. Storage used: ${mb(usage)} MB of about ${mb(quota)} MB available.`;
  } catch { $("cnUsage").textContent = "Saved on this device only."; }
}

async function notesFor(id) {
  return (await dbBySession("notes", id)).sort(byId);
}

// ---------- folders ----------
// A folder is just a name. A class sits in one folder or none (session.folderId). Deleting a folder never
// deletes classes: they simply become "unfiled" again.
let folders = [];
let foldersOk = true; // false when the online "class_folders" table has not been created yet
async function loadFolders() {
  try {
    folders = (await dbAll("folders")).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    foldersOk = true;
  } catch { folders = []; foldersOk = false; }
}
const needFolders = () => { if (!foldersOk) throw new Error("Folders are not set up in your online database yet (one-time step)."); };

// ---------- reminders ----------
// While a class is recorded, each new batch of lines is also read for things the teacher asks you to DO later
// (homework, "revisit this topic", "research that", deadlines). Each becomes a reminder with enough detail to
// make sense weeks later. They are listed on the Reminders page, newest first, and can be ticked off.
let reminders = [];
let remindersOk = true; // false when the online "class_reminders" table has not been created yet
async function loadReminders() {
  try { reminders = (await dbAll("reminders")).sort((a, b) => (b.at ?? 0) - (a.at ?? 0) || b.id - a.id); remindersOk = true; }
  catch { reminders = []; remindersOk = false; }
}
const REMINDER_PROMPT = `You read what a teacher said in class (already translated to English, it may contain small errors). Find ONLY things the teacher asks or tells the students to DO later: homework or assignments, topics to revisit or revise, things to research or read, things to practise or prepare, deadlines, tests, submissions, things to bring. Ignore the lesson itself and anything vague.
Return ONLY a JSON array, no code fences. Each item: {"kind":"homework"|"revisit"|"research"|"deadline"|"other","title":"at most 8 words","detail":"3 to 5 sentences that still make sense weeks later without having been in class: name the topic it belongs to, say exactly what to do, include every detail the teacher gave (pages, examples, formats, tools, names) and why it matters if they said","due":"the deadline in the teacher's own words, or an empty string"}
Use the class title and the recent notes only to name the topic correctly. If there is nothing to do, return [].`;
const REMINDER_HINT = /homework|assignment|revisit|revise|revision|research|read |submit|deadline|\bdue\b|remember to|don't forget|do not forget|next class|next week|tomorrow|practi[cs]e|exercise|project|prepare|look up|finish|bring |quiz|test|exam|worksheet|go through|go over/i;
async function findReminders(session, fresh, previousNotes) {
  if (!remindersOk) return 0;
  const talk = transcriptText(fresh);
  if (!REMINDER_HINT.test(talk)) return 0; // cheap check first: most batches contain nothing to remember, so skip the call
  const out = await askGemini(`${REMINDER_PROMPT}\n\nCLASS: ${session.title}\nRECENT NOTES (for context only):\n${previousNotes.slice(-1500) || "(none yet)"}\n\nSAID IN CLASS:\n${talk}`);
  const m = out.match(/\[[\s\S]*\]/);
  let items = [];
  try { items = JSON.parse(m ? m[0] : "[]"); } catch { return 0; }
  const have = new Set(reminders.filter((r) => r.sessionId === session.id).map((r) => String(r.title).toLowerCase().trim()));
  const added = [];
  for (const it of Array.isArray(items) ? items : []) {
    const title = String(it?.title ?? "").trim().slice(0, 120), detail = String(it?.detail ?? "").trim().slice(0, 1500);
    if (!title || !detail || have.has(title.toLowerCase())) continue;
    have.add(title.toLowerCase());
    const kind = ["homework", "revisit", "research", "deadline"].includes(it.kind) ? it.kind : "other";
    await dbAdd("reminders", { sessionId: session.id, kind, title, detail, dueText: String(it.due ?? "").trim().slice(0, 120), done: false, at: fresh.at(-1).ts });
    added.push(title);
  }
  if (added.length) {
    await loadReminders();
    document.dispatchEvent(new CustomEvent("cn-reminder", { detail: { titles: added } }));
  }
  return added.length;
}
async function addReminder({ sessionId = null, kind = "other", title, detail = "", dueText = "" }) {
  if (!remindersOk) throw new Error("Reminders are not set up in your online database yet (one-time step).");
  title = String(title ?? "").trim();
  if (!title) throw new Error("Write what the reminder is about.");
  await dbAdd("reminders", { sessionId, kind, title: title.slice(0, 120), detail: String(detail).trim().slice(0, 1500), dueText: String(dueText).trim().slice(0, 120), done: false, at: Date.now() });
  await loadReminders();
  document.dispatchEvent(new CustomEvent("cn-change"));
}
async function toggleReminder(id) {
  const r = reminders.find((x) => x.id === id);
  if (!r) return;
  r.done = !r.done;
  await dbPut("reminders", r);
  document.dispatchEvent(new CustomEvent("cn-change"));
}
async function removeReminder(id) {
  await dbDel("reminders", id);
  await loadReminders();
  document.dispatchEvent(new CustomEvent("cn-change"));
}

// ---------- rename / delete a class ----------
async function renameClass(id, title) {
  const session = sessions.find((s) => s.id === id);
  title = String(title ?? "").trim();
  if (!session || !title || title === session.title) return;
  session.title = title;
  if (current?.id === session.id) current.title = title; // keep the live recording in sync
  await dbPut("sessions", session);
  await refresh();
}

// Delete ANY class (from the Delete class button or the "Manage all classes" list). We always ask first,
// because it cannot be undone. A class that is still recording can be deleted too: recording stops first.
async function deleteClass(id) {
  const session = sessions.find((s) => s.id === id);
  if (!session) return;
  clearAway(id);
  wikiForget(id).catch(() => {}); // the concept wiki drops what only this class taught
  const live = current?.id === id;
  try {
    if (live) {
      current = null; // stops the capture loop from saving into this class
      $("cnStart").hidden = false; $("cnEnd").hidden = true; $("cnEnd").disabled = false;
      $("cnTitle").disabled = false; $("cnPick").disabled = false; $("cnTitle").value = "";
    }
    // Let any save or note-writing that is already in flight finish first, so nothing is written to a class
    // that no longer exists.
    await saveQueue.catch(() => {});
    while (busy) await new Promise((r) => setTimeout(r, 200));
    await removeStoredFiles(id); // online files live in storage, outside the tables, so they are removed by hand
    await dbDeleteSession(id);
    setStatus(`Deleted "${session.title}".`);
    await refresh();
    $("cnPick").value = "new";
    $("cnTitle").hidden = false;
    checkSameName();
  } catch (err) { setStatus(friendly(err), true); }
}

// ---------- 4. ask questions ----------
// Simple "RAG" without a vector database: a class's notes are only a few pages, so we
// just hand ALL the relevant notes to Gemini together with the question. Lines that were
// said but are not yet turned into notes are added too, so nothing is missing.
async function classContext(ids) {
  const parts = [];
  for (const id of ids) {
    const session = sessions.find((s) => s.id === id);
    if (!session) continue;
    const notes = await notesFor(id);
    const doneUntil = notes.at(-1)?.toChunkId ?? 0;
    const pending = await dbBySession("chunks", id, doneUntil);
    parts.push(
      `### Class: ${session.title} (${new Date(session.startedAt).toLocaleDateString()})\n`
      + notes.map((n) => n.markdown).join("\n\n")
      + (pending.length ? `\n\n(Said in class, not yet in notes:)\n${transcriptText(pending)}` : ""),
    );
  }
  return parts.join("\n\n");
}

const hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

// ---------- 6. sign in (cloud mode only) ----------
// Email "magic link" login: Supabase emails a link, clicking it opens this page again already signed in,
// and Supabase keeps them signed in on this browser (it stores the login session itself).
// (To use 6-digit codes instead, you need a custom email sender in Supabase; see the README notes.)
//
// 6a. THE GATE. In cloud mode a full-screen cover (#cnGate) is put over the whole app BEFORE we even
//     know if you are signed in, and `inert` on <main> stops clicks, typing and the Tab key from
//     reaching anything underneath. The cover is removed only once Supabase confirms a login.
//     Honest limit: this site is plain static files, so the gate is a front door, not a vault.
//     The real protection of your notes is in the database (row-level security: you only ever
//     see rows with your own user id). Nothing secret is behind the gate; the Gemini key is the
//     person's own and lives only in their browser.
let gate = null;
const g = (id) => gate.querySelector("#" + id);
const authMsg = (text, bad = false) => {
  if (!gate) return;
  g("cnAuthMsg").textContent = text;
  g("cnAuthMsg").style.color = bad ? "var(--error)" : "";
};

function buildGate() {
  gate = document.createElement("div");
  gate.id = "cnGate";
  gate.innerHTML = `
    <div class="card">
      <img class="brand" src="icons/icon-192.png" alt="">
      <h2>ClassEcho</h2>
      <p class="tag-line">Understand any class, in real time.</p>
      <p id="cnGateLead" class="note">Checking your sign-in…</p>
      <div id="cnGateForm" hidden>
        <div class="authtabs" role="tablist" aria-label="How to sign in" hidden>
          <button type="button" role="tab" id="cnTabPw" aria-selected="true">Password</button>
          <button type="button" role="tab" id="cnTabLink" aria-selected="false">Email link</button>
        </div>
        <div class="signin">
          <input id="cnEmail" type="email" placeholder="Your email" autocomplete="email" aria-label="Your email">
          <div id="cnPwRow">
            <div class="pwwrap">
              <input id="cnPw" type="password" placeholder="Password" autocomplete="current-password" aria-label="Password">
              <button type="button" id="cnPwShow" class="linklike" aria-label="Show password">Show</button>
            </div>
            <div id="cnPwMeter" hidden><span class="pwbar"><i></i></span><small id="cnPwHint"></small></div>
          </div>
          <button id="cnSendCode">Sign in</button>
          <div class="authlinks" id="cnAuthLinks">
            <button type="button" id="cnToggleMode" class="linklike">New here? Create an account</button>
            <button type="button" id="cnForgot" class="linklike">Forgot password?</button>
          </div>
          <button type="button" id="cnSwitchTab" class="linklike">Email me a sign-in link instead</button>
        </div>
        <p id="cnAuthMsg" class="note">Your notes are saved to your account, on any device.</p>
      </div>
    </div>`;
  document.body.append(gate);
  document.querySelector("main").inert = true;
  g("cnSendCode").onclick = submitAuth;
  g("cnEmail").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });
  g("cnPw").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });
  g("cnPw").addEventListener("input", () => { if (authMode === "up") { showStrength(g("cnPw").value, "cnPwMeter", "cnPwHint"); authMsg("Choose a password of at least 8 characters with letters and numbers."); } });
  g("cnTabPw").onclick = () => setAuthTab("pw");
  g("cnTabLink").onclick = () => setAuthTab("link");
  g("cnSwitchTab").onclick = () => setAuthTab(authTab === "pw" ? "link" : "pw");
  g("cnToggleMode").onclick = () => { authMode = authMode === "in" ? "up" : "in"; renderAuth(); };
  g("cnForgot").onclick = forgotPassword;
  g("cnPwShow").onclick = () => togglePwShow("cnPw", "cnPwShow");
  renderAuth();
}

// ----- password sign-in -----
// Two tabs: "Password" (sign in, or create an account) and "Email link" (no password, as before).
// The password never leaves the browser except to Supabase, which stores only a hash of it (never the password itself).
let authTab = "pw", authMode = "in"; // authMode: "in" = sign in, "up" = create account
function renderAuth() {
  const pw = authTab === "pw";
  g("cnTabPw").setAttribute("aria-selected", String(pw));
  g("cnTabLink").setAttribute("aria-selected", String(!pw));
  g("cnPwRow").hidden = !pw;
  g("cnAuthLinks").hidden = !pw;
  g("cnPw").autocomplete = authMode === "up" ? "new-password" : "current-password";
  g("cnPwMeter").hidden = !(pw && authMode === "up");
  g("cnForgot").hidden = authMode === "up";
  g("cnToggleMode").textContent = authMode === "in" ? "New here? Create an account" : "Already have an account? Sign in";
  g("cnSendCode").textContent = !pw ? "Email me a sign-in link" : authMode === "in" ? "Sign in" : "Create account";
  g("cnSwitchTab").textContent = pw ? "Email me a sign-in link instead" : "Use a password instead";
  authMsg(!pw ? "No password needed: we email you a link." : authMode === "up" ? "Choose a password of at least 8 characters with letters and numbers." : "");
}
function setAuthTab(tab) { authTab = tab; renderAuth(); }
function togglePwShow(inputId, btnId) {
  const i = document.getElementById(inputId), b = document.getElementById(btnId);
  const show = i.type === "password";
  i.type = show ? "text" : "password"; b.textContent = show ? "Hide" : "Show"; b.setAttribute("aria-label", show ? "Hide password" : "Show password");
}
const COMMON_PASSWORDS = /^(password|passw0rd|12345678|123456789|1234567890|qwertyui|qwerty123|iloveyou|admin123|welcome1|letmein1|abc12345|password1|password123)$/i;
function passwordProblem(p) {
  if (p.length < 8) return "Use at least 8 characters.";
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return "Mix letters and numbers.";
  if (COMMON_PASSWORDS.test(p)) return "That password is too common. Pick something less guessable.";
  return "";
}
function showStrength(p, meterId, hintId) {
  const meter = document.getElementById(meterId), hint = document.getElementById(hintId);
  let score = 0;
  if (p.length >= 8) score++; if (p.length >= 12) score++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) score++;
  if (/\d/.test(p)) score++; if (/[^A-Za-z0-9]/.test(p)) score++;
  if (passwordProblem(p)) score = Math.min(score, 1);
  const label = !p ? "" : passwordProblem(p) || ["", "Weak", "Fair", "Good", "Strong", "Very strong"][Math.max(1, Math.min(5, score))];
  meter.dataset.level = String(p ? Math.max(1, Math.min(5, score)) : 0);
  meter.querySelector("i").style.width = `${p ? Math.max(1, Math.min(5, score)) * 20 : 0}%`;
  hint.textContent = label;
}
async function submitAuth() {
  if (authTab === "link") return sendLink();
  if (!sb) { authMsg("Still loading. Try again in a moment.", true); return; }
  const email = g("cnEmail").value.trim(), password = g("cnPw").value;
  if (!/^\S+@\S+\.\S+$/.test(email)) { authMsg("Enter a valid email address.", true); return; }
  if (!password) { authMsg("Enter your password.", true); return; }
  if (authMode === "up") { const bad = passwordProblem(password); if (bad) { authMsg(bad, true); return; } }
  g("cnSendCode").disabled = true;
  authMsg(authMode === "up" ? "Creating your account…" : "Signing in…");
  const back = location.origin + location.pathname;
  const { data, error } = authMode === "up"
    ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: back } })
    : await sb.auth.signInWithPassword({ email, password });
  if (!gate) return; // signed in (maybe in another tab) meanwhile
  g("cnSendCode").disabled = false;
  if (error) { authMsg(authError(error), true); return; }
  g("cnPw").value = "";
  if (authMode === "up" && !data?.session) { // Supabase asks for the email to be confirmed first
    authMsg(`Almost done: we emailed a confirmation link to ${email}. Click it, then sign in here with your password.`);
    authMode = "in"; renderAuth(); authMsg(`Almost done: we emailed a confirmation link to ${email}. Click it, then sign in here with your password.`);
  }
  // when a session exists, onAuthStateChange signs us in and opens the app
}
async function forgotPassword() {
  if (!sb) { authMsg("Still loading. Try again in a moment.", true); return; }
  const email = g("cnEmail").value.trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) { authMsg("Type your email above first, then press Forgot password.", true); return; }
  authMsg("Sending…");
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  if (!gate) return;
  if (error) { authMsg(authError(error), true); return; }
  authMsg(`If ${email} has an account, we emailed a link to choose a new password. Check spam if it does not arrive.`);
}

// Opened from the emailed "reset password" link: ask for a new password, then sign in.
function showRecovery() {
  if (!gate) buildGate();
  g("cnGateLead").hidden = true;
  const form = g("cnGateForm");
  form.hidden = false;
  form.innerHTML = `
    <div class="signin">
      <h3 style="margin:0;text-align:center">Choose a new password</h3>
      <div class="pwwrap"><input id="cnNewPw" type="password" placeholder="New password" autocomplete="new-password" aria-label="New password">
        <button type="button" id="cnNewPwShow" class="linklike" aria-label="Show password">Show</button></div>
      <div id="cnNewMeter"><span class="pwbar"><i></i></span><small id="cnNewHint"></small></div>
      <button id="cnSaveNewPw">Save password and sign in</button>
    </div>
    <p id="cnAuthMsg" class="note">Use at least 8 characters with letters and numbers.</p>`;
  const input = g("cnNewPw");
  input.addEventListener("input", () => showStrength(input.value, "cnNewMeter", "cnNewHint"));
  g("cnNewPwShow").onclick = () => togglePwShow("cnNewPw", "cnNewPwShow");
  const save = async () => {
    const bad = passwordProblem(input.value);
    if (bad) { authMsg(bad, true); return; }
    g("cnSaveNewPw").disabled = true; authMsg("Saving…");
    const { data, error } = await sb.auth.updateUser({ password: input.value });
    g("cnSaveNewPw").disabled = false;
    if (error) { authMsg(authError(error), true); return; }
    history.replaceState(null, "", location.pathname + location.search); // remove the recovery token from the address
    recovering = false;
    applyUser(data.user ?? (await sb.auth.getSession()).data.session?.user ?? null);
  };
  g("cnSaveNewPw").onclick = save;
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
  input.focus();
}
let recovering = false;
function showGateForm() { if (!gate) buildGate(); g("cnGateLead").hidden = true; g("cnGateForm").hidden = false; }
function openApp() { gate?.remove(); gate = null; document.querySelector("main").inert = false; }

// 6b. THE ACCOUNT BUTTON (top right, next to Settings): shows who is signed in, with a Sign out button.
const acct = document.createElement("div");
acct.id = "cnAcct";
acct.hidden = true; // shown only while signed in
acct.innerHTML = `
  <button id="cnAcctBtn" class="secondary small" type="button" aria-haspopup="true">Account</button>
  <div id="cnAcctMenu" hidden>
    <p class="note">Signed in as<br><b id="cnAcctEmail"></b></p>
    <p class="note">Your class notes are saved to your online account.</p>
    <p id="cnAcctMsg" class="note" style="color:var(--error)"></p>
    <div id="cnPwBox" hidden>
      <div class="pwwrap"><input id="cnAcctPw" type="password" placeholder="New password" autocomplete="new-password" aria-label="New password">
        <button type="button" id="cnAcctPwShow" class="linklike" aria-label="Show password">Show</button></div>
      <div id="cnAcctMeter"><span class="pwbar"><i></i></span><small id="cnAcctHint"></small></div>
      <button id="cnPwSave" class="small" type="button">Save password</button>
    </div>
    <button id="cnPwToggle" class="secondary small" type="button">Set or change password</button>
    <button id="cnSignOut" class="secondary small" type="button">Sign out</button>
  </div>`;
{
  const header = document.querySelector("header");
  const settingsBtn = document.getElementById("settingsBtn");
  header.insertBefore(acct, settingsBtn?.parentNode === header ? settingsBtn : null);
}
const ac = (id) => acct.querySelector("#" + id);
ac("cnAcctBtn").onclick = (e) => {
  e.stopPropagation();
  ac("cnAcctMsg").textContent = "";
  ac("cnAcctMenu").hidden = !ac("cnAcctMenu").hidden;
};
document.addEventListener("click", (e) => { if (!acct.contains(e.target)) ac("cnAcctMenu").hidden = true; });

function authError(err) {
  const msg = String(err?.message ?? err);
  if (/invalid login credentials/i.test(msg)) return "Wrong email or password. If you have only used the email link before, use Forgot password to create one.";
  if (/already registered|already been registered/i.test(msg)) return "That email already has an account. Sign in instead, or use Forgot password.";
  if (/email not confirmed/i.test(msg)) return "Confirm your email first: open the confirmation link we sent you, then sign in.";
  if (/password.*(at least|short|weak|characters)/i.test(msg)) return msg.slice(0, 160);
  if (/same password|different from the old/i.test(msg)) return "Pick a password different from your current one.";
  if (/rate limit|too many|429|seconds/i.test(msg)) return "Too many emails requested. Wait a few minutes and try again.";
  if (/not authorized|not allowed|invalid|expired|token/i.test(msg)) return "Could not send the sign-in email: " + msg.slice(0, 120);
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return "Could not reach the server. Check your internet connection.";
  return msg.slice(0, 200);
}

async function sendLink() {
  if (!sb) { authMsg("Still loading. Try again in a moment.", true); return; }
  const email = g("cnEmail").value.trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) { authMsg("Enter a valid email address.", true); return; }
  g("cnSendCode").disabled = true;
  authMsg("Sending…");
  // emailRedirectTo = where the link brings the user back to (must be in Supabase's Redirect URLs list).
  const back = location.origin + location.pathname;
  const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: back } });
  if (!gate) return; // signed in (maybe in another tab) while the email was being sent
  g("cnSendCode").disabled = false;
  if (error) { authMsg(authError(error), true); return; }
  authMsg(`We emailed a sign-in link to ${email}. Click it and you will be signed in (the link may open a new tab: this one signs in too). Check spam if it does not arrive.`);
  // Supabase shares the login between tabs of the same site, so onAuthStateChange (below) fires here too.
}

ac("cnPwToggle").onclick = () => { ac("cnPwBox").hidden = !ac("cnPwBox").hidden; ac("cnAcctMsg").textContent = ""; };
ac("cnAcctPw").addEventListener("input", () => showStrength(ac("cnAcctPw").value, "cnAcctMeter", "cnAcctHint"));
ac("cnAcctPwShow").onclick = () => togglePwShow("cnAcctPw", "cnAcctPwShow");
ac("cnPwSave").onclick = async () => {
  const msg = ac("cnAcctMsg"), pw = ac("cnAcctPw").value, bad = passwordProblem(pw);
  if (bad) { msg.style.color = "var(--error)"; msg.textContent = bad; return; }
  msg.style.color = "var(--muted)"; msg.textContent = "Saving…";
  const { error } = await sb.auth.updateUser({ password: pw });
  if (error) { msg.style.color = "var(--error)"; msg.textContent = authError(error); return; }
  ac("cnAcctPw").value = ""; showStrength("", "cnAcctMeter", "cnAcctHint"); ac("cnPwBox").hidden = true;
  msg.textContent = "Password saved. You can now sign in with it.";
};
ac("cnSignOut").onclick = async () => {
  if (current) { ac("cnAcctMsg").textContent = "End the class before signing out."; return; }
  ac("cnAcctMenu").hidden = true;
  await sb.auth.signOut();
};

// Called whenever the login changes (page load, sign in, sign out). Only reacts to a real change of user.
// It starts as `undefined` (not null) so the very first call, even "nobody is signed in", is handled.
let activeUserId;
function applyUser(user) {
  const id = user?.id ?? null;
  if (id === activeUserId) return;
  activeUserId = id;
  current = null; sessions = [];
  if (!id) { // not signed in (first visit, or just signed out): cover the app and ask for an email
    acct.hidden = true;
    $("cnMain").hidden = true;
    ac("cnAcctMenu").hidden = true;
    showGateForm();
    return;
  }
  userEmail = user.email ?? "";
  openApp(); // removes the gate
  const dot = document.createElement("span");
  dot.className = "dot";
  ac("cnAcctBtn").replaceChildren(dot, document.createTextNode(userEmail.split("@")[0].slice(0, 16) || "Account"));
  ac("cnAcctEmail").textContent = userEmail;
  acct.hidden = false;
  $("cnMain").hidden = false;
  startApp();
}

// ---------- bring old classes into your account ----------
// Before sign-in existed, classes were saved only in this browser (IndexedDB, the "local" adapter). The
// button below copies them into your online account. Nothing is deleted from the browser: we only remember
// which old classes were already copied (per account) so the button does not offer them twice.
const importedKey = () => `cn_imported_${activeUserId}`;
function importedIds() {
  try { return JSON.parse(localStorage.getItem(importedKey()) || "[]"); } catch { return []; }
}

// Copy ONE old class (its lines and its notes). Old line ids are mapped to the new ids, because each
// note remembers "the last line I covered" (toChunkId). If anything fails half-way, the half-copied class is
// removed again (deleting the class row removes its lines and notes), so a retry never makes duplicates.
async function importOne(s) {
  const newId = await cloud.add("sessions", {
    title: s.title, kind: s.kind ?? "class", startedAt: s.startedAt, endedAt: s.endedAt ?? s.startedAt,
  });
  try {
    const idMap = new Map();
    for (const c of await local.bySession("chunks", s.id)) {
      idMap.set(c.id, await cloud.add("chunks", { sessionId: newId, text: c.text, src: c.src ?? "", ts: c.ts }));
    }
    const lastNew = Math.max(0, ...idMap.values());
    for (const n of await local.bySession("notes", s.id)) {
      await cloud.add("notes", {
        sessionId: newId, markdown: n.markdown, fromTs: n.fromTs, toTs: n.toTs,
        toChunkId: idMap.get(n.toChunkId) ?? lastNew,
      });
    }
  } catch (err) {
    await cloud.deleteSession(newId).catch(() => {});
    throw err;
  }
}

async function offerImport() {
  const box = document.getElementById("cnImport"); // the Class notes page may have moved this element, so look it up on the whole page
  box.hidden = true;
  if (store !== cloud) return;
  let old = [];
  try { old = await local.all("sessions"); } catch { return; }
  const done = new Set(importedIds());
  const todo = old.filter((s) => !done.has(s.id)).sort(byId);
  if (!todo.length) return;
  const plural = `class${todo.length === 1 ? "" : "es"}`;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "secondary small";
  btn.textContent = `Import ${todo.length} old ${plural}`;
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      for (const [i, s] of todo.entries()) {
        box.firstChild.textContent = `Importing ${i + 1} of ${todo.length}… `;
        await importOne(s);
        try { localStorage.setItem(importedKey(), JSON.stringify([...importedIds(), s.id])); } catch { /* storage blocked */ }
      }
      setStatus(`Imported ${todo.length} old ${plural} into your account.`);
      await refresh();
      await offerImport();
    } catch (err) {
      btn.disabled = false;
      setStatus(friendly(err), true);
    }
  };
  box.replaceChildren(
    document.createTextNode(`Found ${todo.length} ${plural} saved on this device from before you signed in. `), btn,
  );
  box.hidden = false;
}

// ---------- on page load ----------
async function startApp() {
  setStatus(`Type a class name, then press Start class session. Notes are saved ${store === cloud ? "to your online account" : "on this device"}.`);
  try {
    await refresh();
    offerImport();
    // A class stays ONE class until you press End class. If the page was closed or reloaded in the
    // middle of one, we pick it up again instead of ending it or starting a new one. (If several are
    // unfinished, the newest is resumed and the older ones are ended, since you moved on from them.)
    const open = sessions.filter((x) => !x.endedAt); // newest first
    for (const old of open.slice(1)) {
      const last = (await dbBySession("chunks", old.id)).at(-1);
      old.endedAt = last?.ts ?? old.startedAt;
      await dbPut("sessions", old);
      if (last) makeNotes(old); // errors are shown in the status line
    }
    if (open.length && !current) await resumeClass(open[0]);
  } catch (err) { setStatus(friendly(err), true); }
}

// Re-enter "recording" mode for a class that was never ended (same screen as after pressing Start class).
async function resumeClass(session) {
  current = session;
  lastNotesAt = Date.now();
  savedCount = 0;
  document.querySelectorAll("#log .row").forEach((r) => { r.dataset.cnSaved = "1"; }); // old rows are not new speech
  $("cnStart").hidden = true; $("cnEnd").hidden = false; $("cnTitle").disabled = true; $("cnPick").disabled = true;
  $("cnTitle").hidden = true;
  setStatus(`"${session.title}" is still open (it was not ended). Press Resume listening above to keep adding to it, or End class session when it is over.`);
  await refresh(session.id);
}



// ---------- attached files ----------
// Photos, PDFs, slides and videos can be attached to a class. Online they go to a private Supabase Storage
// bucket (each person can only reach their own folder: <user id>/<class id>/...) and a row in class_files
// remembers the name, type and size. On this device they are kept inside IndexedDB.
const BUCKET = "class-files";
// Where a file goes (decided in addFile):
//   - photos are shrunk first (longest side 1600 px), which usually makes them 5-10 times smaller;
//   - photos and PDFs up to ONLINE_MAX go online (they sync to every device, and Gemini can read them);
//   - everything else (videos, slides, big PDFs) is kept on THIS device only, so it never fills the online storage.
const ONLINE_MAX = 10 * 1024 * 1024;       // online files: 10 MB each
const ONLINE_QUOTA = 1024 * 1024 * 1024;   // the free Supabase plan: 1 GB of file storage in total
const FILE_MAX = 300 * 1024 * 1024;        // the biggest file we accept at all (kept on this device)
const AI_FILE_MAX_TOTAL = 12 * 1024 * 1024, AI_FILE_COUNT = 4;

// A file belongs to ONE place: a class ({sessionId}), a folder ({folderId}) shared by every class in it,
// or neither ({} = "General files", for things that belong to no class).
// While signed in, a place can hold online files (from the database) AND device files (from "devfiles").
const devFilesAt = async (target) => (await local.all("devfiles")).filter((f) => target.sessionId != null ? f.sessionId === target.sessionId
  : f.sessionId == null && (target.folderId != null ? f.folderId === target.folderId : f.folderId == null));
const filesOf = async (sessionId) => [...await dbBySession("files", sessionId), ...(store === cloud ? await devFilesAt({ sessionId }) : [])];
async function filesIn(target) {
  if (target.sessionId != null) return filesOf(target.sessionId);
  if (store === local) {
    return (await dbAll("files")).filter((f) => f.sessionId == null && (target.folderId != null ? f.folderId === target.folderId : f.folderId == null));
  }
  let q = sb.from(TABLES.files).select("*").order("id");
  q = target.folderId != null ? q.eq("folder_id", target.folderId) : q.is("session_id", null).is("folder_id", null);
  const { data, error } = await q;
  if (error) throw error;
  return [...data.map((r) => fromRow("files", r)), ...await devFilesAt(target)];
}

// Shrink a photo before it is stored: longest side 1600 px, JPEG. Skipped for GIF/SVG and when it would not get smaller.
async function shrinkImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 300 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch { return file; } // could not decode (a weird format): keep the original
}

// How much online file space is used (the sum of the sizes listed in class_files), for the meter.
async function storageUsage() {
  if (store !== cloud) return null;
  try {
    const rows = await pageAll((a, b) => sb.from(TABLES.files).select("size").order("id").range(a, b));
    return { used: rows.reduce((n, r) => n + (Number(r.size) || 0), 0), quota: ONLINE_QUOTA };
  } catch { return null; }
}

let lastAddWasDevice = false; // true when the file just added was kept on this device only (library.js tells the person)
async function addFile(target, file) {
  lastAddWasDevice = false;
  if (typeof target === "number") target = { sessionId: target }; // a plain number means "this class"
  if (file.size > FILE_MAX) throw new Error(`"${file.name}" is bigger than 300 MB.`);
  file = await shrinkImage(file);
  const row = { name: file.name, mime: file.type || "application/octet-stream", size: file.size };
  if (target.sessionId != null) row.sessionId = target.sessionId;
  else if (target.folderId != null) row.folderId = target.folderId;
  const place = target.sessionId != null ? `c${target.sessionId}` : target.folderId != null ? `f${target.folderId}` : "general";
  if (store === local) return dbAdd("files", { ...row, blob: file, ts: Date.now() });
  // Signed in: only photos and PDFs up to ONLINE_MAX go online. The rest stays on this device (no online space used).
  if (!READABLE.test(row.mime) || file.size > ONLINE_MAX) {
    const id = Date.now() * 1000 + Math.floor(Math.random() * 1000); // a big number, so it never clashes with an online id
    const dev = { ...row, id, blob: file, ts: Date.now(), local: true };
    await local.add("devfiles", dev);
    lastAddWasDevice = true;
    return id;
  }
  const safe = file.name.replace(/[^\w.\-]+/g, "_").slice(-80) || "file";
  const path = `${activeUserId}/${place}/${crypto.randomUUID()}-${safe}`;
  const up = await sb.storage.from(BUCKET).upload(path, file, { contentType: row.mime, upsert: false });
  if (up.error) throw up.error;
  try { return await dbAdd("files", { ...row, path }); }
  catch (err) { await sb.storage.from(BUCKET).remove([path]).catch(() => {}); throw err; }
}

async function fileUrl(f, { download = false } = {}) {
  if (store === local || f.local) return URL.createObjectURL(f.blob);
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(f.path, 3600, download ? { download: f.name } : undefined);
  if (error) throw error;
  return data.signedUrl;
}

async function fileBlob(f) {
  if (store === local || f.local) return f.blob;
  const { data, error } = await sb.storage.from(BUCKET).download(f.path);
  if (error) throw error;
  return data;
}

async function removeFile(f) {
  if (f.local) { await local.del("devfiles", f.id); return; }
  if (store === cloud) {
    const { error } = await sb.storage.from(BUCKET).remove([f.path]);
    if (error) throw error;
  }
  await dbDel("files", f.id);
}

async function removeStoredFiles(sessionId) {
  if (store !== cloud) return; // the device database deletes them together with the class
  try { for (const f of await devFilesAt({ sessionId })) await local.del("devfiles", f.id); } catch { /* none */ }
  try {
    const paths = (await filesOf(sessionId)).map((f) => f.path).filter(Boolean);
    if (paths.length) await sb.storage.from(BUCKET).remove(paths);
  } catch { /* the files table may not exist yet; nothing to clean up then */ }
}
// Deleting a folder deletes the files attached to the folder itself (not the classes in it).
async function removeFolderFiles(folderId) {
  try {
    const list = await filesIn({ folderId });
    if (store === cloud) {
      const paths = list.filter((f) => !f.local).map((f) => f.path).filter(Boolean);
      if (paths.length) await sb.storage.from(BUCKET).remove(paths);
      for (const f of list.filter((x) => x.local)) await local.del("devfiles", f.id);
    } else for (const f of list) await dbDel("files", f.id);
  } catch { /* files not set up: nothing to remove */ }
}
const toBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

// Gemini can read images and PDFs sent along with the question. (Slides and videos are kept, but not read.)
async function askGeminiWithFiles(prompt, files) {
  const parts = [{ text: prompt }];
  for (const f of files) parts.push({ inlineData: { mimeType: f.mime, data: await toBase64(await fileBlob(f)) } });
  const res = await generate({ contents: [{ role: "user", parts }] });
  const text = (res.text ?? "").trim();
  if (!text) throw new Error("Gemini returned an empty answer. Try again.");
  return text;
}

// Turn an attached photo or PDF into study notes and add them to the class notes. Gemini reads the file
// (the same way it reads files when answering questions) and the result is saved as one more note.
// Note: the progress marker (toChunkId) is copied from the previous note, so the recording code still knows
// which spoken lines are already covered and does not write them twice.
const READABLE = /^(image\/|application\/pdf$)/;
const FILE_NOTES_PROMPT = `A student attached this file to their class. Turn it into clear study notes in markdown.
- Use short headings (## or ###) and bullet points. Keep exact numbers, terms, names and formulas.
- If it is a photo of a board, slide or page, read the text and organise it. Mark anything unreadable as "(unclear)".
- Do not invent anything that is not in the file. Do not add a title line. Do not mention these instructions.
- Keep it concise.`;
async function fileToNotes(sessionId, f) {
  if (!READABLE.test(f.mime)) throw new Error("Only photos and PDFs can be turned into notes. For slides, export them as a PDF first.");
  if (f.size > 14 * 1024 * 1024) throw new Error(`"${f.name}" is too big to read (limit about 14 MB). Try a smaller PDF or photo.`);
  const notes = await notesFor(sessionId);
  const head = `## From file: ${f.name}`;
  if (notes.some((n) => n.markdown.startsWith(head))) throw new Error(`"${f.name}" is already in the class notes.`);
  const text = await askGeminiWithFiles(FILE_NOTES_PROMPT, [f]);
  const prev = notes.at(-1);
  const row = { sessionId, markdown: `${head}\n\n${text}`, fromTs: Date.now(), toTs: prev?.toTs ?? Date.now(), toChunkId: prev?.toChunkId ?? null };
  try { await dbAdd("notes", row); }
  catch (err) { if (prev?.toChunkId != null) throw err; await dbAdd("notes", { ...row, toChunkId: 0 }); } // some databases refuse an empty marker
  await refresh();
}

// ---------- reply language ----------
// The student picks how Gemini answers: English, a language, or a mix such as Telugu + English (how many students
// really talk). It is added to every prompt as a short rule. Technical terms stay in English so they match the notes.
// "speech" is the language code the browser uses to read answers aloud and to hear spoken answers.
const LANGS = [
  { id: "en", label: "English", speech: "en-IN", rule: "" },
  { id: "te", label: "Telugu (తెలుగు)", speech: "te-IN", rule: "Telugu" },
  { id: "te-en", label: "Telugu + English", speech: "te-IN", rule: "a natural mix of Telugu and English, the way Telugu-speaking students talk: Telugu sentences with English technical words" },
  { id: "hi", label: "Hindi (हिन्दी)", speech: "hi-IN", rule: "Hindi" },
  { id: "hi-en", label: "Hindi + English", speech: "hi-IN", rule: "a natural mix of Hindi and English (Hinglish), the way students talk: Hindi sentences with English technical words" },
  { id: "ta", label: "Tamil (தமிழ்)", speech: "ta-IN", rule: "Tamil" },
  { id: "ta-en", label: "Tamil + English", speech: "ta-IN", rule: "a natural mix of Tamil and English, the way Tamil-speaking students talk: Tamil sentences with English technical words" },
];
let replyLangId = "en";
try { replyLangId = LANGS.some((l) => l.id === localStorage.getItem("cn_reply_lang")) ? localStorage.getItem("cn_reply_lang") : "en"; } catch { /* storage blocked */ }
const replyLang = () => LANGS.find((l) => l.id === replyLangId) ?? LANGS[0];
function setReplyLang(id) {
  if (!LANGS.some((l) => l.id === id)) return;
  replyLangId = id;
  try { localStorage.setItem("cn_reply_lang", id); } catch { /* storage blocked */ }
}
// The rule added to a prompt ("" for English). Keeps the From class / Beyond the class labels in English so the page can style them.
const langRule = () => {
  const l = replyLang();
  return l.rule ? `\n\nLANGUAGE: write your whole reply in ${l.rule}. Keep technical terms, formulas, code and names in English (add a short meaning in the chosen language the first time). Keep the bold labels "From class" and "Beyond the class" exactly in English. The student may write or speak to you in ${l.rule.startsWith("a natural mix") ? "that mix" : l.rule} or in English: understand both.` : "";
};

// Photos and PDFs of these classes (and of their folders) that Gemini can read together with the question.
async function collectAiFiles(ids) {
  const used = [], seen = new Set();
  let total = 0;
  try {
    const folderIds = new Set(ids.map((id) => sessions.find((x) => x.id === id)?.folderId).filter((x) => x != null));
    const pool = [];
    for (const id of ids) pool.push(...await filesOf(id));
    for (const folderId of folderIds) pool.push(...await filesIn({ folderId }));
    for (const f of pool) {
      const key = `${f.local ? "d" : "c"}${f.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!/^(image\/|application\/pdf$)/.test(f.mime) || used.length >= AI_FILE_COUNT || total + f.size > AI_FILE_MAX_TOTAL) continue;
      used.push(f); total += f.size;
    }
  } catch { return []; } // files are not set up online yet: use the notes alone
  return used;
}

async function askAbout(ids, question) {
  let prompt = askPrompt(await classContext(ids), question) + langRule();
  const used = await collectAiFiles(ids);
  if (!used.length) return { text: await askGemini(prompt), files: [] };
  prompt += `\n\nThe student also attached these files to this class: ${used.map((f) => f.name).join(", ")}. They are included with this message. Treat them as class material: use them under "From class" and name the file you used.`;
  return { text: await askGeminiWithFiles(prompt, used), files: used.map((f) => f.name) };
}

// ---------- study aids: study guide, flashcards, mind map ----------
// Same idea as the questions: send the class material (notes, plus any attached files) and ask for ONE output.
// The guide is Markdown. Flashcards and the mind map come back as JSON, which the page turns into a card deck
// and a drawn map. Each costs a single Gemini request.
const AID_BASE = `You are helping a student study. Use ONLY the class material below. If it does not cover something, leave it out instead of inventing it. Where the notes show a time like (10:42), you may cite it in square brackets like [10:42]; never make a time up.`;
const AIDS = {
  guide: { label: "Study guide", rules: `${AID_BASE}
Write a study guide in Markdown with exactly these sections:
## Overview
(3 short sentences: what the class was about)
## Key terms
(a bullet list: **term**: one-line meaning)
## Main ideas
(a numbered list, each with a one-line explanation and its lecture time when known, like [10:42])
## Examples and formulas
(only ones that were actually taught; skip the section if there are none)
## Practice questions
(5 questions likely to be asked, each followed by a short answer in italics)
## Revise first
(3 bullets: the most important things to go back to)
Keep it clear and compact.` },
  cards: { label: "Flashcards", rules: `${AID_BASE}
Make 10 to 12 flashcards covering the most important facts, terms and ideas. Reply with ONLY a JSON array, no other text: [{"q":"short question","a":"answer in 30 words or fewer"}]` },
  map: { label: "Mind map", rules: `${AID_BASE}
Make a mind map of the class. Reply with ONLY JSON, no other text: {"title":"the class topic","children":[{"title":"main branch","children":[{"title":"sub point"}]}]}
Use 4 to 7 main branches and at most 4 sub points under each. Every title is 2 to 5 words.` },
};
async function studyAid(ids, kind) {
  const aid = AIDS[kind];
  if (!aid) throw new Error("Unknown study aid.");
  const ctx = await classContext(ids);
  if (!ctx.trim()) throw new Error("There are no notes for this yet. Record or write some notes first.");
  let prompt = `${aid.rules}\n\n=== CLASS MATERIAL ===\n${ctx}${langRule()}`;
  if (kind === "map") prompt += replyLang().rule ? " Write the mind map titles in the chosen language too, and keep them short." : "";
  if (kind === "cards") prompt += " (Keep the JSON keys q and a exactly as shown.)";
  const used = await collectAiFiles(ids);
  if (used.length) prompt += `\n\nThe student also attached these files: ${used.map((f) => f.name).join(", ")}. They are included with this message and count as class material.`;
  const raw = used.length ? await askGeminiWithFiles(prompt, used) : await askGemini(prompt);
  const files = used.map((f) => f.name);
  if (kind === "guide") return { text: raw, files };
  if (kind === "cards") {
    const list = parseJsonReply(raw);
    const cards = (Array.isArray(list) ? list : list?.cards ?? []).map((c) => ({ q: String(c?.q ?? "").trim(), a: String(c?.a ?? "").trim() })).filter((c) => c.q && c.a).slice(0, 15);
    if (!cards.length) throw new Error("Gemini did not make any usable flashcards. Press the button again.");
    return { text: `**Flashcards** (${cards.length}). Tap a card to flip it.`, cards, files };
  }
  const tree = parseJsonReply(raw);
  return { text: "**Mind map** of this class.", svg: mindMapSvg(tree), files };
}

// ---------- "Explain visually": a plain-language explanation plus a drawn diagram ----------
// The text model cannot return pictures, but it can WRITE one: an SVG (a picture described as text: boxes,
// arrows, words). We ask for a short explanation and an SVG after a marker, then check the SVG is safe to show.
// It is shown inside an <img>, which never runs scripts, and we also strip anything risky as a second guard.
const VISUAL_RULES = `You explain things to a student so they understand quickly. Use the class material first; add general knowledge only when the notes do not cover it, and say so in one short line.
Reply in exactly this shape:
1) A simple explanation in plain words (max 120 words, short sentences, one everyday example). Start with "**From class**" if the notes cover it.
2) A line containing only ===SVG===
3) ONE SVG diagram that explains it visually, like an infographic.
SVG rules: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 560">. White rounded background, a short title at the top, then 3 to 6 rounded boxes in soft colours joined by arrows (define the arrowhead with <marker>), optionally one small example box at the bottom. Use font-family sans-serif, font-size 20 or more (title 30), dark text. Keep each text line under 26 characters and split longer text across several <text> lines so nothing overflows its box. Use only svg, g, rect, circle, ellipse, line, path, polygon, polyline, text, tspan, defs, marker. No script, no foreignObject, no images, no links, no external fonts. Output the SVG code only after the marker, with no code fences.`;
function cleanSvg(raw) {
  let svg = String(raw).replace(/```(?:svg|xml)?/gi, "").trim();
  const start = svg.indexOf("<svg"), end = svg.lastIndexOf("</svg>");
  if (start < 0 || end < 0) return null;
  svg = svg.slice(start, end + 6)
    .replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "").replace(/(xlink:)?href\s*=\s*("[^"]*"|'[^']*')/gi, "");
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (doc.querySelector("parsererror") || doc.documentElement.nodeName !== "svg") return null;
  return svg;
}
async function explainVisually(ids, topic) {
  const ctx = await classContext(ids);
  const out = await askGemini(`${VISUAL_RULES}\n\n=== CLASS MATERIAL ===\n${ctx || "(no notes saved yet)"}\n\n=== WHAT THE STUDENT ASKED ===\n${topic}${langRule()}${replyLang().rule ? " Keep the labels inside the diagram short and in English; write the explanation text before ===SVG=== in the chosen language." : ""}`);
  const cut = out.indexOf("===SVG===");
  const text = (cut < 0 ? out : out.slice(0, cut)).trim();
  const svg = cut < 0 ? null : cleanSvg(out.slice(cut + 9));
  return { text: text || "Here is the explanation.", svg, note: svg ? "" : "I could not draw a clean picture this time, so here is the explanation in words. Ask again to retry." };
}

// ---------- "Talk it through": a spoken-style tutor conversation about one class ----------
// Every turn we send Gemini the class material + the whole conversation so far and ask for the NEXT tutor
// message. Gemini remembers nothing between calls, so resending the conversation is how it "remembers".
// turns = [{ role: "tutor" | "student", text }]. finish = true asks for the final score instead of a question.
const COACH_RULES = `You are a friendly tutor having a spoken conversation with a student about the class material below (one class, or several when the student chose a folder or all classes). Use ONLY the class material below to decide what to ask and to judge the answers. Never invent facts that are not in it.
Style: plain spoken sentences, no markdown, no lists, no emojis, under 60 words. Ask exactly ONE question per turn. Start easy and get a little harder.
After the student answers: say in one short sentence whether it was right, partly right or not right, and give the key fact if needed. Then ask the next question (or a quick follow-up if the answer was only partly right). If the student says they do not know, teach the answer briefly and move on.`;
async function coachTurn(ids, turns, { n = 1, total = 6, finish = false } = {}) {
  const ctx = await classContext(Array.isArray(ids) ? ids : [ids]); // the "search space": one class, a folder, or all classes
  const ids0 = Array.isArray(ids) ? ids : [ids];
  if (!ctx.trim() && !(await collectAiFiles(ids0)).length) throw new Error("This class has no notes or files yet. Record some of it, attach a PDF or photo, or press Update notes.");
  const talk = turns.map((t) => `${t.role === "tutor" ? "Tutor" : "Student"}: ${t.text}`).join("\n");
  const task = finish
    ? `The conversation is over. Write the wrap-up in markdown with exactly these parts: a first line "**Score: X/10**" based only on the questions the student answered; "**What you got right**" with short bullets; "**Revise these**" with short bullets naming specific topics from the class; and one encouraging closing line. Be honest, not generous.`
    : turns.length
      ? `Write the tutor's next message. This is question ${n} of ${total}.`
      : `Greet the student in one short sentence, then ask question 1 of ${total}.`;
  const files = await collectAiFiles(Array.isArray(ids) ? ids : [ids]); // attached photos and PDFs are class material too
  const fileNote = files.length ? `\n\nThe student also attached these files; they are included with this message and count as class material: ${files.map((f) => f.name).join(", ")}.` : "";
  const prompt = `${COACH_RULES}\n\n=== CLASS MATERIAL ===\n${ctx}${fileNote}\n\n=== CONVERSATION SO FAR ===\n${talk || "(not started)"}\n\n${task}${langRule()}`;
  return files.length ? askGeminiWithFiles(prompt, files) : askGemini(prompt);
}

// =====================================================================================
// THE API FOR THE CLASS NOTES PAGE (library.js)
// library.js draws the sidebar page (folders, class list, chat). It never touches the database or Gemini
// directly: it asks for things here, so the storage and Gemini code stays in one place. It redraws
// whenever this file dispatches "cn-change" (after every refresh).
// =====================================================================================
async function updateNotesNow(id) {
  try { await scanRows({ force: true }); } catch (err) { return { ok: false, message: `Could not save lines: ${friendly(err)}` }; }
  lastStatus = { text: "", bad: false };
  await makeNotes(sessions.find((s) => s.id === id), { manual: true });
  return { ok: !lastStatus.bad, message: lastStatus.text };
}

async function catchUpClass(id, minutes = 15) {
  const chunks = await dbBySession("chunks", id);
  if (!chunks.length) return "No speech was saved in this class yet.";
  const end = chunks.at(-1).ts, from = end - minutes * 60000;
  const recent = chunks.filter((c) => c.ts >= from);
  return askGemini(catchupPrompt(transcriptText(recent), hhmm(new Date(from)), hhmm(new Date(end))));
}

// ---------- "I'm away" marks and time-range catch-up ----------
// WHY: the app cannot know when you stopped listening. So you tell it: press "I'm away" and later "I'm back"
// while the class is recording. We save each gap as {from, to} (clock times), and "What did I miss" later
// summarizes ONLY the saved speech inside those gaps. For a finished class you can also type a from/to time.
// The marks are tiny, so they live in this browser's localStorage (per class), not in the database: no new
// table to create. The catch: they do not follow you to another device.
const awayKey = (id) => `cn_away_${store === cloud ? activeUserId : "device"}_${id}`;
function awayGaps(id) {
  try { const v = JSON.parse(localStorage.getItem(awayKey(id)) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function awaySave(id, list) {
  try { localStorage.setItem(awayKey(id), JSON.stringify(list.slice(-50))); } catch { /* storage blocked: marks just won't persist */ }
  document.dispatchEvent(new CustomEvent("cn-change"));
}
const awayOpen = (id) => awayGaps(id).find((g) => g.to == null) ?? null;
function markAway(id) {
  if (awayOpen(id)) return;
  awaySave(id, [...awayGaps(id), { from: Date.now(), to: null }]);
}
function markBack(id) {
  const list = awayGaps(id), gap = list.find((g) => g.to == null);
  if (!gap) return null;
  gap.to = Date.now();
  awaySave(id, list);
  return gap;
}
function clearAway(id) { try { localStorage.removeItem(awayKey(id)); } catch { /* ignore */ } document.dispatchEvent(new CustomEvent("cn-change")); }

// Summarize the saved speech between two timestamps. Lines are saved a few seconds after they are said, so
// the end is padded by 30 s to catch the last sentence of the gap.
async function catchUpRange(id, from, to) {
  const chunks = await dbBySession("chunks", id);
  const part = chunks.filter((c) => c.ts >= from && c.ts <= to + 30000);
  if (!part.length) return "No speech was saved between those times (was recording on, and the right time chosen?).";
  return askGemini(catchupPrompt(transcriptText(part), fmtTime(from), fmtTime(to)));
}
async function catchUpGaps(id) {
  const gaps = awayGaps(id).map((g) => ({ from: g.from, to: g.to ?? Date.now() })).filter((g) => g.to - g.from >= 5000);
  if (!gaps.length) return "";
  const out = [];
  for (const g of gaps) out.push(`**Away ${fmtTime(g.from)}–${fmtTime(g.to)}**\n${await catchUpRange(id, g.from, g.to)}`);
  return out.join("\n\n");
}

async function exportMarkdown(id) {
  const session = sessions.find((s) => s.id === id);
  if (!session) return;
  const notes = await notesFor(id);
  const md = `# ${session.title}\n\n_${new Date(session.startedAt).toLocaleString()}_\n\n`
    + (notes.map((n) => n.markdown).join("\n\n") || "(no notes yet)");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
  link.download = `${session.title.replace(/[^\w\- ]+/g, "").trim() || "class-notes"}.md`;
  link.click();
  URL.revokeObjectURL(link.href);
}

// Continue an old class: pick it in the (hidden-from-notes-page) "Start as" list on the Live page; the
// session button there then adds new lines and notes to it. Returns a message if it cannot be done now.
// Prepare a NEW class that will be saved in a folder (folderId null = no folder).
function startInFolder(folderId) {
  if (current) return `"${current.title}" is still recording. End that class session first.`;
  const pick = $("cnPick");
  pick.value = "new";
  pick.onchange();
  setNextFolder(folderId != null && foldersOk ? folderId : null);
  return "";
}

function continueClass(id) {
  if (current && current.id !== id) return `"${current.title}" is still recording. End that class session first.`;
  if (current) return "";
  const pick = $("cnPick");
  if (![...pick.options].some((o) => o.value === String(id))) return "That class is not available to continue.";
  pick.value = String(id);
  pick.onchange();
  return "";
}



// ---------- Paste a transcript (for a class you could not record) ----------
// Creates a normal class from pasted text: one saved line per non-empty line. A pasted transcript has no clock, so line N
// gets "minute N" of the lecture (the first line is 00:01, the 60th is 01:00). That keeps lines in order and gives every
// quote a label, but it is the line's position, not the real time. Real times in the text are not guessed at.
const IMPORT_MAX_LINES = 5000;
async function importTranscript({ title, text, folderId = null }) {
  title = String(title ?? "").trim();
  if (!title) throw new Error("Give the class a name first.");
  const lines = String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error("Paste the transcript text first.");
  if (lines.length > IMPORT_MAX_LINES) throw new Error(`That is ${lines.length} lines; the limit is ${IMPORT_MAX_LINES}. Paste it in parts.`);
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const startedAt = midnight.getTime();
  const id = await dbAdd("sessions", { title, kind: "class", startedAt, endedAt: startedAt + (lines.length + 1) * 60000, ...(foldersOk ? { folderId: folderId ?? null } : {}) });
  try {
    for (let i = 0; i < lines.length; i += 20) { // 20 at a time keeps the online store fast without flooding it
      await Promise.all(lines.slice(i, i + 20).map((t, j) => dbAdd("chunks", { sessionId: id, text: t, src: "pasted", ts: startedAt + (i + j + 1) * 60000 })));
    }
  } catch (err) { await deleteClass(id).catch(() => {}); throw err; } // never leave a half-saved class
  await refresh(id).catch(() => {});
  document.dispatchEvent(new CustomEvent("cn-change"));
  return id;
}

// ---------- Concept wiki (see wiki-core.js for the rules) ----------
// WHY a separate database: the wiki lives in its own small IndexedDB ("class-wiki"), so the notes database and its
// versions are untouched, and removing the whole feature later is just deleting this database.
// The wiki is stored on this device, one record per signed-in user (userKey) so two accounts never mix.
let wikiDb = null;
const wikiOpen = () => (wikiDb ??= new Promise((resolve, reject) => {
  const o = indexedDB.open("class-wiki", 1);
  o.onupgradeneeded = () => o.result.createObjectStore("wiki");
  o.onsuccess = () => resolve(o.result);
  o.onerror = () => reject(o.error);
}));
const wikiKey = () => (store === cloud ? String(activeUserId) : "device");
async function wikiGet() {
  const db = await wikiOpen();
  const rec = await new Promise((res, rej) => { const r = db.transaction("wiki").objectStore("wiki").get(wikiKey()); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  return rec ?? emptyWiki();
}
async function wikiPut(w) {
  const db = await wikiOpen();
  await new Promise((res, rej) => { const tx = db.transaction("wiki", "readwrite"); tx.objectStore("wiki").put(w, wikiKey()); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  document.dispatchEvent(new CustomEvent("cn-change"));
}
// Ask a question of the wiki only. Nothing is sent to Gemini unless some concept matches, and the answer is thrown away
// sentence by sentence unless it cites real quotes.
async function wikiAsk(question) {
  const q = String(question ?? "").trim();
  if (!q) throw new Error("Type a question first.");
  const wiki = await wikiGet();
  const pack = retrieveForQuestion(wiki, q);
  if (!pack.evidence.length) return { covered: false, sentences: [], used: [], concepts: [], why: "No concept in the wiki matches the words of the question." };
  const raw = await askGeminiJson(wikiAskPrompt(q, pack.evidence));
  return { ...checkAnswer(raw, pack.evidence), concepts: pack.concepts, why: "" };
}
async function wikiForget(id) { await wikiPut(removeClass(await wikiGet(), id)); }
const WIKI_WINDOW = 50000, WIKI_MAX_WINDOWS = 4; // a long class is read in up to 4 parts of about 12k tokens each
// Read one class's lecture lines, ask Gemini for concepts, keep only what passes the checks, add it to the wiki.
async function wikiBuildClass(id) {
  const session = sessions.find((s) => s.id === id);
  if (!session) throw new Error("That class is not available.");
  const chunks = await dbBySession("chunks", id);
  const lines = chunks.map((c) => ({ ts: c.ts, text: String(c.text ?? ""), src: "lecture" })).filter((l) => l.text.trim());
  // The class notes (written by ClassEcho from the lecture) are a second source. A quote found there is labelled "notes",
  // because it proves the notes say it, not that the teacher said those exact words.
  const noteRows = await notesFor(id);
  const noteLines = noteRows.flatMap((n) => String(n.markdown ?? "").split(/\r?\n/)
    .map((t) => t.replace(/^\s*(#+|[-*•]|\d+[.)])\s*/, "").replace(/\*\*/g, "").trim()).filter((t) => t.length > 3)
    .map((text) => ({ ts: n.toTs ?? session.startedAt, text, src: "notes" })));
  if (!lines.length && !noteLines.length) throw new Error("This class has no lecture lines or notes saved yet, so there is nothing to build concepts from.");
  // Split the lecture into windows of about WIKI_WINDOW characters (never in the middle of a line). Each window is one Gemini
  // request; later windows are told which concepts were already found so the same idea keeps the same name.
  const windows = []; let cur = "";
  for (const c of chunks) {
    const row = transcriptText([c]) + "\n";
    if (cur && cur.length + row.length > WIKI_WINDOW) { windows.push(cur); cur = ""; }
    cur += row;
  }
  if (cur) windows.push(cur);
  const cut = windows.length > WIKI_MAX_WINDOWS;
  const parts = windows.slice(0, WIKI_MAX_WINDOWS);
  if (!parts.length) parts.push(""); // notes only
  const notesText = noteLines.map((l) => l.text).join("\n").slice(0, 20000);
  const raw = { concepts: [], relations: [] }, seen = new Set();
  for (let i = 0; i < parts.length; i++) {
    const material = (parts[i] ? `=== LECTURE LINES${parts.length > 1 ? ` (part ${i + 1} of ${parts.length})` : ""} ===\n${parts[i]}\n\n` : "") + (i === 0 && notesText ? `=== CLASS NOTES ===\n${notesText}` : "");
    const got = await askGeminiJson(extractionPrompt(material, raw.concepts.map((c) => c?.name).filter(Boolean)));
    for (const c of Array.isArray(got?.concepts) ? got.concepts : []) { const k = nameKey(c?.name); if (k && !seen.has(k)) { seen.add(k); raw.concepts.push(c); } }
    if (Array.isArray(got?.relations)) raw.relations.push(...got.relations);
  }
  const ext = validateExtraction(raw, [...lines, ...noteLines]);
  const report = { lectureLines: lines.length, noteLines: noteLines.length, cut, asked: { concepts: Array.isArray(raw?.concepts) ? raw.concepts.length : 0, relations: Array.isArray(raw?.relations) ? raw.relations.length : 0 }, droppedItems: ext.droppedItems, sampleLecture: lines.slice(0, 4).map((l) => l.text.slice(0, 160)), sampleNotes: noteLines.slice(0, 4).map((l) => l.text.slice(0, 160)), gotRelations: (raw.relations ?? []).slice(0, 3) };
  if (!ext.concepts.length) throw new Error(`No concept could be backed by a quote from the class text (Gemini proposed ${report.asked.concepts}). Press the button again.`);
  const folder = folders.find((f) => f.id === session.folderId);
  const wiki = mergeClass(await wikiGet(), ext, { classId: id, classTitle: session.title, subject: folder?.name || "General", report });
  await wikiPut(wiki);
  return { concepts: ext.concepts.length, relations: ext.relations.length, dropped: ext.dropped, cut, report };
}
async function wikiExportZip() { return zipFiles(exportFiles(await wikiGet())); }

window.cnApi = {
  get sessions() { return sessions; },
  get folders() { return folders; },
  get foldersOk() { return foldersOk; },
  get reminders() { return reminders; },
  get remindersOk() { return remindersOk; },
  addReminder, toggleReminder, removeReminder,
  get recordingId() { return current?.id ?? null; },
  get ready() { return store === cloud ? !!activeUserId : true; },
  get userKey() { return store === cloud ? String(activeUserId) : "device"; },
  get where() { return store === cloud ? "your online account" : "this device"; },
  startInFolder,
  importTranscript,
  wiki: { ask: wikiAsk, suggest: (w) => suggestMerges(w), merge: async (k, d) => wikiPut(mergeConcepts(await wikiGet(), k, d)), unmerge: async (k, d) => wikiPut(unmergeConcept(await wikiGet(), k, d)), skip: async (a, b) => wikiPut(skipPair(await wikiGet(), a, b)), get: wikiGet, build: wikiBuildClass, forget: wikiForget, exportZip: wikiExportZip, pageOf, listConcepts },
  notesFor, chunksFor: (id) => dbBySession("chunks", id),
  ask: askAbout,
  coach: coachTurn,
  langs: LANGS, get replyLang() { return replyLangId; }, setReplyLang,
  explain: explainVisually, studyAid,
  files: filesOf, filesIn, addFile, fileToNotes, canReadFile: (f) => READABLE.test(f.mime), fileUrl, removeFile, FILE_MAX, ONLINE_MAX, storageUsage, get lastAddWasDevice() { return lastAddWasDevice; },
  catchUp: catchUpClass, catchUpRange, catchUpGaps, awayGaps, awayOpen, markAway, markBack, clearAway, updateNotes: updateNotesNow, exportMarkdown, continueClass,
  rename: renameClass, remove: deleteClass,
  async createFolder(name) {
    needFolders();
    name = String(name ?? "").trim();
    if (!name) return null;
    const id = await dbAdd("folders", { name });
    await refresh();
    return id;
  },
  async renameFolder(id, name) {
    needFolders();
    name = String(name ?? "").trim();
    const f = folders.find((x) => x.id === id);
    if (!f || !name) return;
    await dbPut("folders", { ...f, name });
    await refresh();
  },
  async deleteFolder(id) {
    needFolders();
    if (store === local) { // the browser database has no "on delete" rule, so un-file the classes ourselves
      for (const s of sessions.filter((x) => x.folderId === id)) await dbPut("sessions", { ...s, folderId: null });
    }
    await removeFolderFiles(id);
    await dbDel("folders", id);
    await refresh();
  },
  async moveClass(id, folderId) {
    needFolders();
    const session = sessions.find((s) => s.id === id);
    if (!session) return;
    session.folderId = folderId ?? null;
    if (current?.id === id) current.folderId = session.folderId; // so "End class" does not overwrite it
    await dbPut("sessions", session);
    await refresh();
  },
  friendly, renderMarkdown, fmtTime,
};

if (CLOUD) buildGate(); // cover the app right away, before we know whether anyone is signed in

(async function boot() {
  if (!CLOUD) { // no Supabase settings: keep notes in this browser only (no accounts)
    store = local;
    $("cnMain").hidden = false;
    startApp();
    return;
  }
  // If the emailed link was expired or already used, Supabase puts the reason in the address (#error_description=...).
  const linkError = new URLSearchParams(location.hash.slice(1)).get("error_description");
  recovering = /(^|[#&])type=recovery(&|$)/.test(location.hash); // opened from a "reset password" email
  try {
    // Loaded only now, and only in cloud mode, so a CDN problem cannot break the rest of the page.
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    sb = createClient(SUPABASE_URL, SUPABASE_KEY);
  } catch {
    showGateForm();
    authMsg("Could not load the sign-in library. Check your internet connection and reload.", true);
    return;
  }
  store = cloud;
  const { data } = await sb.auth.getSession(); // also picks up a login that arrived through the emailed link
  if (recovering && data.session) showRecovery(); // let them choose a new password before entering the app
  else applyUser(data.session?.user ?? null);
  if (linkError && !data.session) authMsg(linkError.replace(/\+/g, " ") + " Send a new link below.", true);
  sb.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") { recovering = true; showRecovery(); return; }
    if (recovering) return; // stay on the "choose a new password" screen until it is saved
    applyUser(session?.user ?? null);
  });
})();
