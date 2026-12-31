// library.js — the left navigation and the "Class notes" page (folders + chat about a class).
//
// WHAT IT DOES
//   1. A left sidebar (a bottom tab bar on phones) with two pages:
//        Class notes              — your classes in folders, and a chat to ask questions about each one
//        Live translation with class — the original screen (translation + recording)
//   2. The Class notes page: folder list on the left, and for the open class a summary card, quick
//      question chips (Summarize, Key points, Quiz me, What did I miss) and a chat.
//   3. "Continue recording" on a class jumps to the Live page with that class ready to continue.
//
// HOW IT FITS: notes.js owns the data (folders, classes, notes) and Gemini. It publishes a small set of
// functions as window.cnApi and fires a "cn-change" event whenever something changed. This file only
// calls those functions and redraws, so the recording code is not touched by the page design.

const A = () => window.cnApi;
const $ = (sel, root = document) => root.querySelector(sel);

// ---------- tiny helpers ----------
function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "html") node.innerHTML = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...kids.flat().filter((x) => x != null && x !== false));
  return node;
}
const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } },
};
const ICON = {
  notes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  live: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 1 0-7 0v6A3.5 3.5 0 0 0 12 15z"/><path d="M18.5 11.5a6.5 6.5 0 0 1-13 0M12 18v3"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  reminders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
  concepts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="8" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8.3 7l7.4.7M7.3 8.2l3.4 7.6M16.8 10.2l-3.4 5.6"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11l8-7 8 7v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z"/><path d="M9.5 20.500v-6h5v6"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v16h16"/><path d="M8 15l3.500-4 3 2.500L20 7"/></svg>',
  brief: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7.500" width="18" height="12" rx="2"/><path d="M9 7.500V5.500a1.500 1.500 0 0 1 1.500-1.500h3A1.500 1.500 0 0 1 15 5.500v2M3 13h18"/></svg>',
  code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.500 7L3.500 12l5 5M15.500 7l5 5-5 5"/></svg>',
  calc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v6M4 7h6M14 7h6M5 15l4 4M9 15l-4 4M14 15.500h6M14 19h6"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.500C10 5 7 4.500 3.500 5v13.500c3.500-.5 6.500 0 8.500 1.500 2-1.500 5-2 8.500-1.500V5C17 4.500 14 5 12 6.500zM12 6.500V20"/></svg>',
  cards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="13" height="12" rx="2"/><path d="M8 4.500h11a2 2 0 0 1 2 2V16"/></svg>',
  talk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11h-9l-4.500 4V16H4z"/><path d="M8.500 10.500h7"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.2 6.3L20.5 10.5l-6.3 2.2L12 19l-2.2-6.3L3.5 10.5l6.3-2.2z"/></svg>',
  clip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.9-8.9a3.4 3.4 0 0 1 4.8 4.8l-8.9 8.9a1.7 1.7 0 0 1-2.4-2.4l8.2-8.2"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
};
const icon = (name, cls = "") => h("span", { class: `lm-ic ${cls}`, "aria-hidden": "true", html: ICON[name] });

// ---------- styles ----------
const css = document.createElement("style");
css.textContent = `
  :root { --nav-w: 232px; --nav-h: 0px; }
  @media (min-width: 900px) { body { padding-left: var(--nav-w); } }
  @media (max-width: 899px) { :root { --nav-h: calc(64px + env(safe-area-inset-bottom)); } }
  main { padding-bottom: calc(48px + var(--dock-h) + var(--nav-h)) !important; }

  /* ---- sidebar / bottom bar ---- */
  #lmNav { position: fixed; z-index: 60; background: var(--panel); border: 0 solid var(--line); }
  #lmNav .lm-logo { display: flex; align-items: center; gap: 10px; padding: 4px 8px 18px; }
  #lmNav .lm-logo img { width: 36px; height: 36px; border-radius: 11px; box-shadow: 0 6px 16px var(--glow); }
  #lmNav .lm-logo b { font-size: 1.05rem; letter-spacing: -.02em; }
  #lmNav .lm-item { position: relative; width: 100%; justify-content: flex-start; gap: 12px; min-height: 52px; text-align: left;
    padding: 8px 12px; border-radius: 14px; background: transparent; color: var(--muted); font-weight: 650; line-height: 1.2; }
  #lmNav .lm-item small { display: block; font-weight: 500; font-size: .76rem; color: var(--muted); }
  #lmNav .lm-item .lm-ic { width: 22px; height: 22px; flex: none; }
  #lmNav .lm-item[aria-current=page] { background: var(--accent-soft); color: var(--accent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent); }
  #lmNav .lm-item[aria-current=page] small { color: var(--accent); opacity: .85; }
  #lmNav .lm-item.rec::after { content: ""; position: absolute; top: 10px; right: 12px; width: 9px; height: 9px;
    border-radius: 50%; background: var(--live); box-shadow: 0 0 0 4px color-mix(in srgb, var(--live) 25%, transparent); }
  @media (hover: hover) { #lmNav .lm-item:hover:not([aria-current=page]) { background: var(--soft); filter: none; } }
  @media (min-width: 900px) {
    #lmNav { top: 0; bottom: 0; left: 0; width: var(--nav-w); border-right-width: 1px; padding: max(20px, env(safe-area-inset-top)) 14px 20px;
      display: flex; flex-direction: column; gap: 6px; }
    #lmNav .lm-foot { margin-top: auto; padding: 8px; font-size: .78rem; color: var(--muted); }
    body > main > header img, body > main > header .brand small { display: none; }
  }
  @media (max-width: 899px) {
    #lmNav { left: 0; right: 0; bottom: 0; height: var(--nav-h); border-top-width: 1px; display: grid; grid-template-columns: repeat(3, 1fr);
      gap: 4px; padding: 6px max(10px, env(safe-area-inset-right)) env(safe-area-inset-bottom) max(10px, env(safe-area-inset-left));
      background: color-mix(in srgb, var(--panel) 92%, transparent); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); }
    #lmNav .lm-logo, #lmNav .lm-foot { display: none; }
    #lmNav .lm-item { flex-direction: column; justify-content: center; gap: 2px; min-height: 50px; padding: 4px; text-align: center; font-size: .8rem; }
    #lmNav .lm-item small { display: none; }
    #lmNav .lm-item.rec::after { top: 6px; right: calc(50% - 22px); }
    .dock { bottom: var(--nav-h) !important; padding-bottom: 12px !important; }
  }
  @media (max-width: 640px) { :root { --dock-h: 120px; } }

  /* ---- which page shows ---- */
  body[data-page=notes] #app, body[data-page=notes] #setup, body[data-page=notes] #cn, body[data-page=notes] #installHint,
  body[data-page=reminders] #app, body[data-page=reminders] #setup, body[data-page=reminders] #cn, body[data-page=reminders] #installHint,
  body[data-page=concepts] #app, body[data-page=concepts] #setup, body[data-page=concepts] #cn, body[data-page=concepts] #installHint { display: none !important; }
  body[data-page=reminders] #notesPage, body:not([data-page=reminders]) #remindersPage { display: none !important; }
  body[data-page=concepts] #notesPage, body[data-page=concepts] #remindersPage, body:not([data-page=concepts]) #conceptsPage { display: none !important; }
  body[data-page=live] #notesPage { display: none !important; }
  body[data-page=notes] main { max-width: 1280px; }
  body[data-page=reminders] main, body[data-page=concepts] main { max-width: 860px; }
  .lm-wtools { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
  .lm-wtools select, .lm-wtools input { min-height: 40px; }
  .lm-wtools input { flex: 1 1 160px; }
  .lm-ccard { display: block; width: 100%; text-align: left; padding: 12px 14px; margin-bottom: 8px; border-radius: 14px; background: var(--panel); border: 1px solid var(--line, rgba(128,128,128,.25)); color: inherit; }
  .lm-ccard small, .lm-wmeta { color: var(--muted); font-size: 13px; }
  .lm-wlink { display: inline; padding: 0; min-height: 0; background: none; border: 0; color: var(--accent, #6366f1); text-decoration: underline; font: inherit; }
  .lm-wquote { margin: 4px 0 10px; padding: 6px 10px; border-left: 3px solid var(--line, rgba(128,128,128,.4)); font-size: 14px; }
  .lm-wpage h3 { margin: 16px 0 6px; }
  .lm-wpage input[type=search], .lm-wpage input[type=text] { width: 100%; min-width: 0; font: inherit; font-size: 1rem; color: var(--text); background: var(--soft); border: 1px solid var(--line); border-radius: 14px; padding: 11px 14px; }
  .lm-wpage input:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 4px var(--accent-soft); }
  .lm-whero { margin: 4px 0 14px; }
  .lm-whero h2 { margin: 0 0 2px; font-size: 1.15rem; }
  .lm-whero p { margin: 0 0 10px; color: var(--muted); font-size: .92rem; }
  .lm-askrow { display: flex; gap: 8px; align-items: center; }
  .lm-askrow input { flex: 1 1 auto; }
  .lm-askrow button { flex: none; }
  .lm-qchips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .lm-qchip { min-height: 36px; padding: 6px 12px; border-radius: 999px; background: var(--accent-soft, rgba(99,102,241,.12)); color: var(--accent); font-size: .88rem; font-weight: 600; text-align: left; }
  .lm-answer { background: var(--panel); border: 1px solid var(--line); border-radius: 16px; padding: 14px 16px; margin: 12px 0; box-shadow: var(--shadow); }
  .lm-answer .lm-atext { font-size: 1.02rem; line-height: 1.55; margin: 0 0 8px; }
  .lm-answer .lm-atext sup { color: var(--accent); font-weight: 700; }
  .lm-answer h4 { margin: 14px 0 6px; font-size: .78rem; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); }
  .lm-answer .lm-wquote { margin: 0 0 8px; }
  .lm-answer.lm-none { color: var(--muted); }
  .lm-wsearch { margin: 6px 0 4px; }
  .lm-wcount { margin: 6px 2px 10px; color: var(--muted); font-size: .86rem; }
  .lm-wfold { margin: 14px 0; background: var(--panel); border: 1px solid var(--line); border-radius: 16px; padding: 4px 14px; }
  .lm-wfold > summary { cursor: pointer; padding: 10px 0; font-weight: 650; }
  .lm-wfold[open] > summary { border-bottom: 1px solid var(--line); margin-bottom: 12px; }
  .lm-wfold .lm-wtools select { flex: 1 1 100%; }
  @media (max-width: 560px) { .lm-wfold .lm-wtools button { flex: 1 1 auto; } }
  .lm-cpage { background: var(--panel); border: 1px solid var(--line); border-radius: 18px; padding: 16px 18px 8px; margin-top: 12px; box-shadow: var(--shadow); }
  .lm-cpage h2 { margin: 0 0 6px; font-size: 1.4rem; }
  .lm-pill { display: inline-block; padding: 3px 10px; border-radius: 999px; background: var(--accent-soft, rgba(99,102,241,.12)); color: var(--accent); font-size: .8rem; font-weight: 650; }
  .lm-cdef { font-size: 1.05rem; line-height: 1.55; margin: 12px 0 4px; }
  .lm-cpage h3 { font-size: .78rem; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); margin: 18px 0 8px; }
  .lm-lrow { background: var(--soft); border-radius: 12px; padding: 10px 12px; margin-bottom: 8px; }
  .lm-lrow .lm-wquote { margin: 6px 0 0; }
  .lm-ccard:active { transform: scale(.995); }
  @media (min-width: 1060px) {
    body[data-page=notes] main:has(#cn:not([hidden])) { display: block; }
  }

  /* ---- the Class notes page ---- */
  #notesPage { --lm-h: calc(100dvh - 96px); display: grid; grid-template-columns: 320px minmax(0, 1fr); gap: 18px; height: var(--lm-h); min-height: 480px; }
  .lm-col { min-height: 0; min-width: 0; display: flex; flex-direction: column; background: var(--panel); border: 1px solid var(--line);
    border-radius: var(--radius); box-shadow: var(--shadow); overflow: hidden; }
  .lm-ic { display: inline-grid; place-items: center; }
  .lm-ic svg { width: 100%; height: 100%; }

  /* left: library */
  .lm-libhead { display: flex; align-items: center; gap: 8px; padding: 16px 16px 8px; }
  .lm-libhead h2 { flex: 1; margin: 0; font-size: 1.1rem; }
  .lm-libhead button { flex: none; white-space: nowrap; padding: 8px 12px; gap: 6px; }
  .lm-search { padding: 0 16px 10px; }
  .lm-search input { padding: 9px 14px; border-radius: 12px; font-size: .95rem; }
  .lm-list { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 8px 14px; overscroll-behavior: contain; }
  .lm-empty { padding: 22px 14px; text-align: center; color: var(--muted); font-size: .92rem; }
  .lm-group { margin-bottom: 4px; border-radius: 12px; }
  .lm-group.drop { background: var(--accent-soft); outline: 2px dashed var(--accent); outline-offset: -2px; }
  .lm-ghead { display: flex; align-items: center; gap: 6px; padding: 6px 4px 6px 8px; border-radius: 10px; cursor: pointer; user-select: none; }
  .lm-ghead .lm-ic.chev { width: 14px; height: 14px; color: var(--muted); transition: transform .15s; }
  .lm-group.open .lm-ghead .lm-ic.chev { transform: rotate(90deg); }
  .lm-ghead .lm-ic.fold { width: 18px; height: 18px; color: var(--accent); }
  .lm-ghead .lm-gname { flex: 1; min-width: 0; font-weight: 650; font-size: .93rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lm-ghead .lm-count { font-size: .78rem; color: var(--muted); }
  .lm-label { padding: 10px 10px 4px; font-size: .74rem; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--muted); }
  .lm-startfolder { color: var(--accent) !important; }
  .lm-navtoggle { margin-left: auto; width: 32px; height: 32px; min-height: 0; padding: 0; border-radius: 10px; display: grid; place-items: center; background: transparent; color: var(--muted); border: 1px solid var(--line, rgba(128,128,128,.3)); }
  .lm-navtoggle .lm-ic { width: 16px; height: 16px; transform: rotate(180deg); transition: transform .2s; }
  body.nav-collapsed .lm-navtoggle .lm-ic { transform: none; }
  @media (max-width: 899px) { .lm-navtoggle { display: none; } }
  @media (min-width: 900px) {
    body { transition: padding-left .2s; }
    body.nav-collapsed { --nav-w: 76px; }
    #lmNav { transition: width .2s; overflow: hidden; }
    body.nav-collapsed #lmNav { padding-left: 10px; padding-right: 10px; }
    body.nav-collapsed #lmNav .lm-logo { flex-direction: column; gap: 10px; padding: 4px 0 14px; }
    body.nav-collapsed #lmNav .lm-logo b, body.nav-collapsed #lmNav .lm-lbl, body.nav-collapsed #lmNav .lm-foot { display: none; }
    body.nav-collapsed #lmNav .lm-item { justify-content: center; padding-left: 0; padding-right: 0; }
    body.nav-collapsed #lmNav .lm-badge { position: absolute; top: 4px; right: 6px; margin: 0; min-width: 18px; height: 18px; font-size: .68rem; }
    body.nav-collapsed #lmNav .lm-item.rec::after { top: 8px; right: 10px; }
  }
  #lmNav .lm-badge { margin-left: auto; min-width: 22px; height: 22px; padding: 0 6px; border-radius: 999px; background: var(--accent); color: #fff; font-size: .75rem; font-weight: 700; display: grid; place-items: center; }
  #lmNav .lm-badge[hidden] { display: none; }
  @media (max-width: 899px) { #lmNav .lm-badge { position: absolute; top: 4px; right: calc(50% - 26px); margin: 0; } }
  #remindersPage { display: block; }
  .lm-rhead { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
  .lm-rhead h2 { margin: 0; font-size: 1.15rem; flex: 1; }
  .lm-rtabs { display: flex; gap: 6px; }
  .lm-rtabs button[aria-pressed=true] { background: var(--accent-soft); color: var(--accent); }
  .lm-rcard { display: grid; grid-template-columns: auto 1fr; gap: 12px; padding: 14px; margin-bottom: 10px; border-radius: 16px; background: var(--panel); border: 1px solid var(--line, rgba(128,128,128,.25)); }
  .lm-rcard.done { opacity: .62; }
  .lm-rcard.done .lm-rtitle { text-decoration: line-through; }
  .lm-rcard input[type=checkbox] { width: 22px; height: 22px; margin-top: 2px; accent-color: var(--accent); }
  .lm-rtitle { font-weight: 700; margin: 0 0 4px; }
  .lm-rdetail { margin: 6px 0; line-height: 1.5; white-space: pre-wrap; }
  .lm-rmeta { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: .82rem; color: var(--muted); }
  .lm-rkind { padding: 2px 9px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); font-weight: 700; text-transform: capitalize; }
  .lm-rdue { padding: 2px 9px; border-radius: 999px; background: color-mix(in srgb, #d93025 14%, transparent); color: #d93025; font-weight: 700; }
  .lm-racts { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
  .lm-fmeta .lm-dev { margin-left: 6px; padding: 1px 7px; border-radius: 999px; background: var(--soft); font-size: .7rem; font-weight: 700; }
  .lm-meter { margin-top: 8px; display: grid; gap: 5px; }
  .lm-bar { display: block; height: 6px; border-radius: 99px; background: var(--soft); overflow: hidden; }
  .lm-bar i { display: block; height: 100%; background: var(--accent); border-radius: 99px; }
  .lm-bar.warn i { background: #d93025; }
  .lm-lang { min-height: 36px; max-width: 190px; border-radius: 999px; padding: 0 10px; font-size: .85rem; }
  .lm-err { margin: 6px 0 0; color: var(--error); font-size: .88rem; }
  .lm-sub { margin: 14px 0 6px; font-size: .88rem; color: var(--muted); }
  .lm-addto { width: 100%; justify-content: flex-start; text-align: left; margin-bottom: 6px; }
  .lm-addto small { margin-left: auto; color: var(--muted); }
  .lm-cite { display: inline-block; margin: 0 2px; padding: 0 7px; min-height: 0; border-radius: 999px; border: 1px solid var(--accent); background: var(--accent-soft); color: var(--accent); font-size: 12px; font-weight: 700; line-height: 20px; cursor: pointer; vertical-align: baseline; }
  span.lm-cite { cursor: default; }
  .lm-srclines { max-height: 50vh; overflow: auto; margin: 6px 0; }
  .lm-srclines p { margin: 6px 0; }
  .lm-cardbox { margin-top: 10px; max-width: 520px; }
  .lm-card { display: block; width: 100%; min-height: 150px; padding: 18px; border-radius: 16px; border: 2px solid var(--accent); background: var(--accent-soft); color: inherit; text-align: center; cursor: pointer; font-size: 18px; }
  .lm-card.flip { background: var(--panel); }
  .lm-cardface { display: flex; flex-direction: column; gap: 10px; align-items: center; justify-content: center; min-height: 112px; }
  .lm-cardface small { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--accent); }
  .lm-cardface .lm-cardhint { text-transform: none; letter-spacing: 0; font-weight: 500; opacity: .65; }
  .lm-cardbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
  #lmAway { position: fixed; right: 16px; bottom: 16px; z-index: 40; min-height: 44px; padding: 0 18px; border-radius: 999px; background: var(--panel); color: var(--accent); border: 1.5px solid var(--accent); font-weight: 700; box-shadow: 0 4px 16px rgb(0 0 0 / .18); }
  #lmAway.away { background: var(--live); color: #fff; border-color: var(--live); }
  #lmAway[hidden] { display: none; }
  .lm-trange { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
  .lm-trange input, .lm-trange select { min-height: 40px; }
  .lm-err { color: var(--live); margin: 4px 0; min-height: 1em; }
  .lm-livebtn { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px; border-radius: 999px; background: var(--panel); color: var(--accent); border: 1px solid var(--accent); font-weight: 600; }
  .lm-livebtn .lm-ic { width: 17px; height: 17px; }
  .lm-vis { margin-top: 10px; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
  .lm-visual { width: 100%; max-width: 640px; height: auto; border-radius: 12px; border: 1px solid var(--line, rgba(128,128,128,.3)); background: #fff; }
  .lm-talk { width: min(560px, calc(100vw - 24px)); }
  .lm-tnote { margin: 0 0 10px; color: var(--muted); font-size: .9rem; }
  .lm-tlog { height: min(46vh, 380px); overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding: 4px 2px; }
  .lm-tmsg { max-width: 88%; padding: 9px 13px; border-radius: 14px; line-height: 1.45; background: var(--panel); border: 1px solid var(--line, rgba(128,128,128,.25)); }
  .lm-tmsg.student { align-self: flex-end; background: var(--accent); color: #fff; border-color: transparent; }
  .lm-tmsg.result { max-width: 100%; }
  .lm-tstat { min-height: 1.3em; margin: 8px 0; color: var(--muted); font-size: .88rem; }
  .lm-tform { display: flex; gap: 8px; align-items: center; }
  .lm-tform input { flex: 1; min-width: 0; }
  .lm-tmic { flex: none; width: 42px; height: 42px; border-radius: 50%; padding: 0; display: grid; place-items: center; background: var(--panel); color: var(--accent); border: 1px solid var(--accent); }
  .lm-tmic.on { background: #d93025; color: #fff; border-color: #d93025; animation: lmPulse 1.2s infinite; }
  .lm-tmic .lm-ic { width: 20px; height: 20px; }
  @keyframes lmPulse { 50% { box-shadow: 0 0 0 7px rgba(217,48,37,.2); } }
  .lm-trow { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 12px; font-size: .88rem; }
  .lm-trow .lm-sp { flex: 1; }
  .lm-more { min-height: 32px; width: 32px; padding: 0; border-radius: 10px; background: transparent; color: var(--muted); flex: none; }
  .lm-more .lm-ic { width: 18px; height: 18px; }
  @media (hover: hover) { .lm-more:hover:not(:disabled) { background: var(--soft); filter: none; } .lm-ghead:hover, .lm-item:hover { background: var(--soft); } }
  .lm-class { display: flex; align-items: center; gap: 4px; padding: 8px 4px 8px 10px; margin: 1px 0; border-radius: 12px; cursor: pointer; border: 1px solid transparent; }
  .lm-group .lm-class { margin-left: 0; }
  .lm-kids { margin: 2px 0 8px 17px; padding-left: 10px; border-left: 2px solid color-mix(in srgb, var(--accent) 30%, transparent); }
  .lm-class .lm-cic { flex: none; width: 30px; height: 30px; margin-right: 8px; border-radius: 9px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent); }
  .lm-class .lm-cic .lm-ic { width: 16px; height: 16px; }
  .lm-class .lm-cic.rec { background: color-mix(in srgb, #d93025 16%, transparent); color: #d93025; }
  .lm-class.lm-frow { min-height: 0; padding: 5px 8px; margin-top: 6px; border: 1px dashed color-mix(in srgb, var(--muted) 45%, transparent); border-radius: 10px; }
  .lm-class.lm-frow .lm-ctitle { font-weight: 600; font-size: .82rem; color: var(--muted); }
  .lm-class.lm-frow[aria-current=true] { border-style: solid; }
  .lm-none { padding: 8px 6px; font-size: .84rem; color: var(--muted); line-height: 1.4; }
  .lm-none .lm-ic { width: 14px; height: 14px; vertical-align: -2px; color: var(--accent); }
  .lm-label .lm-lcount { margin-left: 6px; padding: 1px 7px; border-radius: 999px; background: var(--soft); font-size: .72rem; }
  .lm-class[aria-current=true] { background: var(--accent-soft); border-color: color-mix(in srgb, var(--accent) 40%, transparent); }
  .lm-class .lm-ctext { flex: 1; min-width: 0; }
  .lm-class .lm-ctitle { font-weight: 600; font-size: .94rem; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lm-class .lm-cmeta { font-size: .76rem; color: var(--muted); }
  .lm-rec { color: var(--live); font-weight: 700; }
  .lm-rec::before { content: "● "; }
  .lm-class.dragging { opacity: .45; }

  /* right: the class */
  .lm-head { display: flex; align-items: center; gap: 10px; padding: 14px 16px; border-bottom: 1px solid var(--line); }
  .lm-head .lm-back { display: none; min-height: 40px; width: 40px; padding: 0; background: transparent; color: var(--text); border: 1px solid var(--line); flex: none; }
  .lm-head .lm-back .lm-ic { width: 20px; height: 20px; }
  .lm-htext { flex: 1; min-width: 0; }
  .lm-htext h2 { margin: 0; font-size: 1.15rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lm-htext small { color: var(--muted); font-size: .8rem; }
  .lm-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 16px; overscroll-behavior: contain; scroll-behavior: smooth; }
  .lm-inner { max-width: 760px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }

  .lm-summary { border: 1px solid var(--line); border-radius: 18px; background: var(--soft); overflow: hidden; }
  .lm-sumhead { display: flex; align-items: center; gap: 8px; padding: 12px 14px 0; }
  .lm-sumhead b { flex: 1; font-size: .78rem; letter-spacing: .06em; text-transform: uppercase; color: var(--accent); }
  .lm-sumbody { position: relative; padding: 6px 16px 14px; max-height: 15rem; overflow: hidden; }
  .lm-summary.open .lm-sumbody { max-height: none; }
  .lm-summary:not(.open) .lm-sumbody.clip::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 64px;
    background: linear-gradient(transparent, var(--soft)); pointer-events: none; }
  .lm-sumbody h3 { font-size: 1.02rem; margin: 14px 0 6px; } .lm-sumbody h4, .lm-sumbody h5, .lm-sumbody h6 { margin: 12px 0 4px; }
  .lm-sumbody h3:first-child, .lm-sumbody h4:first-child { margin-top: 8px; }
  .lm-sumbody ul { margin: 0 0 8px; padding-left: 20px; } .lm-sumbody p { margin: 0 0 8px; }
  .lm-sumfoot { display: flex; justify-content: center; padding: 0 12px 12px; }
  .lm-sumbody .lm-none { color: var(--muted); font-size: .93rem; margin: 10px 0 4px; }

  /* attachments */
  .lm-files { border: 1px solid var(--line); border-radius: 18px; background: var(--panel); padding: 12px 14px; }
  .lm-files.drop { border-color: var(--accent); background: var(--accent-soft); }
  .lm-fhead { display: flex; align-items: center; gap: 8px; }
  .lm-fhead b { flex: 1; font-size: .78rem; letter-spacing: .06em; text-transform: uppercase; color: var(--accent); }
  .lm-fhint { margin: 6px 0 0; font-size: .84rem; color: var(--muted); }
  .lm-flist { display: flex; flex-direction: column; gap: 2px; margin-top: 8px; max-height: 15rem; overflow-y: auto; }
  .lm-file { display: flex; align-items: center; gap: 12px; padding: 6px 4px 6px 6px; border-radius: 12px; cursor: pointer; }
  .lm-file .lm-thumb { width: 44px; height: 44px; flex: none; border-radius: 10px; overflow: hidden; display: grid; place-items: center;
    background: var(--soft); border: 1px solid var(--line); font-size: .7rem; font-weight: 800; color: var(--accent); letter-spacing: .03em; }
  .lm-file .lm-thumb img { width: 100%; height: 100%; object-fit: cover; }
  .lm-file .lm-ftext { flex: 1; min-width: 0; }
  .lm-file .lm-fname { font-weight: 600; font-size: .93rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lm-file .lm-fmeta { font-size: .76rem; color: var(--muted); }
  @media (hover: hover) { .lm-file:hover { background: var(--soft); } }
  .lm-chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .lm-chip { min-height: 38px; padding: 6px 14px; border-radius: 999px; background: var(--panel); color: var(--text);
    border: 1px solid var(--line); font-weight: 600; font-size: .9rem; }
  .lm-chip .lm-ic { width: 16px; height: 16px; color: var(--accent); }
  @media (hover: hover) { .lm-chip:hover:not(:disabled) { background: var(--accent-soft); border-color: var(--accent); filter: none; } }

  .lm-msgs { display: flex; flex-direction: column; gap: 16px; }
  .lm-u { align-self: flex-end; max-width: 85%; padding: 10px 16px; border-radius: 20px 20px 6px 20px; background: var(--accent-soft);
    color: var(--text); white-space: pre-wrap; overflow-wrap: anywhere; }
  .lm-a { display: flex; gap: 12px; align-items: flex-start; }
  .lm-a .lm-av { width: 30px; height: 30px; flex: none; border-radius: 50%; display: grid; place-items: center;
    background: linear-gradient(135deg, var(--accent), var(--accent-2)); color: #fff; }
  .lm-a .lm-av .lm-ic { width: 16px; height: 16px; }
  .lm-a .lm-abody { flex: 1; min-width: 0; overflow-wrap: anywhere; padding-top: 3px; }
  .lm-abody p { margin: 0 0 8px; } .lm-abody ul { margin: 0 0 8px; padding-left: 20px; }
  .lm-abody h3, .lm-abody h4 { font-size: 1rem; margin: 12px 0 4px; }
  .lm-abody.err { color: var(--error); }
  .lm-tag { display: inline-block; padding: 1px 10px; border-radius: 999px; font-size: .74rem; font-weight: 750; letter-spacing: .03em; text-transform: uppercase; }
  .lm-tag.from { background: color-mix(in srgb, var(--level) 18%, transparent); color: var(--level); }
  .lm-tag.beyond { background: var(--accent-soft); color: var(--accent); }
  .lm-think { display: inline-flex; gap: 5px; padding-top: 10px; }
  .lm-think i { width: 7px; height: 7px; border-radius: 50%; background: var(--muted); animation: lmDot 1.1s infinite ease-in-out; }
  .lm-think i:nth-child(2) { animation-delay: .15s; } .lm-think i:nth-child(3) { animation-delay: .3s; }
  @keyframes lmDot { 0%, 80%, 100% { opacity: .25; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }

  .lm-composer { border-top: 1px solid var(--line); padding: 10px 14px calc(12px) ; background: var(--panel); }
  .lm-cbox { max-width: 760px; margin: 0 auto; border: 1px solid var(--line); border-radius: 22px; background: var(--soft); padding: 8px 8px 8px 16px;
    display: flex; flex-direction: column; gap: 4px; transition: border-color .15s, box-shadow .15s; }
  .lm-cbox:focus-within { border-color: var(--accent); box-shadow: 0 0 0 4px var(--accent-soft); }
  .lm-cbox textarea { width: 100%; resize: none; border: 0; background: transparent; color: var(--text); font: inherit; font-size: 1rem;
    line-height: 1.45; max-height: 9rem; padding: 6px 0 2px; outline: none; }
  .lm-crow { display: flex; align-items: center; gap: 8px; }
  .lm-crow select { width: auto; max-width: 62%; padding: 6px 30px 6px 12px; font-size: .84rem; border-radius: 999px; background-color: var(--panel); background-position: right 10px center; }
  .lm-crow .lm-sp { flex: 1; }
  .lm-attach { width: 36px; min-height: 36px; height: 36px; padding: 0; border-radius: 50%; flex: none; background: var(--panel); color: var(--text); border: 1px solid var(--line); }
  .lm-attach .lm-ic { width: 18px; height: 18px; }
  .lm-pending { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px 0 2px; }
  .lm-pending:empty { display: none; }
  .lm-pchip { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 4px 6px 4px 12px; border-radius: 999px; background: var(--panel); border: 1px solid var(--line); font-size: .84rem; font-weight: 600; }
  .lm-pchip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
  .lm-pchip button { min-height: 24px; width: 24px; padding: 0; border-radius: 50%; background: transparent; color: var(--muted); font-size: 1rem; line-height: 1; }
  .lm-send { width: 40px; min-height: 40px; height: 40px; padding: 0; border-radius: 50%; flex: none; }
  .lm-send .lm-ic { width: 20px; height: 20px; }
  .lm-hint { text-align: center; font-size: .74rem; color: var(--muted); margin: 6px 0 0; }

  .lm-blank { flex: 1; display: grid; place-items: center; padding: 30px; text-align: center; color: var(--muted); }
  .lm-blank .lm-big { width: 60px; height: 60px; margin: 0 auto 14px; border-radius: 50%; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent); }
  .lm-blank .lm-big .lm-ic { width: 28px; height: 28px; }
  .lm-blank h3 { margin: 0 0 6px; color: var(--text); font-size: 1.15rem; }
  .lm-blank p { margin: 0 auto 14px; max-width: 34ch; }
  #cnImport { margin: 0 16px 10px; }

  /* phones: one column at a time (list, then the class) */
  @media (max-width: 899px) {
    #notesPage { --lm-h: calc(100dvh - 76px - var(--nav-h)); grid-template-columns: minmax(0, 1fr); gap: 0; }
    #notesPage[data-view=list] .lm-chatcol, #notesPage[data-view=chat] .lm-libcol { display: none; }
    .lm-head .lm-back { display: inline-flex; }
    .lm-scroll { padding: 12px; }
    .lm-sumbody { max-height: 9.5rem; }
    .lm-chips { flex-wrap: nowrap; overflow-x: auto; margin: 0 -12px; padding: 0 12px 2px; scrollbar-width: none; }
    .lm-chip { flex: none; }
    .lm-hint { display: none; }
    .lm-u { max-width: 92%; }
  }
  @media (max-width: 480px) { .lm-head .lm-cont-txt { display: none; } .lm-head .lm-cont { padding: 8px 12px; } }

  /* menus, dialogs, toast */
  .lm-menu { position: fixed; z-index: 90; min-width: 190px; padding: 6px; background: var(--panel); border: 1px solid var(--line);
    border-radius: 14px; box-shadow: 0 12px 36px rgba(0,0,0,.28); }
  .lm-menu button { width: 100%; justify-content: flex-start; min-height: 40px; padding: 8px 12px; border-radius: 10px; background: transparent; color: var(--text); font-weight: 550; }
  .lm-menu button.danger { color: var(--error); }
  @media (hover: hover) { .lm-menu button:hover { background: var(--soft); filter: none; } }
  dialog.lm-dlg { width: min(420px, calc(100vw - 32px)); padding: 22px; border: 1px solid var(--line); border-radius: 20px; background: var(--panel); color: var(--text);
    box-shadow: 0 24px 70px rgba(0,0,0,.4); }
  dialog.lm-dlg::backdrop { background: rgba(10,10,20,.5); backdrop-filter: blur(3px); }
  .lm-dlg h3 { margin: 0 0 6px; font-size: 1.15rem; } .lm-dlg p { margin: 0 0 14px; color: var(--muted); font-size: .92rem; }
  .lm-dlg .lm-acts { display: flex; gap: 8px; justify-content: flex-end; margin-top: 16px; flex-wrap: wrap; }
  .lm-dlg .lm-acts .danger { background: var(--error); color: #fff; }
  .lm-radios { display: flex; flex-direction: column; gap: 2px; max-height: 40vh; overflow: auto; margin-bottom: 10px; }
  .lm-radios label { flex-direction: row; align-items: center; gap: 10px; font-size: .95rem; font-weight: 550; color: var(--text); padding: 8px 10px; border-radius: 10px; cursor: pointer; }
  .lm-radios label:hover { background: var(--soft); } .lm-radios input { width: auto; accent-color: var(--accent); }
  #lmToast { position: fixed; z-index: 95; left: 50%; bottom: calc(var(--nav-h) + 18px); transform: translate(-50%, 20px); opacity: 0; pointer-events: none;
    max-width: min(520px, calc(100vw - 28px)); padding: 12px 18px; border-radius: 14px; background: var(--text); color: var(--bg); font-size: .92rem; font-weight: 550;
    box-shadow: 0 10px 30px rgba(0,0,0,.3); transition: opacity .2s, transform .2s; }
  #lmToast.on { opacity: 1; transform: translate(-50%, 0); }

  /* ================= learning-app look: course cards, colourful tiles, a dark lecture screen for captions ================= */
  :root {
    --bg: #f5f7fa; --glow: rgba(29,86,219,.10); --panel: #ffffff; --soft: #f1f4f9; --text: #14213d; --muted: #566179; --line: #dfe5ee;
    --accent: #1d56db; --accent-2: #1d56db; --accent-soft: #e6eefc; --seg-on: #ffffff; --radius: 14px;
    --sun: #ffc93c; --ink: #101c3a; --tint: 13%;
    --shadow: 0 1px 3px rgba(20,33,61,.07);
  }
  @media (prefers-color-scheme: dark) { :root {
    --bg: #0d1220; --glow: rgba(110,156,255,.12); --panel: #161d2f; --soft: #1e2740; --text: #eef2fb; --muted: #a3aec6; --line: #2a3552;
    --accent: #7ba6ff; --accent-2: #7ba6ff; --accent-soft: #20325e; --accent-text: #0d1220; --seg-on: #2a3860; --ink: #1b2a55; --tint: 24%;
    --shadow: 0 1px 3px rgba(0,0,0,.4); } }
  body { background: var(--bg) !important; }
  header { background: var(--bg); backdrop-filter: none; -webkit-backdrop-filter: none; }
  h1 { font-size: 1.35rem; font-weight: 800; letter-spacing: -.02em; }
  header img, #lmNav .lm-logo img { box-shadow: none; border-radius: 10px; }
  .card { border: 1px solid var(--line); box-shadow: var(--shadow); }
  button { border-radius: 10px; font-weight: 700; }
  button.secondary { background: var(--panel); color: var(--text); border: 1px solid var(--line); box-shadow: none; }
  select, input[type=text], input[type=search], input[type=email], input[type=password] { border-radius: 10px; }
  .langbar select { font-size: 1rem; font-weight: 650; padding: 12px 36px 12px 14px; border-radius: 10px; }
  .seg { border-radius: 10px; } .seg button { border-radius: 8px; }
  .feat { border-radius: 12px; background: var(--panel); }
  .feat .ic { background: var(--soft); color: var(--muted); border-radius: 10px; }
  .feat[aria-pressed=true] { background: var(--accent-soft); border-color: transparent; }
  .feat[aria-pressed=true] .ic { background: var(--accent); color: var(--accent-text); }
  #sessionBtn:not(.live) { background: var(--sun) !important; color: #14213d !important; }
  #sessionBtn { box-shadow: none !important; border-radius: 12px; min-height: 54px; font-weight: 800; }

  /* menu */
  #lmNav .lm-item { min-height: 46px; border-radius: 10px; font-weight: 650; }
  #lmNav .lm-item small { display: none; }
  #lmNav .lm-item[aria-current=page] { background: var(--accent); box-shadow: none; color: var(--accent-text); }
  #lmNav .lm-item[aria-current=page] .lm-badge { background: var(--accent-text); color: var(--accent); }
  #lmNav .lm-short { display: none; }
  @media (max-width: 899px) {
    #lmNav { box-shadow: 0 -2px 12px rgba(20,33,61,.07); grid-template-columns: repeat(5, minmax(0, 1fr)); background: var(--panel); backdrop-filter: none; -webkit-backdrop-filter: none; gap: 0; }
    #lmNav .lm-item { font-size: .73rem; padding: 4px 0; }
    #lmNav .lm-item[aria-current=page] { background: transparent; color: var(--accent); }
    #lmNav .lm-item[aria-current=page] .lm-badge { background: var(--accent); color: var(--accent-text); }
    #lmNav .lm-badge { right: calc(50% - 28px); top: 3px; min-width: 18px; height: 18px; padding: 0 5px; font-size: .68rem; }
    #lmNav .lm-long { display: none; } #lmNav .lm-short { display: inline; }
  }

  /* captions = a dark lecture screen */
  .captions-head h2 { font-size: 1.1rem; font-weight: 800; }
  #log, #log:empty { --text: #ffffff; --muted: #aab8da; --line: rgba(255,255,255,.12); --accent: #ffd769; --accent-soft: rgba(255,215,105,.15); --error: #ff9aa2;
    color: #fff; background: #101c3a; border: 0; border-radius: 16px; box-shadow: none; scrollbar-color: rgba(255,255,255,.3) transparent; }
  .row .dst { font-size: 1.2rem; line-height: 1.5; }
  @media (max-width: 640px) { .langbar { grid-template-columns: 1fr 1fr; } .langbar .arrow { display: none; } #cn { margin-top: 0 !important; order: -1; }
    .dock { background: var(--panel) !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; box-shadow: none !important; }
    body:has(#sessionBtn.live) #app > section:not(#cn) { order: -2; } }
  @media (min-width: 1000px) {
    body[data-page=live] main:has(#cn:not([hidden])) { display: block !important; }
    body[data-page=live] #app { display: grid; grid-template-columns: minmax(0, 1fr) minmax(340px, 380px); grid-template-rows: auto auto 1fr; column-gap: 24px; row-gap: 16px; align-items: start; }
    body[data-page=live] main:has(#cn:not([hidden])) #app > #cn, body[data-page=live] #app > #cn { grid-column: 2 !important; grid-row: 1 !important; margin-top: 0 !important; position: static !important; max-height: none !important; overflow: visible !important; }
    body[data-page=live] #app > .hero { grid-column: 2; grid-row: 2; }
    body[data-page=live] #app > .card { padding: 20px; }
    body[data-page=live] #app > section:not(#cn) { grid-column: 1; grid-row: 1 / span 3; }
    body[data-page=live] #app > #installHint { grid-column: 1 / -1; }
    body[data-page=live] .langbar { grid-template-columns: 1fr 1fr; } body[data-page=live] .langbar .arrow { display: none; }
    body[data-page=live] .features { grid-template-columns: 1fr; } body[data-page=live] .feat { min-height: 52px; } body[data-page=live] .feat .ic { display: none; }
    body[data-page=live] #log { height: calc(100dvh - 215px); min-height: 420px; padding: 8px 28px; }
    body[data-page=live] #sessionBtn { width: 100%; }
  }

  /* ---- Home ---- */
  body:not([data-page=home]) #homePage { display: none !important; }
  body[data-page=home] main > :not(header):not(#homePage) { display: none !important; }
  body:not([data-page=live]) { --dock-h: 0px; }
  #homePage { display: flex; flex-direction: column; gap: 30px; }
  #homePage h2 { font-size: 1.3rem; font-weight: 800; margin: 0; }
  .hm-hero { position: relative; overflow: hidden; display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); align-items: center; gap: 20px; padding: 36px 40px; border-radius: 20px; background: var(--ink); color: #fff; }
  .hm-hero h2 { font-size: clamp(1.55rem, 3.2vw, 2.25rem) !important; line-height: 1.15; letter-spacing: -.03em; max-width: 15em; }
  .hm-hero p { margin: 10px 0 20px; color: #c6d2ee; font-size: 1.02rem; max-width: 32em; }
  .hm-cta { display: flex; flex-wrap: wrap; gap: 10px; }
  .hm-cta button { min-height: 48px; padding: 10px 20px; }
  .hm-cta .hm-go { background: var(--sun); color: #14213d; }
  .hm-cta .hm-alt { background: transparent; color: #fff; border: 1.5px solid rgba(255,255,255,.45); }
  .hm-cta .lm-ic { width: 18px; height: 18px; }
  .hm-hero > svg { width: 100%; max-height: 220px; }
  .hm-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
  .hm-link { background: transparent; color: var(--accent); min-height: 40px; padding: 4px 6px; font-size: .95rem; }
  .hm-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
  .hm-card { display: flex; flex-direction: column; align-items: stretch; justify-content: flex-start; gap: 0; padding: 0; text-align: left; background: var(--panel); color: var(--text); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; box-shadow: var(--shadow); white-space: normal; }
  .hm-cover { position: relative; display: block; height: 112px; background: var(--c); color: #fff; overflow: hidden; }
  .hm-cover > svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .hm-cover .lm-ic { position: absolute; left: 16px; bottom: 14px; width: 40px; height: 40px; }
  .hm-live { position: absolute; top: 10px; left: 10px; padding: 3px 9px; border-radius: 6px; background: #d42a3f; font-size: .75rem; font-weight: 800; }
  .hm-body { display: flex; flex-direction: column; gap: 4px; padding: 12px 14px 14px; flex: 1; }
  .hm-title { font-weight: 750; font-size: 1rem; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .hm-meta { color: var(--muted); font-size: .84rem; font-weight: 500; }
  .hm-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  .hm-tile { display: flex; align-items: center; justify-content: flex-start; gap: 12px; padding: 14px; text-align: left; border-radius: 14px; background: color-mix(in srgb, var(--c) var(--tint), var(--panel)); color: var(--text); min-height: 76px; white-space: normal; }
  .hm-tile .hm-ti { flex: none; width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center; background: var(--c); color: #fff; }
  .hm-tile .hm-ti .lm-ic { width: 24px; height: 24px; }
  .hm-tile > span:last-child { min-width: 0; }
  .hm-tile b { display: block; font-size: .98rem; line-height: 1.25; overflow-wrap: anywhere; }
  .hm-tile small { display: block; margin-top: 2px; color: var(--muted); font-weight: 500; font-size: .84rem; line-height: 1.3; }
  .hm-todo { display: flex; align-items: center; justify-content: flex-start; gap: 12px; width: 100%; padding: 14px 16px; text-align: left; background: var(--panel); color: var(--text); border: 1px solid var(--line); border-radius: 12px; margin-bottom: 8px; white-space: normal; }
  .hm-todo .lm-ic { flex: none; width: 20px; height: 20px; color: var(--accent); }
  .hm-todo span:nth-child(2) { flex: 1; min-width: 0; }
  @media (hover: hover) { .hm-card, .hm-tile { transition: transform .15s, box-shadow .15s; } .hm-card:hover, .hm-tile:hover { transform: translateY(-2px); box-shadow: 0 8px 22px rgba(20,33,61,.13); filter: none; } }
  @media (max-width: 1100px) { .hm-cards, .hm-tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  @media (max-width: 720px) {
    #homePage { gap: 26px; }
    .hm-hero { grid-template-columns: 1fr; padding: 24px 20px; border-radius: 16px; } .hm-hero > svg { display: none; }
    .hm-hero p { font-size: .96rem; margin: 8px 0 16px; } .hm-cta button { flex: 1 1 auto; }
    .hm-cards { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; margin: 0 -14px; padding: 2px 14px 6px; scroll-padding: 14px; gap: 12px; scrollbar-width: none; }
    .hm-card { flex: 0 0 68%; scroll-snap-align: start; } .hm-cover { height: 100px; }
    .hm-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .hm-tile { flex-direction: column; align-items: flex-start; gap: 10px; }
  }

  /* the same subject colours on the other pages */
  .lm-class .lm-cic { width: 38px; height: 38px; border-radius: 10px; background: var(--c, var(--accent)); color: #fff; }
  .lm-class .lm-cic .lm-ic { width: 20px; height: 20px; }
  .lm-ghead .fold { color: var(--c, var(--accent)) !important; }
  .lm-ccards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); gap: 12px; }
  .lm-ccards > .lm-blank { grid-column: 1 / -1; }
  .lm-ccard { margin: 0; padding: 14px 16px 14px; border-radius: 12px; box-shadow: var(--shadow); font-weight: 500; white-space: normal; }
  .lm-ccard b { display: block; font-size: 1.02rem; font-weight: 750; }
  .lm-ccard small { display: block; margin: 5px 0 8px; font-size: .82rem; }
  .lm-ccard small i { font-style: normal; padding: 2px 8px; border-radius: 6px; background: color-mix(in srgb, var(--c) var(--tint), var(--panel)); color: var(--text); font-weight: 650; }
  .lm-ccard .lm-wmeta { font-size: .9rem; line-height: 1.45; }
  body[data-page=concepts] main { max-width: 1080px; }
  .lm-rcard { border-radius: 12px; }
  #cnGate .authlinks button { width: auto; min-height: 40px; padding: 4px; font-size: .9rem; }

  /* ================= Class notes as a course page, Concepts as a topic library ================= */
  #notesPage { grid-template-columns: 330px minmax(0, 1fr); }
  button.small > .lm-ic { width: 15px; height: 15px; flex: none; }
  .lm-libhead h2 { font-weight: 800; font-size: 1.15rem; }
  .lm-ghead { gap: 10px; padding: 8px 4px 8px 8px; }
  .lm-ghead .lm-gico { flex: none; width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; background: var(--c); color: #fff; }
  .lm-ghead .lm-gico .lm-ic { width: 20px; height: 20px; }
  .lm-gwrap { flex: 1; min-width: 0; }
  .lm-ghead .lm-gname { display: block; font-weight: 700; font-size: .96rem; }
  .lm-ghead .lm-count { display: block; font-size: .8rem; }
  .lm-ghead .lm-ic.chev { order: 3; margin-right: 2px; }
  .lm-kids { margin: 0 0 10px 25px; padding-left: 12px; border-left-color: var(--line); }
  .lm-kids .lm-cic { display: none; }
  .lm-kids .lm-cic.rec { display: grid; }
  .lm-class { padding: 9px 4px 9px 10px; border-radius: 10px; }
  .lm-class[aria-current=true] { background: var(--accent-soft); border-color: transparent; }
  .lm-class[aria-current=true] .lm-ctitle { color: var(--accent); font-weight: 750; }
  .lm-class .lm-cmeta { font-size: .8rem; }
  .lm-class.lm-frow, .lm-class.lm-frow[aria-current=true] { border: 0; margin-top: 2px; padding: 9px 10px; }
  .lm-class.lm-frow .lm-ctitle { font-size: .88rem; }

  /* the coloured top of a class, a subject or a concept */
  .lm-head, .lm-chead { position: relative; background: var(--c, var(--ink)); color: #fff; border-bottom: 0; overflow: hidden; }
  .lm-head { padding: 22px 22px 20px; gap: 14px; flex: none; }
  .lm-rings { position: absolute; inset: 0; pointer-events: none; }
  .lm-rings svg { position: absolute; right: 0; top: 0; width: 340px; max-width: 100%; height: 100%; }
  .lm-head > :not(.lm-rings), .lm-chead > :not(.lm-rings) { position: relative; }
  .lm-head .lm-hic { flex: none; width: 52px; height: 52px; border-radius: 14px; display: grid; place-items: center; background: rgba(255,255,255,.18); }
  .lm-head .lm-hic .lm-ic { width: 28px; height: 28px; }
  .lm-htext h2 { font-size: 1.4rem; font-weight: 800; letter-spacing: -.02em; line-height: 1.2; }
  .lm-htext small { color: #fff; font-size: .88rem; }
  .lm-head .lm-rec { color: #fff; }
  .lm-head .lm-cont { background: var(--sun); color: #14213d; min-height: 44px; }
  .lm-head .lm-morebtn, .lm-head .lm-back { background: rgba(255,255,255,.16); color: #fff; border: 0; min-height: 44px; }
  .lm-tabs { flex: none; display: flex; gap: 4px; padding: 0 16px; border-bottom: 1px solid var(--line); background: var(--panel); }
  .lm-tabs button { min-height: 48px; padding: 0 14px; border-radius: 0; background: transparent; color: var(--muted); font-size: .98rem; border-bottom: 3px solid transparent; margin-bottom: -1px; }
  .lm-tabs button[aria-selected=true] { color: var(--accent); border-bottom-color: var(--accent); }
  .lm-tabs i { font-style: normal; margin-left: 6px; padding: 1px 8px; border-radius: 99px; background: var(--soft); color: var(--muted); font-size: .78rem; }
  .lm-tabs i:empty { display: none; }
  .lm-scroll { padding: 22px; scroll-behavior: auto; }
  .lm-scroll[data-tab=notes] :is(.lm-files, .lm-chips, .lm-msgs), .lm-scroll[data-tab=ask] :is(.lm-files, .lm-summary), .lm-scroll[data-tab=files] :is(.lm-summary, .lm-chips, .lm-msgs) { display: none; }
  .lm-chatcol:has(.lm-scroll[data-tab=files]) .lm-composer { display: none; }

  /* notes read like a page */
  .lm-summary { background: transparent; border: 0; border-radius: 0; overflow: visible; }
  .lm-sumhead { padding: 0 0 6px; }
  .lm-sumhead b, .lm-fhead b { font-size: 1.15rem; font-weight: 800; letter-spacing: 0; text-transform: none; color: var(--text); }
  .lm-sumbody { padding: 0; max-height: none; font-size: 1.04rem; line-height: 1.65; }
  .lm-sumbody :is(h3, h4, h5, h6) { font-size: 1.16rem; font-weight: 800; line-height: 1.3; margin: 24px 0 8px; } .lm-sumbody > :first-child { margin-top: 10px; }
  .lm-sumbody li { margin-bottom: 6px; }
  .lm-files { border: 0; background: transparent; padding: 0; border-radius: 0; }
  .lm-files.drop { outline: 2px dashed var(--accent); outline-offset: 8px; }
  .lm-fhint { font-size: .95rem; line-height: 1.5; }
  .lm-flist { max-height: none; gap: 8px; }
  .lm-file { padding: 10px; border: 1px solid var(--line); }
  .lm-inner > .hm-cards { grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); }

  /* study tools: tiles before the first question, a slim row afterwards */
  .lm-chips { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; }
  .lm-chip { --c: var(--accent); display: grid; grid-template-columns: 40px 1fr; column-gap: 12px; align-items: center; align-content: center; justify-items: start; text-align: left; white-space: normal; min-height: 68px; padding: 12px; border: 0; border-radius: 12px;
    background: color-mix(in srgb, var(--c) var(--tint), var(--panel)); font-weight: 750; font-size: .97rem; line-height: 1.25; }
  .lm-chip .lm-ic { grid-row: 1 / span 2; width: 40px; height: 40px; padding: 9px; border-radius: 10px; background: var(--c); color: #fff; }
  .lm-chip::after { content: attr(data-hint); grid-column: 2; font-weight: 500; font-size: .82rem; color: var(--muted); }
  .lm-chips.compact { display: flex; flex-wrap: wrap; gap: 8px; }
  .lm-chips.compact .lm-chip { display: inline-flex; gap: 8px; min-height: 38px; padding: 6px 12px 6px 8px; font-size: .88rem; }
  .lm-chips.compact .lm-chip .lm-ic { width: 24px; height: 24px; padding: 5px; border-radius: 7px; }
  .lm-chips.compact .lm-chip::after { content: none; }
  .lm-cbox { border-radius: 16px; background: var(--panel); border: 1.5px solid var(--line); }
  .lm-crow select { background-color: var(--soft); }
  .lm-u { background: var(--accent); color: var(--accent-text); border-radius: 16px 16px 4px 16px; }
  .lm-a .lm-av { background: var(--sun); color: #14213d; border-radius: 10px; }

  @media (max-width: 899px) {
    #notesPage { grid-template-columns: minmax(0, 1fr); }
    .lm-head { padding: 14px; gap: 10px; } .lm-head .lm-hic { display: none; }
    .lm-htext h2 { font-size: 1.15rem; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .lm-htext small { font-size: .82rem; }
    .lm-tabs { padding: 0 4px; } .lm-tabs button { flex: 1; padding: 0 6px; }
    .lm-scroll { padding: 16px 14px; }
    .lm-chips { margin: 0; padding: 0; overflow: visible; grid-template-columns: 1fr 1fr; }
    .lm-chip { grid-template-columns: 1fr; row-gap: 3px; align-content: start; } .lm-chip .lm-ic { grid-row: auto; margin-bottom: 6px; } .lm-chip::after { grid-column: 1; }
    .lm-chips.compact { flex-wrap: nowrap; overflow-x: auto; margin: 0 -14px; padding: 0 14px 2px; scrollbar-width: none; } .lm-chips.compact .lm-chip .lm-ic { margin: 0; }
    .lm-cbox { padding-left: 10px; } .lm-crow { gap: 5px; } .lm-crow select { flex: 1 1 0; min-width: 0; max-width: none; padding-left: 9px; padding-right: 21px; font-size: .82rem; background-position: right 5px center; } #lmScope { flex-grow: 1.25; }
    .lm-crow .lm-sp, .lm-livebtn > span:last-child { display: none; } .lm-livebtn { padding: 0 9px; }
    .lm-inner > .hm-cards { margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; overflow: visible; } .lm-inner .hm-cover { height: 72px; }
  }

  /* small laptops and tablets held sideways */
  @media (min-width: 900px) and (max-width: 1180px) {
    #notesPage { grid-template-columns: 270px minmax(0, 1fr); gap: 14px; }
    .lm-libhead { flex-wrap: wrap; } .lm-libhead h2 { flex: 1 1 100%; } .lm-libhead button { flex: 1; }
    .lm-head .lm-hic, .lm-head .lm-cont-txt, .lm-livebtn > span:last-child { display: none; } .lm-livebtn { padding: 0 9px; }
    .lm-crow { gap: 5px; } .lm-crow .lm-sp { display: none; } .lm-crow select { flex: 1 1 0; min-width: 0; max-width: none; padding-left: 10px; padding-right: 24px; }
  }
  /* Concepts */
  .lm-whero { position: relative; overflow: hidden; display: grid; grid-template-columns: minmax(0, 1fr) 210px; gap: 24px; align-items: center; margin: 0 0 24px; padding: 30px 34px; border-radius: 20px; background: var(--ink); color: #fff; }
  .lm-whero > svg { width: 100%; }
  .lm-whero h2 { font-size: clamp(1.4rem, 3vw, 1.9rem); font-weight: 800; letter-spacing: -.02em; }
  .lm-whero p { color: #c6d2ee; font-size: 1rem; margin: 4px 0 16px; }
  .lm-whero .lm-askrow input { background: #fff !important; color: #14213d !important; border-color: #fff !important; min-height: 48px; } .lm-whero input::placeholder { color: #5b667d; }
  .lm-whero .lm-askrow button { min-height: 48px; padding: 0 22px; background: var(--sun); color: #14213d; }
  .lm-whero .lm-qchip { background: rgba(255,255,255,.12); color: #fff; }
  .lm-wbar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 14px; }
  .lm-wbar h2 { margin: 0; font-size: 1.3rem; font-weight: 800; flex: 1 1 auto; }
  .lm-wbar input { flex: 0 1 280px; width: auto !important; background: var(--panel) !important; }
  .lm-subj { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0 4px; }
  .lm-subj button { min-height: 40px; padding: 6px 14px 6px 10px; gap: 8px; border-radius: 10px; font-size: .92rem; background: color-mix(in srgb, var(--c) var(--tint), var(--panel)); color: var(--text); }
  .lm-subj button .lm-ic { width: 18px; height: 18px; } .lm-subj button small { font-weight: 600; opacity: .75; }
  .lm-subj button[aria-pressed=true] { background: var(--c); color: #fff; }
  .lm-ccard { display: grid; grid-template-columns: 40px minmax(0, 1fr); column-gap: 12px; align-items: start; align-content: start; justify-items: start; text-align: left; }
  .lm-ccard > .lm-ic { width: 40px; height: 40px; padding: 9px; border-radius: 10px; background: var(--c); color: #fff; }
  .lm-ccard small { margin: 2px 0 0; color: var(--muted); }
  .lm-ccard .lm-wmeta { grid-column: 1 / -1; margin: 10px 0 0; }
  @media (hover: hover) { .lm-ccard:hover:not(:disabled) { filter: none; box-shadow: 0 8px 22px rgba(20,33,61,.13); } }
  .lm-morecards { grid-column: 1 / -1; justify-self: center; }
  .lm-wfold > summary { min-height: 48px; display: flex; align-items: center; justify-content: space-between; list-style: none; font-size: 1rem; }
  .lm-wfold > summary::-webkit-details-marker { display: none; }
  .lm-wfold > summary::after { content: "+"; font-size: 1.4rem; font-weight: 500; color: var(--accent); } .lm-wfold[open] > summary::after { content: "−"; }
  .lm-wfold details > summary { cursor: pointer; padding: 8px 0; }
  .lm-pair + .lm-wmeta { margin: 8px 0; }
  .lm-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .lm-pair > div { padding: 12px; border-radius: 10px; background: var(--panel); border: 1px solid var(--line); }
  .lm-cpage { padding: 0 0 12px; overflow: hidden; } .lm-cpage > :not(.lm-chead) { margin-left: 24px; margin-right: 24px; }
  .lm-chead { display: block; padding: 26px 24px; } .lm-chead h2 { color: #fff; font-size: clamp(1.45rem, 4vw, 2rem); font-weight: 800; letter-spacing: -.02em; margin: 0 0 8px; } .lm-chead .lm-pill { background: rgba(255,255,255,.2); color: #fff; }
  .lm-cpage h3 { font-size: 1.1rem; font-weight: 800; letter-spacing: 0; text-transform: none; color: var(--text); margin-top: 24px; }
  .lm-cdef { font-size: 1.12rem; margin-top: 20px; }
  @media (max-width: 720px) {
    .lm-whero { grid-template-columns: minmax(0, 1fr); padding: 22px 18px; border-radius: 16px; } .lm-whero > svg { display: none; }
    .lm-wbar input { flex: 1 1 100%; } .lm-wbar h2 { flex: 1; }
    .lm-subj { flex-wrap: nowrap; overflow-x: auto; margin-left: -14px; margin-right: -14px; padding: 0 14px 2px; scrollbar-width: none; } .lm-subj button { flex: none; }
    .lm-pair { grid-template-columns: 1fr; } .lm-cpage > :not(.lm-chead) { margin-left: 16px; margin-right: 16px; } .lm-chead { padding: 22px 16px; }
  }
`;
document.head.append(css);

// ---------- toast / menu / dialogs ----------
const toastEl = h("div", { id: "lmToast", role: "status", "aria-live": "polite" });
document.body.append(toastEl);
let toastTimer;
function toast(text, ms = 4200) {
  toastEl.textContent = text;
  toastEl.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("on"), ms);
}
const fail = (err) => toast(A()?.friendly ? A().friendly(err) : String(err?.message ?? err), 6000);

let openMenuEl = null;
function closeMenu() { openMenuEl?.remove(); openMenuEl = null; }
document.addEventListener("click", (e) => { if (openMenuEl && !openMenuEl.contains(e.target)) closeMenu(); }, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
window.addEventListener("resize", closeMenu);
function openMenu(anchor, items) {
  closeMenu();
  const menu = h("div", { class: "lm-menu", role: "menu" }, items.map((it) =>
    h("button", { type: "button", role: "menuitem", class: it.danger ? "danger" : "", onclick: () => { closeMenu(); it.run(); } }, it.label)));
  document.body.append(menu);
  const r = anchor.getBoundingClientRect(), mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = `${Math.max(8, Math.min(r.right - mw, innerWidth - mw - 8))}px`;
  menu.style.top = `${r.bottom + 6 + mh > innerHeight ? Math.max(8, r.top - mh - 6) : r.bottom + 6}px`;
  openMenuEl = menu;
  menu.querySelector("button")?.focus();
}

// One generic modal: build(body) fills it; the promise resolves with whatever finish(value) is given (null = cancelled).
function dialog(build) {
  return new Promise((resolve) => {
    const dlg = h("dialog", { class: "lm-dlg" });
    let result = null;
    const finish = (v) => { result = v; dlg.close(); };
    build(dlg, finish);
    dlg.addEventListener("close", () => { dlg.remove(); resolve(result); });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); // click on the dimmed backdrop = cancel
    document.body.append(dlg);
    dlg.showModal();
  });
}
const askText = ({ title, text = "", value = "", ok = "Save", placeholder = "" }) => dialog((dlg, finish) => {
  const input = h("input", { type: "text", value, placeholder, maxlength: "120", "aria-label": title });
  dlg.append(h("h3", {}, title), text && h("p", {}, text),
    h("form", { onsubmit: (e) => { e.preventDefault(); finish(input.value.trim() || null); } }, input,
      h("div", { class: "lm-acts" },
        h("button", { type: "button", class: "secondary", onclick: () => finish(null) }, "Cancel"),
        h("button", { type: "submit" }, ok))));
  setTimeout(() => { input.focus(); input.select(); }, 30);
});
const askConfirm = ({ title, text, ok = "Delete", cancel = "Cancel", danger = true }) => dialog((dlg, finish) => {
  dlg.append(h("h3", {}, title), h("p", {}, text),
    h("div", { class: "lm-acts" },
      h("button", { type: "button", class: "secondary", onclick: () => finish(null) }, cancel),
      h("button", { type: "button", class: danger ? "danger" : "", onclick: () => finish(true) }, ok)));
});

// A class you did not record: name it, pick a folder (this becomes the wiki's subject), paste the text.
const askTranscript = (folders) => dialog((dlg, finish) => {
  const title = h("input", { type: "text", placeholder: "Class name, e.g. Strategy: Resources and capabilities", maxlength: "120", "aria-label": "Class name" });
  const folder = h("select", { "aria-label": "Folder (becomes the subject)" }, h("option", { value: "" }, "No folder (subject: General)"), ...folders.map((f) => h("option", { value: String(f.id) }, f.name)));
  const text = h("textarea", { rows: "10", placeholder: "Paste the transcript here, one line per sentence or point…", "aria-label": "Transcript text", style: "width:100%;min-height:180px" });
  const note = h("p", { class: "lm-wmeta" }, "Pasted text has no clock, so each line is labelled by its position (line 1 = 00:01, line 60 = 01:00).");
  dlg.append(h("h3", {}, "Paste a transcript"), h("p", {}, "It is saved as a normal class, then its concepts are added to the wiki."), title, folder, text, note,
    h("div", { class: "lm-acts" },
      h("button", { type: "button", class: "secondary", onclick: () => finish(null) }, "Cancel"),
      h("button", { type: "button", onclick: () => {
        if (!title.value.trim() || !text.value.trim()) { note.textContent = "Please fill in the class name and the transcript."; return; }
        finish({ title: title.value.trim(), text: text.value, folderId: folder.value ? Number(folder.value) : null });
      } }, "Save and build")));
  setTimeout(() => title.focus(), 30);
});
// Choose a folder for a class (or "no folder"), or make a new one right there.
const askFolder = (session) => dialog((dlg, finish) => {
  const folders = A().folders;
  const name = "folderChoice";
  const radio = (value, label, checked) => h("label", {}, h("input", { type: "radio", name, value, checked }), label);
  const fresh = h("input", { type: "text", placeholder: "Or make a new folder…", maxlength: "80", "aria-label": "New folder name" });
  fresh.addEventListener("input", () => { if (fresh.value) dlg.querySelectorAll("input[type=radio]").forEach((r) => { r.checked = false; }); });
  dlg.append(h("h3", {}, "Move to folder"), h("p", {}, `Where should "${session.title}" go?`),
    h("div", { class: "lm-radios" },
      radio("", "No folder", session.folderId == null),
      folders.map((f) => radio(String(f.id), f.name, session.folderId === f.id))),
    fresh,
    h("div", { class: "lm-acts" },
      h("button", { type: "button", class: "secondary", onclick: () => finish(null) }, "Cancel"),
      h("button", { type: "button", onclick: () => {
        const newName = fresh.value.trim();
        if (newName) return finish({ newName });
        const picked = dlg.querySelector("input[type=radio]:checked");
        finish({ folderId: picked && picked.value ? Number(picked.value) : null });
      } }, "Move")));
});

// ---------- state ----------
const S = {
  recent: {}, page: "live", sel: null, selFolder: null, q: "", view: "list", scope: "class", expanded: false, busy: new Set(),
  open: new Set(store.get("lm_open_folders", [])),
};
const chatKey = (id) => `cn_chat_${A().userKey}_${id}`;
const loadChat = (id) => store.get(chatKey(id), []);
const saveChat = (id, msgs) => store.set(chatKey(id), msgs.slice(-60));
const byNewest = (a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0);
const sessionById = (id) => A().sessions.find((s) => s.id === id);

// ---------- navigation ----------
const PAGES = {
  home: { label: "Home", short: "Home", sub: "", title: "Home" },
  live: { label: "Live translation", short: "Live", sub: "with class", title: "Live translation", subtitle: "Real-time translation for any class or meeting" },
  notes: { label: "Class notes", short: "Notes", sub: "Your classes, folders and questions", title: "Class notes" },
  concepts: { label: "Concepts", short: "Concepts", sub: "Your wiki across all classes", title: "Concepts" },
  reminders: { label: "Reminders", short: "To do", sub: "Homework and things to revisit", title: "Reminders" },
};
const nav = h("nav", { id: "lmNav", "aria-label": "Main" },
  h("div", { class: "lm-logo" }, h("img", { src: "icons/icon-192.png", alt: "" }), h("b", {}, "ClassEcho"), h("button", { type: "button", class: "lm-navtoggle", id: "lmNavToggle", "aria-label": "Collapse sidebar", "aria-expanded": "true", title: "Collapse sidebar" }, icon("chev"))),
  ...Object.entries(PAGES).map(([key, p]) => h("button", { type: "button", class: "lm-item", "data-page": key, title: p.label, onclick: () => setPage(key) },
    icon(key), h("span", { class: "lm-lbl" }, h("span", { class: "lm-long" }, p.label), h("span", { class: "lm-short", "aria-hidden": "true" }, p.short), h("small", {}, p.sub)), key === "reminders" ? h("span", { class: "lm-badge", id: "lmRemBadge", hidden: true }) : null)),
  h("div", { class: "lm-foot", id: "lmFoot" }, h("span", {}, "Notes follow your account on every device."), h("div", { class: "lm-meter", id: "lmMeter", hidden: true })));
document.body.prepend(nav);

// Collapse / expand the sidebar (computers only). Collapsed = just the icons; the choice is remembered.
function setNavCollapsed(on, { remember = true } = {}) {
  document.body.classList.toggle("nav-collapsed", on);
  const t = $("#lmNavToggle");
  t.setAttribute("aria-expanded", String(!on));
  t.setAttribute("aria-label", on ? "Expand sidebar" : "Collapse sidebar");
  t.title = on ? "Expand sidebar" : "Collapse sidebar";
  if (remember) store.set("lm_nav_collapsed", on);
}
$("#lmNavToggle").addEventListener("click", () => setNavCollapsed(!document.body.classList.contains("nav-collapsed")));
setNavCollapsed(store.get("lm_nav_collapsed", false) === true, { remember: false });

function setPage(page, { remember = true } = {}) {
  closeMenu();
  S.page = page;
  document.body.dataset.page = page;
  if (remember) store.set("lt_page", page);
  for (const b of nav.querySelectorAll(".lm-item")) {
    if (b.dataset.page === page) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  }
  const head = $("header h1"), sub = $("header .brand small");
  if (head) head.textContent = page === "notes" ? "Class notes" : page === "reminders" ? "Reminders" : page === "concepts" ? "Concepts" : page === "live" ? "Live class" : "Home";
  if (sub) sub.textContent = page === "notes" ? "Your classes, folders and questions" : page === "reminders" ? "Homework and things to revisit, picked up from your classes" : page === "concepts" ? "Concepts and how they connect, with the lecture quote behind each" : PAGES.live.subtitle;
  document.title = page === "notes" ? "Class notes · ClassEcho" : page === "reminders" ? "Reminders · ClassEcho" : page === "concepts" ? "Concepts · ClassEcho" : "ClassEcho";
  if (page === "home") renderHome();
  if (page === "notes") renderAll();
  if (page === "reminders") renderReminders();
  if (page === "concepts") renderWiki();
  scrollTo({ top: 0 });
}
$("#settingsBtn")?.addEventListener("click", () => setPage("live", { remember: false })); // the key screen lives on the Live page

// A red dot on "Live translation" while a session runs, so you can see it from the notes page.
function markRecording() {
  const on = !!A()?.recordingId || $("#sessionBtn")?.classList.contains("live");
  nav.querySelector('[data-page="live"]').classList.toggle("rec", on);
}
const sessionBtn = $("#sessionBtn");
if (sessionBtn) new MutationObserver(markRecording).observe(sessionBtn, { attributes: true, attributeFilter: ["class"] });

// ---------- the page skeleton ----------
const page = h("section", { id: "notesPage", "data-view": "list", hidden: false },
  h("div", { class: "lm-col lm-libcol", id: "lmLib" }),
  h("div", { class: "lm-col lm-chatcol", id: "lmChat" }));
$("main").append(page);
const homePage = h("section", { id: "homePage", "aria-label": "Home" });
$("main").append(homePage);
const remPage = h("section", { id: "remindersPage", "aria-label": "Reminders" });
$("main").append(remPage);
const wikiPage = h("section", { id: "conceptsPage", "aria-label": "Concepts", class: "lm-wpage" });
$("main").append(wikiPage);

// ---------- left: library ----------
function renderList() {
  const lib = $("#lmLib");
  const imp = document.getElementById("cnImport");
  if (imp) document.body.append(imp); // park it so replaceChildren below does not destroy the element
  lib.replaceChildren();
  const newFolder = h("button", { type: "button", class: "secondary small", onclick: () => makeFolder() }, icon("plus", "") , "Folder");
  newFolder.querySelector(".lm-ic").style.cssText = "width:14px;height:14px";
  const newClass = h("button", { type: "button", class: "small", title: "Start recording a new class", onclick: () => startClassIn(null) }, icon("live"), "New class");
  newClass.querySelector(".lm-ic").style.cssText = "width:14px;height:14px";
  lib.append(h("div", { class: "lm-libhead" }, h("h2", {}, "Classes"), newFolder, newClass));
  if (imp) lib.append(imp); // "Found N old classes on this device" lives from notes.js; show it here
  const search = h("input", { type: "text", placeholder: "Search classes", value: S.q, "aria-label": "Search classes",
    oninput: (e) => { S.q = e.target.value; renderListBody(); } });
  lib.append(h("div", { class: "lm-search" }, search), h("div", { class: "lm-list", id: "lmListBody" }));
  renderListBody();
}

function renderListBody() {
  const body = $("#lmListBody");
  if (!body) return;
  const api = A();
  const q = S.q.trim().toLowerCase();
  const matches = (s) => !q || s.title.toLowerCase().includes(q);
  const sessions = [...api.sessions].sort(byNewest);
  body.replaceChildren();
  const general = () => { if (!q) body.append(filesRow("General files", S.selFolder === "general", () => openFolderFiles("general"), false)); };
  if (!sessions.length) {
    general();
    body.append(h("div", { class: "lm-empty" }, "No classes yet. Open ", h("b", {}, "Live translation"), " and press Start class session. Your class will show up here."));
    return;
  }
  const folderIds = new Set(api.folders.map((f) => f.id));
  let shown = 0;
  for (const f of api.folders) {
    const inside = sessions.filter((s) => s.folderId === f.id);
    const hits = inside.filter(matches);
    if (q && !hits.length && !f.name.toLowerCase().includes(q)) continue;
    const list = q && !hits.length ? inside : hits;
    const open = q ? true : S.open.has(f.id);
    const more = h("button", { type: "button", class: "lm-more", "aria-label": `Options for folder ${f.name}`,
      onclick: (e) => { e.stopPropagation(); openMenu(more, [
        { label: "Start class in this folder", run: () => startClassIn(f.id) },
        { label: "Add files to folder…", run: () => { openFolderFiles(f.id); pickFor = { folderId: f.id }; picker.click(); } },
        { label: "Rename folder", run: () => renameFolder(f) },
        { label: "Delete folder", danger: true, run: () => removeFolder(f) },
      ]); } }, icon("more"));
    const head = h("div", { class: "lm-ghead", role: "button", tabindex: "0", "aria-expanded": String(open),
      onclick: () => toggleFolder(f.id), onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleFolder(f.id); } } },
      h("span", { class: "lm-gico", "aria-hidden": "true", style: `--c:${subjectLook(f.name).color}` }, icon(subjectLook(f.name).icon)),
      h("span", { class: "lm-gwrap" }, h("span", { class: "lm-gname" }, f.name), h("span", { class: "lm-count" }, `${inside.length} class${inside.length === 1 ? "" : "es"}`)),
      icon("chev", "chev"), more);
    const group = h("div", { class: `lm-group${open ? " open" : ""}`, "data-folder": String(f.id) }, head,
      open && h("div", { class: "lm-kids" },
        list.length ? list.map(classRow) : h("div", { class: "lm-none" }, "No classes in this folder yet. Use its ⋯ menu to start one, or drag a class here."),
        !q && filesRow("Folder files", S.selFolder === f.id && S.sel == null, () => openFolderFiles(f.id), true)));
    wireDrop(group, f.id);
    body.append(group);
    shown++;
  }
  const loose = sessions.filter((s) => s.folderId == null || !folderIds.has(s.folderId)).filter(matches);
  if (loose.length || (!q && api.folders.length)) {
    const wrap = h("div", { class: "lm-group open", "data-folder": "none" },
      api.folders.length ? h("div", { class: "lm-label" }, "Unfiled", h("span", { class: "lm-lcount" }, String(loose.length))) : null, loose.map(classRow));
    wireDrop(wrap, null);
    body.append(wrap);
    shown += loose.length;
  }
  general();
  if (q && !shown) body.append(h("div", { class: "lm-empty" }, `Nothing matches "${S.q}".`));
}

// A small row that opens the files page of a folder (or of "General files").
function filesRow(label, selected, onclick, inFolder) {
  const ic = icon("clip");
  ic.style.cssText = "width:16px;height:16px;color:var(--accent);flex:none;margin-right:4px";
  const row = h("div", { class: `lm-class lm-frow${inFolder ? " in" : ""}`, role: "button", tabindex: "0", "aria-current": String(selected), onclick,
    onkeydown: (e) => { if (e.key === "Enter") onclick(); } },
    ic, h("div", { class: "lm-ctext" }, h("div", { class: "lm-ctitle" }, label)));
  if (!inFolder) row.style.marginLeft = "0";
  return row;
}

function classRow(s) {
  const api = A();
  const rec = api.recordingId === s.id;
  const d = new Date(s.startedAt);
  const meta = `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${s.kind === "meeting" ? " · Meeting" : ""}`;
  const more = h("button", { type: "button", class: "lm-more", "aria-label": `Options for ${s.title}`,
    onclick: (e) => { e.stopPropagation(); openMenu(more, classMenu(s)); } }, icon("more"));
  const row = h("div", { class: "lm-class", role: "button", tabindex: "0", draggable: "true", "aria-current": String(S.sel === s.id),
    onclick: () => openClass(s.id), onkeydown: (e) => { if (e.key === "Enter") openClass(s.id); },
    ondragstart: (e) => { e.dataTransfer.setData("text/plain", String(s.id)); e.dataTransfer.effectAllowed = "move"; row.classList.add("dragging"); },
    ondragend: () => row.classList.remove("dragging") },
    h("span", { class: `lm-cic${rec ? " rec" : ""}`, "aria-hidden": "true", style: `--c:${lookOf(s).color}` }, icon(lookOf(s).icon)),
    h("div", { class: "lm-ctext" },
      h("div", { class: "lm-ctitle" }, s.title),
      h("div", { class: "lm-cmeta" }, rec ? h("span", { class: "lm-rec" }, "Recording ") : null, meta)),
    more);
  return row;
}

function wireDrop(el, folderId) {
  el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("drop"); });
  el.addEventListener("dragleave", (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove("drop"); });
  el.addEventListener("drop", async (e) => {
    e.preventDefault(); el.classList.remove("drop");
    const id = Number(e.dataTransfer.getData("text/plain"));
    const s = sessionById(id);
    if (!s || (s.folderId ?? null) === folderId) return;
    try { await A().moveClass(id, folderId); toast(folderId == null ? `Moved "${s.title}" out of its folder.` : `Moved "${s.title}" to ${A().folders.find((f) => f.id === folderId)?.name}.`); }
    catch (err) { fail(err); }
  });
}

function toggleFolder(id) {
  if (S.open.has(id)) S.open.delete(id); else S.open.add(id);
  store.set("lm_open_folders", [...S.open]);
  renderListBody();
}

const classMenu = (s) => [
  { label: "Continue recording", run: () => continueRecording(s.id) },
  { label: "Move to folder…", run: () => moveClass(s) },
  { label: "Rename", run: () => renameClass(s) },
  { label: "Download notes (.md)", run: () => A().exportMarkdown(s.id).catch(fail) },
  { label: "Clear chat", run: () => { saveChat(s.id, []); if (S.sel === s.id) renderChat(); toast("Chat cleared."); } },
  { label: "Delete class", danger: true, run: () => removeClass(s) },
];

// ---------- actions ----------
async function makeFolder() {
  const name = await askText({ title: "New folder", text: "For example a teacher, a subject or a course.", ok: "Create", placeholder: "Folder name" });
  if (!name) return;
  try { const id = await A().createFolder(name); if (id != null) { S.open.add(id); store.set("lm_open_folders", [...S.open]); renderListBody(); } }
  catch (err) { fail(err); }
}
async function renameFolder(f) {
  const name = await askText({ title: "Rename folder", value: f.name });
  if (name && name !== f.name) A().renameFolder(f.id, name).catch(fail);
}
async function removeFolder(f) {
  const n = A().sessions.filter((s) => s.folderId === f.id).length;
  const yes = await askConfirm({ title: `Delete folder "${f.name}"?`, ok: "Delete folder",
    text: (n ? `The ${n} class${n === 1 ? "" : "es"} inside will NOT be deleted. They just move out of the folder.` : "The folder has no classes.") + " Files attached to the folder itself will be deleted." });
  if (yes) A().deleteFolder(f.id).catch(fail);
}
async function moveClass(s) {
  const res = await askFolder(s);
  if (!res) return;
  try {
    const folderId = res.newName ? await A().createFolder(res.newName) : res.folderId;
    if (res.newName) { S.open.add(folderId); store.set("lm_open_folders", [...S.open]); }
    await A().moveClass(s.id, folderId);
    if (folderId != null) { S.open.add(folderId); store.set("lm_open_folders", [...S.open]); }
    toast(folderId == null ? "Moved out of its folder." : `Moved to ${A().folders.find((f) => f.id === folderId)?.name ?? "folder"}.`);
    renderListBody();
  } catch (err) { fail(err); }
}
async function renameClass(s) {
  const title = await askText({ title: "Rename class", value: s.title });
  if (title && title !== s.title) A().rename(s.id, title).catch(fail);
}
async function removeClass(s) {
  const live = A().recordingId === s.id;
  const yes = await askConfirm({ title: `Delete "${s.title}"?`, ok: "Delete class",
    text: `${live ? "It is still recording, so recording will stop. " : ""}Its notes and saved transcript will be removed. This cannot be undone.` });
  if (!yes) return;
  try {
    await A().remove(s.id);
    localStorage.removeItem(chatKey(s.id));
    if (S.sel === s.id) { S.sel = null; S.view = "list"; }
    renderAll();
  } catch (err) { fail(err); }
}

// Start a NEW class that is saved in a folder: go to the Live page with the folder remembered. Press Start
// class session there and the class is created inside that folder.
// Starting a class always asks for its NAME first, because the name is how you tell classes apart and how you
// decide between a new class and adding to an existing one. The dialog also lists recent classes to add to instead.
const askClassName = (folder) => dialog((dlg, finish) => {
  const api = A();
  const input = h("input", { type: "text", maxlength: "120", placeholder: "Class name, e.g. EDA – Outliers", "aria-label": "Class name", "aria-required": "true" });
  const err = h("p", { class: "lm-err", role: "alert", hidden: true }, "Please type a name for the class.");
  const recent = [...api.sessions].filter((x) => folder ? x.folderId === folder.id : true).sort(byNewest).slice(0, 5);
  dlg.append(h("h3", {}, "Name this class"),
    h("p", {}, folder ? `It will be saved in the folder "${folder.name}".` : "Give it a name so you can find it later."),
    h("form", { onsubmit: (e) => { e.preventDefault(); const v = input.value.trim(); if (!v) { err.hidden = false; input.focus(); return; } finish({ name: v }); } },
      input, err,
      h("div", { class: "lm-acts" },
        h("button", { type: "button", class: "secondary", onclick: () => finish(null) }, "Cancel"),
        h("button", { type: "submit" }, "Start new class"))),
    recent.length ? h("div", { class: "lm-radios" },
      h("p", { class: "lm-sub" }, "Or add to a class you already have:"),
      recent.map((x) => h("button", { type: "button", class: "secondary small lm-addto", onclick: () => finish({ id: x.id }) },
        `Add to “${x.title}”`, h("small", {}, ` ${new Date(x.startedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`)))) : null);
  setTimeout(() => input.focus(), 30);
});
// The same name as an existing class: new class, or add to the old one? (Never silently make a duplicate.)
const askSameName = (hit) => dialog((dlg, finish) => {
  dlg.append(h("h3", {}, "You already have this class"),
    h("p", {}, `“${hit.title}” (${new Date(hit.startedAt).toLocaleDateString()}) already exists. Do you want to add to it, or start a separate class with the same name?`),
    h("div", { class: "lm-acts" },
      h("button", { type: "button", class: "secondary", onclick: () => finish("new") }, "Start separate class"),
      h("button", { type: "button", onclick: () => finish("add") }, "Add to existing")));
});

async function startClassIn(folderId) {
  const api = A();
  const problem = api.startInFolder(folderId);
  if (problem) { toast(problem, 6000); return; }
  const folder = api.folders.find((f) => f.id === folderId);
  const answer = await askClassName(folder);
  if (!answer) { api.startInFolder(null); return; }
  if (answer.id != null) { continueRecording(answer.id); return; } // add to an existing class
  const same = api.sessions.find((x) => x.title.trim().toLowerCase() === answer.name.toLowerCase());
  if (same) {
    const choice = await askSameName(same);
    if (!choice) { api.startInFolder(null); return; }
    if (choice === "add") { continueRecording(same.id); return; }
  }
  api.startInFolder(folderId); // sets "Start as: new class" and the folder
  const title = $("#cnTitle"); if (title) { title.value = answer.name; title.dispatchEvent(new Event("input", { bubbles: true })); }
  const notesChip = $("#featNotes");
  setPage("live", { remember: false });
  if (!notesChip || notesChip.disabled) {
    toast("Class notes are not available yet. Sign in (or wait a moment) and try again.", 8000);
    return;
  }
  if (notesChip.getAttribute("aria-pressed") !== "true") notesChip.click();
  const go = $("#sessionBtn");
  if (go && !go.disabled && !go.classList.contains("live")) {
    go.click(); // start right away, so one tap = class running inside the folder
    toast(folder ? `Class “${answer.name}” started in "${folder.name}".` : `Class “${answer.name}” started.`, 5000);
  } else {
    toast(`Ready: “${answer.name}”. Press Start class session.`, 7000);
  }
}

// Continue recording = go to the Live page with this class chosen in "Start as". The session button there
// then adds new lines and new notes to the same class (the older notes and transcript stay as they are).
function continueRecording(id) {
  const s = sessionById(id);
  if (!s) return;
  const problem = A().continueClass(id);
  if (problem) { toast(problem, 6000); return; }
  const running = A().recordingId === id;
  const notesChip = $("#featNotes");
  if (!running && notesChip && !$("#sessionBtn").classList.contains("live") && notesChip.getAttribute("aria-pressed") !== "true") notesChip.click();
  setPage("live", { remember: false });
  toast(running
    ? `"${s.title}" is already recording.`
    : `Ready to continue "${s.title}". Press Start class session.`, 7000);
}

// ---------- right: one class ----------
function openClass(id) {
  S.sel = id; S.selFolder = null; S.view = "chat"; S.scope = "class"; S.tab = "notes";
  store.set("lm_last_class", id);
  renderAll();
}

// A class page has three tabs, like a course page: read the notes, ask about them, see the files.
S.tab = "notes";
const TABS = [["notes", "Notes"], ["ask", "Study"], ["files", "Files"]];
function setTab(tab) {
  S.tab = tab;
  const sc = $("#lmScroll"); if (!sc) return;
  sc.dataset.tab = tab;
  document.querySelectorAll("#lmTabs button").forEach((b) => { const on = b.dataset.tab === tab; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
  sc.scrollTop = tab === "ask" && S.sel != null && loadChat(S.sel).length ? sc.scrollHeight : 0;
}
const buildTabs = () => h("div", { class: "lm-tabs", id: "lmTabs", role: "tablist", "aria-label": "Class page",
  onkeydown: (e) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!step) return;
    const at = TABS.findIndex(([k]) => k === S.tab); setTab(TABS[(at + step + TABS.length) % TABS.length][0]);
    $("#lmTabs [aria-selected=true]")?.focus();
  } }, ...TABS.map(([k, label]) => h("button", { type: "button", role: "tab", "data-tab": k, onclick: () => setTab(k) }, label, k === "files" ? h("i", { id: "lmFileCount" }) : null)));
const rings = () => h("span", { class: "lm-rings", "aria-hidden": "true", html: COVER });

function buildHead(s) {
  const api = A();
  const rec = api.recordingId === s.id;
  const folder = api.folders.find((f) => f.id === s.folderId);
  const more = h("button", { type: "button", class: "secondary small lm-morebtn", "aria-label": "More options", onclick: () => openMenu(more, classMenu(s)) }, icon("more"));
  more.querySelector(".lm-ic").style.cssText = "width:18px;height:18px";
  const cont = h("button", { type: "button", class: "small lm-cont", onclick: () => continueRecording(s.id) },
    icon("live"), h("span", { class: "lm-cont-txt" }, rec ? "Open live view" : "Continue recording"));
  cont.querySelector(".lm-ic").style.cssText = "width:16px;height:16px";
  const look = lookOf(s);
  return h("div", { class: "lm-head", id: "lmHead", style: `--c:${look.color}` }, rings(),
    h("button", { type: "button", class: "lm-back", "aria-label": "Back to classes", onclick: () => { S.view = "list"; page.dataset.view = "list"; } }, icon("back")),
    h("span", { class: "lm-hic", "aria-hidden": "true" }, icon(look.icon)),
    h("div", { class: "lm-htext" },
      h("h2", {}, s.title),
      h("small", {}, `${new Date(s.startedAt).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} · ${api.fmtTime(s.startedAt)}`,
        s.kind === "meeting" ? " · Meeting" : "", folder ? ` · ${folder.name}` : "", rec ? " · " : "", rec ? h("span", { class: "lm-rec" }, "Recording") : null)),
    cont, more);
}

function renderChat() {
  if (S.selFolder != null && S.sel == null) { renderFolderPane(); return; }
  const col = $("#lmChat");
  const api = A();
  const s = S.sel != null ? sessionById(S.sel) : null;
  col.replaceChildren();
  page.dataset.view = s ? S.view : "list";
  if (!s) {
    col.append(h("div", { class: "lm-blank" }, h("div", {},
      h("div", { class: "lm-big" }, icon("spark")),
      h("h3", {}, api.sessions.length ? "Pick a class" : "Your notes will appear here"),
      h("p", {}, api.sessions.length
        ? "Open a class on the left to read its notes and ask questions about it."
        : "Record a class on the Live translation page, then come back here to ask questions about it."),
      !api.sessions.length && h("button", { type: "button", onclick: () => setPage("live") }, "Go to Live translation"))));
    return;
  }
  col.append(buildHead(s), buildTabs());

  const summary = h("div", { class: "lm-summary open", id: "lmSummary" });
  const msgs = h("div", { class: "lm-msgs", id: "lmMsgs" });
  const chips = h("div", { class: "lm-chips", id: "lmChips" }, ...QUICK.map((c) =>
    h("button", { type: "button", class: "lm-chip", onclick: () => (c.special === "talk" ? talkItThrough(s) : c.special === "catchup" ? catchupFlow(s, c) : send(c.label, c)), title: c.hint, "data-hint": c.hint, style: `--c:${c.color}` }, icon(c.icon), c.label)));
  const files = h("div", { class: "lm-files", id: "lmFiles" });
  col.append(h("div", { class: "lm-scroll", id: "lmScroll" }, h("div", { class: "lm-inner" }, summary, files, chips, msgs)));

  const ta = h("textarea", { rows: "1", placeholder: "Ask about this class, or anything related…", "aria-label": "Ask a question", id: "lmAsk" });
  const sendBtn = h("button", { type: "submit", class: "lm-send", "aria-label": "Send" }, icon("send"));
  const langSel = h("select", { class: "lm-lang", id: "lmLang", "aria-label": "Reply language", title: "The language Gemini answers in (also used by Explain visually and Talk it through)",
    onchange: (e) => A().setReplyLang(e.target.value) },
    ...A().langs.map((l) => h("option", { value: l.id }, l.label)));
  langSel.value = A().replyLang;
  const liveBtn = h("button", { type: "button", class: "lm-livebtn", "aria-label": "Talk it through (voice conversation)", title: "Talk it through: a spoken Q&A about the classes chosen here",
    onclick: () => talkItThrough(s) }, icon("live"), h("span", {}, "Talk"));
  const scope = h("select", { "aria-label": "What to search", id: "lmScope", onchange: (e) => { S.scope = e.target.value; } });
  fillScope(scope, s);
  const attach = h("button", { type: "button", class: "lm-attach", "aria-label": "Attach files to this class", title: "Attach photos, PDFs, slides or videos",
    onclick: () => { pickFor = { sessionId: s.id }; picker.click(); } }, icon("plus"));
  const form = h("form", { class: "lm-cbox", onsubmit: (e) => { e.preventDefault(); const t = ta.value.trim(); if (t) { ta.value = ""; grow(); send(t); } } },
    h("div", { class: "lm-pending", id: "lmPending" }), ta,
    h("div", { class: "lm-crow" }, attach, scope, langSel, h("span", { class: "lm-sp" }), liveBtn, sendBtn));
  const grow = () => { ta.style.height = "auto"; ta.style.height = `${Math.min(ta.scrollHeight, 144)}px`; };
  ta.addEventListener("input", grow);
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  col.append(h("div", { class: "lm-composer" }, form, h("p", { class: "lm-hint" }, "Answers use your class notes first, then general knowledge. They are labelled so you can tell which is which.")));

  renderSummary(s);
  renderFiles({ sessionId: s.id });
  renderPending();
  renderMsgs();
  setTab(S.tab);
}

function fillScope(select, s) {
  const api = A();
  select.replaceChildren(new Option("This class", "class"));
  const inFolder = s.folderId != null ? api.sessions.filter((x) => x.folderId === s.folderId) : [];
  if (inFolder.length > 1) select.append(new Option(`Folder "${api.folders.find((f) => f.id === s.folderId)?.name}" (${inFolder.length} classes)`, "folder"));
  if (api.sessions.length > 1) select.append(new Option(`All my classes (${api.sessions.length})`, "all"));
  if (![...select.options].some((o) => o.value === S.scope)) S.scope = "class";
  select.value = S.scope;
}

let sumToken = 0;
async function renderSummary(s) {
  const box = $("#lmSummary");
  if (!box) return;
  const token = ++sumToken;
  let notes = [];
  try { notes = await A().notesFor(s.id); } catch (err) { /* shown below */ }
  if (token !== sumToken || S.sel !== s.id) return;
  const md = notes.map((n) => n.markdown).join("\n\n");
  const body = h("div", { class: "lm-sumbody", html: md ? A().renderMarkdown(md) : "" });
  if (!md) body.append(h("p", { class: "lm-none" }, A().recordingId === s.id
    ? "Notes appear here a couple of minutes after the teacher starts talking."
    : "No notes yet for this class. Continue recording, or press Update notes if lines were saved."));
  const upd = h("button", { type: "button", class: "secondary small", onclick: async (e) => {
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = "Updating…";
    const res = await A().updateNotes(s.id).catch((err) => ({ ok: false, message: A().friendly(err) }));
    btn.disabled = false; btn.textContent = "Update notes";
    if (res.message) toast(res.message, 6000);
    renderSummary(s);
  } }, "Update notes");
  box.replaceChildren(h("div", { class: "lm-sumhead" }, h("b", {}, "Class notes"), upd), body);
}

function msgNode(m) {
  if (m.role === "user") return h("div", { class: "lm-u" }, m.text);
  const body = h("div", { class: `lm-abody${m.error ? " err" : ""}`, html: m.error ? "" : A().renderMarkdown(m.text) });
  if (m.error) body.textContent = m.text;
  for (const b of body.querySelectorAll("b")) { // turn the two answer labels into small coloured tags
    const t = b.textContent.trim().toLowerCase();
    if (t === "from class") { b.className = "lm-tag from"; b.textContent = "From class"; }
    else if (t === "beyond the class") { b.className = "lm-tag beyond"; b.textContent = "Beyond the class"; }
  }
  if (m.svg) body.append(visualNode(m.svg, m.mapTitle ? "mind-map.png" : "explanation.png", m.mapTitle ? "Mind map of the class" : undefined));
  if (m.cards) body.append(cardsNode(m.cards));
  if (!m.error && m.role === "assistant") linkTimes(body);
  return h("div", { class: "lm-a" }, h("div", { class: "lm-av" }, icon("spark")), body);
}

// ---------- lecture-time citations ----------
// Notes and answers carry the time something was said, like [10:42]. Here each one becomes a small button;
// pressing it opens the saved transcript around that time so you can check what the teacher really said.
function linkTimes(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentElement.closest("button, svg, .lm-cardbox") ? NodeFilter.FILTER_REJECT : /[\[(]\d{1,2}:\d{2}[\])]/.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const frag = document.createDocumentFragment();
    let last = 0;
    n.nodeValue.replace(/[\[(](\d{1,2}:\d{2})[\])]/g, (m, t, at) => {
      frag.append(document.createTextNode(n.nodeValue.slice(last, at)));
      frag.append(h("button", { type: "button", class: "lm-cite", title: "Show what was said at this time", onclick: () => showSource(t) }, t));
      last = at + m.length; return m;
    });
    frag.append(document.createTextNode(n.nodeValue.slice(last)));
    n.replaceWith(frag);
  }
}
async function showSource(time) {
  const api = A(), s = S.sel != null ? sessionById(S.sel) : null;
  if (!s) return;
  const [hh, mm] = time.split(":").map(Number), target = hh * 60 + mm;
  const ids = scopeIds(s);
  const groups = [];
  for (const id of ids) {
    const chunks = (await api.chunksFor(id)).filter((c) => { const d = new Date(c.ts); return Math.abs(d.getHours() * 60 + d.getMinutes() - target) <= 2; });
    if (chunks.length) groups.push({ title: sessionById(id)?.title ?? "Class", chunks: chunks.sort((a, b) => a.ts - b.ts) });
  }
  await dialog((dlg, finish) => {
    dlg.append(h("h3", {}, `What was said around ${time}`),
      h("p", { class: "lm-cmeta" }, "Saved transcript lines from 2 minutes before to 2 minutes after. Speech recognition can make small mistakes."),
      ...(groups.length ? groups.flatMap((g) => [
        ids.length > 1 ? h("p", {}, h("b", {}, g.title)) : "",
        h("div", { class: "lm-srclines" }, ...g.chunks.map((c) => h("p", {}, h("span", { class: "lm-cite" }, hhmm(new Date(c.ts))), " ", c.text))),
      ]) : [h("p", {}, "No saved transcript was found near that time. The notes may come from a file you attached, or the line was not saved.")]),
      h("div", { class: "lm-acts" }, h("button", { type: "button", onclick: () => finish(true) }, "Close")));
  });
}

// ---------- flashcards ----------
// One card at a time. Tap to flip between question and answer; Back / Next to move; Shuffle to mix the deck.
function cardsNode(cards) {
  let order = cards.map((_, i) => i), at = 0, flipped = false;
  const front = h("div", { class: "lm-cardface" }), count = h("span", { class: "lm-cmeta" });
  const card = h("button", { type: "button", class: "lm-card", "aria-live": "polite", onclick: () => { flipped = !flipped; draw(); } }, front);
  const draw = () => {
    const c = cards[order[at]];
    card.classList.toggle("flip", flipped);
    front.replaceChildren(h("small", {}, flipped ? "Answer" : "Question"), h("div", {}, flipped ? c.a : c.q), h("small", { class: "lm-cardhint" }, flipped ? "Tap to see the question" : "Tap to see the answer"));
    count.textContent = `${at + 1} / ${order.length}`;
  };
  const go = (d) => { at = (at + d + order.length) % order.length; flipped = false; draw(); };
  const shuffle = () => { order = order.map((i) => [Math.random(), i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); at = 0; flipped = false; draw(); };
  draw();
  return h("div", { class: "lm-cardbox" }, card,
    h("div", { class: "lm-cardbar" },
      h("button", { type: "button", class: "secondary small", onclick: () => go(-1) }, "Back"), count,
      h("button", { type: "button", class: "secondary small", onclick: () => go(1) }, "Next"),
      h("button", { type: "button", class: "secondary small", onclick: shuffle }, "Shuffle")));
}

// A drawn explanation: shown as an image (an <img> never runs scripts), with a button to save it as a PNG.
function visualNode(svg, fileName = "explanation.png", alt = "Diagram explaining the answer") {
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const img = h("img", { class: "lm-visual", src: url, alt, loading: "lazy" });
  const save = h("button", { type: "button", class: "secondary small", onclick: () => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement("canvas"); c.width = 1800; c.height = Math.round(1800 * (im.height || 560) / (im.width || 900));
      const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
      c.toBlob((b) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = fileName; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); });
    };
    im.src = url;
  } }, "Save image");
  return h("div", { class: "lm-vis" }, img, save);
}

function renderMsgs() {
  const box = $("#lmMsgs");
  if (!box || S.sel == null) return;
  const msgs = loadChat(S.sel);
  box.replaceChildren(...msgs.map(msgNode));
  $("#lmChips")?.classList.toggle("compact", msgs.length > 0);
  if (S.busy.has(S.sel)) box.append(h("div", { class: "lm-a" }, h("div", { class: "lm-av" }, icon("spark")), h("div", { class: "lm-think", "aria-label": "Thinking" }, h("i"), h("i"), h("i"))));
  const sc = $("#lmScroll"); if (sc) requestAnimationFrame(() => { if (S.tab === "ask" && msgs.length) sc.scrollTop = sc.scrollHeight; });
}


// ---------- attached files ----------
const fileKind = (f) => /^image\//.test(f.mime) ? "IMG" : /^video\//.test(f.mime) ? "VID" : f.mime === "application/pdf" ? "PDF"
  : /presentation|powerpoint|\.pptx?$/i.test(f.mime + f.name) ? "PPT" : /word|\.docx?$/i.test(f.mime + f.name) ? "DOC"
  : /sheet|excel|\.xlsx?$/i.test(f.mime + f.name) ? "XLS" : (f.name.split(".").pop() || "FILE").slice(0, 4).toUpperCase();
const fmtSize = (n) => n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;
const picker = h("input", { type: "file", multiple: true, hidden: true,
  accept: "image/*,video/*,application/pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.txt,.md,.csv" });
document.body.append(picker);
// A "target" says where files go: {sessionId} a class, {folderId} a folder, {} general files (no class).
let pickFor = null;
picker.addEventListener("change", () => { const list = [...picker.files]; picker.value = ""; if (pickFor) uploadFiles(pickFor, list); });
const targetKey = (t) => t.sessionId != null ? `c${t.sessionId}` : t.folderId != null ? `f${t.folderId}` : "general";
const currentTarget = () => S.sel != null ? { sessionId: S.sel } : S.selFolder === "general" ? {} : S.selFolder != null ? { folderId: S.selFolder } : null;
const loadFiles = (t) => t.sessionId != null ? A().files(t.sessionId) : A().filesIn(t);

async function uploadFiles(target, list) {
  const key = targetKey(target);
  const box = $("#lmFiles");
  const hint = box?.querySelector(".lm-fhint");
  let done = 0, deviceOnly = 0;
  for (const [i, file] of list.entries()) {
    if (hint) hint.textContent = `Uploading ${i + 1} of ${list.length}: ${file.name}…`;
    else toast(`Uploading ${i + 1} of ${list.length}: ${file.name}…`, 20000);
    try { const id = await A().addFile(target, file); (S.recent[key] ??= []).push(id); done++; if (A().lastAddWasDevice) deviceOnly++; } catch (err) { fail(err); }
  }
  if (done) toast(`Added ${done} file${done === 1 ? "" : "s"}.${deviceOnly ? ` ${deviceOnly === 1 ? "One was" : `${deviceOnly} were`} kept on this device only (videos, slides and files over 10 MB do not go online).` : ""}`, deviceOnly ? 8000 : 4200);
  lastMeter = 0; updateMeter();
  if (key === targetKey(currentTarget() ?? { sessionId: -1 })) { renderFiles(target); renderPending(); }
  if (done && target.sessionId != null) offerNotesFromFiles(target.sessionId, S.recent[key] ?? []);
}

// open in a new tab. The tab is opened first (inside the click) and pointed at the link afterwards,
// because browsers block pop-ups that are opened after waiting for a network request.
// After attaching photos or PDFs to a class, offer to read them into the class notes as well.
async function offerNotesFromFiles(sessionId, ids) {
  let list = [];
  try { list = (await A().files(sessionId)).filter((f) => ids.includes(f.id) && A().canReadFile(f)); } catch { return; }
  if (!list.length) return;
  const yes = await askConfirm({ title: "Add these to the class notes too?", ok: "Add to notes", cancel: "Not now", danger: false,
    text: `Gemini will read ${list.length === 1 ? `"${list[0].name}"` : `${list.length} files`} and add the content as notes in this class. You can also do this later from a file's ⋯ menu.` });
  if (yes) for (const f of list) await notesFromFile(sessionId, f);
}
async function notesFromFile(sessionId, f) {
  toast(`Reading "${f.name}" into the notes…`, 60000);
  try { await A().fileToNotes(sessionId, f); toast(`Added notes from "${f.name}".`); }
  catch (err) { fail(err); }
  if (S.sel === sessionId) renderSummary(sessionById(sessionId));
}

async function openFile(f, download = false) {
  const tab = download ? null : window.open("", "_blank");
  try {
    const url = await A().fileUrl(f, { download });
    if (download) { const a = h("a", { href: url, download: f.name }); document.body.append(a); a.click(); a.remove(); }
    else if (tab) tab.location.href = url;
    else location.href = url;
  } catch (err) { tab?.close(); fail(err); }
}

let filesToken = 0;
async function renderFiles(target) {
  const box = $("#lmFiles");
  if (!box || !target) return;
  const key = targetKey(target);
  const token = ++filesToken;
  const add = h("button", { type: "button", class: "secondary small", onclick: () => { pickFor = target; picker.click(); } }, icon("plus"), "Add files");
  add.querySelector(".lm-ic").style.cssText = "width:14px;height:14px";
  box.replaceChildren(h("div", { class: "lm-fhead" }, icon("clip"), h("b", {}, "Files"), add), h("p", { class: "lm-fhint" }, "Loading…"));
  box.querySelector(".lm-fhead .lm-ic").style.cssText = "width:16px;height:16px;color:var(--accent)";
  let list = [];
  try { list = await loadFiles(target); }
  catch { if (token === filesToken) box.querySelector(".lm-fhint").textContent = "Files need a one-time setup in your online database (see the setup SQL)."; return; }
  if (token !== filesToken || key !== targetKey(currentTarget() ?? { sessionId: -1 })) return;
  const hint = box.querySelector(".lm-fhint");
  const count = $("#lmFileCount"); if (count) count.textContent = list.length ? String(list.length) : "";
  if (!list.length) {
    hint.textContent = target.sessionId != null
      ? "Add photos, PDFs, slides or videos for this class. Drop them here or press Add files. PDFs and photos are also read when you ask a question. Videos, slides and files over 10 MB stay on this device only."
      : target.folderId != null
        ? "Files here are shared by every class in this folder, and PDFs and photos are read when you ask about any of those classes."
        : "General files that do not belong to any class or folder. Drop them here or press Add files.";
    return;
  }
  hint.remove();
  box.append(h("div", { class: "lm-flist" }, list.map((f) => {
    const thumb = h("div", { class: "lm-thumb" }, fileKind(f));
    if (/^image\//.test(f.mime)) A().fileUrl(f).then((u) => { if (thumb.isConnected) thumb.replaceChildren(h("img", { src: u, alt: "", loading: "lazy" })); }).catch(() => {});
    const more = h("button", { type: "button", class: "lm-more", "aria-label": `Options for ${f.name}`,
      onclick: (e) => { e.stopPropagation(); openMenu(more, [
        ...(target.sessionId != null && A().canReadFile(f) ? [{ label: "Add to class notes", run: () => notesFromFile(target.sessionId, f) }] : []),
        { label: "Open", run: () => openFile(f) },
        { label: "Download", run: () => openFile(f, true) },
        { label: "Remove", danger: true, run: () => removeFileUi(target, f) },
      ]); } }, icon("more"));
    return h("div", { class: "lm-file", role: "button", tabindex: "0", onclick: () => openFile(f), onkeydown: (e) => { if (e.key === "Enter") openFile(f); } },
      thumb, h("div", { class: "lm-ftext" }, h("div", { class: "lm-fname" }, f.name), h("div", { class: "lm-fmeta" }, fmtSize(f.size), f.local ? h("span", { class: "lm-dev", title: "Kept on this device only, so it does not use your online storage" }, "This device only") : null)), more);
  })));
}

// Files just attached from the message box show as small chips until the next question is sent.
async function renderPending() {
  const row = $("#lmPending");
  if (!row || S.sel == null) return;
  const id = S.sel, ids = S.recent[`c${id}`] ?? [];
  if (!ids.length) { row.replaceChildren(); return; }
  let list = [];
  try { list = (await A().files(id)).filter((f) => ids.includes(f.id)); } catch { return; }
  if (S.sel !== id) return;
  row.replaceChildren(...list.map((f) => h("div", { class: "lm-pchip" }, h("span", {}, f.name),
    h("button", { type: "button", "aria-label": `Remove ${f.name}`, onclick: async () => {
      try { await A().removeFile(f); } catch (err) { fail(err); }
      S.recent[`c${id}`] = (S.recent[`c${id}`] ?? []).filter((x) => x !== f.id); renderPending(); renderFiles({ sessionId: id });
    } }, "×"))));
}

async function removeFileUi(target, f) {
  const yes = await askConfirm({ title: `Remove "${f.name}"?`, ok: "Remove", text: "The file is deleted from this class. This cannot be undone." });
  if (!yes) return;
  try { await A().removeFile(f); } catch (err) { fail(err); }
  renderFiles(target);
}

// Drag files from the desktop onto the Files card.
document.addEventListener("dragover", (e) => { const box = e.target.closest?.("#lmFiles"); if (box && e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); box.classList.add("drop"); } });
document.addEventListener("dragleave", (e) => { e.target.closest?.("#lmFiles")?.classList.remove("drop"); });
document.addEventListener("drop", (e) => {
  const box = e.target.closest?.("#lmFiles");
  if (!box) return;
  e.preventDefault(); box.classList.remove("drop");
  const t = currentTarget(); if (t && e.dataTransfer.files.length) uploadFiles(t, [...e.dataTransfer.files]);
});

// Quick actions. "prompt" is what Gemini is asked; "label" is what shows in the chat.
const QUICK = [
  { label: "Summarize", color: "#1d56db", icon: "notes", hint: "A short summary", prompt: "Summarize this class in a short, clear list of the main ideas. Keep it brief." },
  { label: "Key points", color: "#94620a", icon: "spark", hint: "What to remember", prompt: "List the key points, definitions and any formulas or dates I should remember from this class." },
  { label: "Quiz me", color: "#6b4fc4", icon: "talk", hint: "Practice questions", prompt: "Quiz me on this class. Ask ONE question now and wait for my answer. After I answer, tell me if I was right, explain briefly, then ask the next question. In the 'Beyond the class' part just leave a short hint, not the answer." },
  { label: "What did I miss", color: "#b3303f", icon: "reminders", hint: "The times you were away, or a time you choose", special: "catchup" },
  { label: "Explain visually", color: "#2f7a35", icon: "chart", hint: "A simple explanation with a diagram", special: "visual" },
  { label: "Talk it through", color: "#a62f6d", icon: "live", hint: "A spoken Q&A with a score at the end", special: "talk" },
  { label: "Study guide", color: "#0f766e", icon: "book", hint: "Overview, key terms, practice questions", special: "guide" },
  { label: "Flashcards", color: "#b8451f", icon: "cards", hint: "Flip cards to test yourself", special: "cards" },
  { label: "Mind map", color: "#1d56db", icon: "concepts", hint: "The class as a map of ideas", special: "map" },
];

async function send(text, quick = null) {
  const id = S.sel;
  const s = sessionById(id);
  if (!s || S.busy.has(id)) return;
  const api = A();
  const msgs = loadChat(id);
  const history = msgs.filter((m) => !m.error).slice(-6)
    .map((m) => `${m.role === "user" ? "Student" : "Assistant"}: ${m.text.slice(0, 700)}`).join("\n");
  msgs.push({ role: "user", text });
  saveChat(id, msgs);
  S.recent[`c${id}`] = []; renderPending();
  S.busy.add(id);
  setTab("ask");
  renderMsgs();
  let reply;
  try {
    const wantsVisual = quick?.special === "visual" || (!quick && /^\s*(please\s+)?(explain|visuali[sz]e|draw|illustrate|show me)\b|\bexplain (it|this|that)\b|\bwith (a )?(diagram|picture|image)\b/i.test(text));
    if (wantsVisual) {
      const ids = scopeIds(s);
      const topic = quick?.special === "visual" ? `Explain the most important idea of this class so I can understand it easily.` : (history ? `Earlier in this chat:\n${history}\n\n` : "") + text;
      const res = await api.explain(ids, topic);
      reply = { role: "assistant", text: res.text + (res.note ? `\n\n${res.note}` : ""), svg: res.svg || undefined };
    } else if (["guide", "cards", "map"].includes(quick?.special)) {
      const res = await api.studyAid(scopeIds(s), quick.special);
      reply = { role: "assistant", text: res.text + (res.files.length ? `\n\nUsed attached file${res.files.length === 1 ? "" : "s"}: ${res.files.join(", ")}` : ""), svg: res.svg || undefined, cards: res.cards || undefined, mapTitle: quick.special === "map" ? "Mind map" : undefined };
    } else if (quick?.special === "catchup") {
      if (quick.gaps) reply = { role: "assistant", text: `**The times you were away**\n${await api.catchUpGaps(id)}` };
      else if (quick.from) reply = { role: "assistant", text: `**From class** (${hhmm(new Date(quick.from))}–${hhmm(new Date(quick.to))})\n${await api.catchUpRange(id, quick.from, quick.to)}` };
      else reply = { role: "assistant", text: `**From class** (the last 15 minutes)\n${await api.catchUp(id, 15)}` };
    } else {
      const ids = S.scope === "all" ? api.sessions.map((x) => x.id)
        : S.scope === "folder" && s.folderId != null ? api.sessions.filter((x) => x.folderId === s.folderId).map((x) => x.id) : [id];
      const question = (history ? `Earlier in this chat:\n${history}\n\nNow answer this follow-up. ` : "") + (quick?.prompt ?? text);
      const res = await api.ask(ids, question);
      reply = { role: "assistant", text: res.text + (res.files.length ? `\n\nUsed attached file${res.files.length === 1 ? "" : "s"}: ${res.files.join(", ")}` : "") };
    }
  } catch (err) {
    reply = { role: "assistant", error: true, text: api.friendly(err) };
  }
  const after = loadChat(id);
  after.push(reply);
  saveChat(id, after);
  S.busy.delete(id);
  if (S.sel === id) renderMsgs();
}



// ---------- What did I miss ----------
// The app can't know what you missed, so it asks. While a class is recording and you have not marked any
// away time, the chip keeps the quick "last 15 minutes". Otherwise a small window lets you pick: the times
// you pressed "I'm away", or a from/to time (useful after class has finished).
const hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const dayOf = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
async function catchupFlow(s, chip) {
  setTab("ask");
  const api = A(), id = s.id;
  const live = api.recordingId === id;
  const gaps = api.awayGaps(id);
  if (live && !gaps.length) { send(chip.label, chip); return; }
  const chunks = await api.chunksFor(id);
  if (!chunks.length) { toast("No speech was saved in this class yet."); return; }
  const stamps = chunks.map((c) => c.ts), first = Math.min(...stamps), last = Math.max(...stamps);
  const days = [...new Set(stamps.map(dayOf))].sort();
  const pick = await dialog((dlg, finish) => {
    const from = h("input", { type: "time", value: hhmm(new Date(first)), "aria-label": "From" });
    const to = h("input", { type: "time", value: hhmm(new Date(last)), "aria-label": "To" });
    const day = h("select", { "aria-label": "Day" }, ...days.map((d) => h("option", { value: d }, d)));
    day.value = dayOf(last);
    const err = h("p", { class: "lm-err", role: "alert" });
    const go = (e) => {
      e.preventDefault();
      const f = new Date(`${day.value}T${from.value}:00`).getTime(), t = new Date(`${day.value}T${to.value}:59`).getTime();
      if (!from.value || !to.value || !(f < t)) { err.textContent = "Choose a start time that is before the end time."; return; }
      finish({ from: f, to: t });
    };
    dlg.append(h("h3", {}, "What did you miss?"),
      h("p", {}, "I can't tell when you stopped listening, so tell me. This class was saved from ", h("b", {}, hhmm(new Date(first))), " to ", h("b", {}, hhmm(new Date(last))), "."),
      ...(gaps.length ? [h("button", { type: "button", onclick: () => finish({ gaps: true }) },
        `Summarize the ${gaps.length} time${gaps.length === 1 ? "" : "s"} I marked away`),
        h("p", { class: "lm-cmeta" }, gaps.map((g) => `${hhmm(new Date(g.from))}–${g.to ? hhmm(new Date(g.to)) : "now"}`).join(" · "))] : []),
      h("form", { onsubmit: go },
        h("p", {}, gaps.length ? "Or choose a time yourself:" : "Choose the time you were away:"),
        h("div", { class: "lm-trange" }, ...(days.length > 1 ? [day] : []), from, h("span", {}, "to"), to), err,
        h("div", { class: "lm-acts" },
          h("button", { type: "button", class: "secondary", onclick: () => finish(null) }, "Cancel"),
          h("button", { type: "submit" }, "Summarize that time"))));
  });
  if (!pick) return;
  if (pick.gaps) send("What did I miss (the times I was away)", { ...chip, gaps: true });
  else send(`What did I miss (${hhmm(new Date(pick.from))}–${hhmm(new Date(pick.to))})`, { ...chip, from: pick.from, to: pick.to });
}

// A floating "I'm away / I'm back" button, shown on every page while a class is recording.
const awayBtn = h("button", { type: "button", id: "lmAway", hidden: true });
document.body.append(awayBtn);
awayBtn.addEventListener("click", () => {
  const api = A(), id = api?.recordingId;
  if (id == null) return;
  if (api.awayOpen(id)) {
    const g = api.markBack(id);
    toast(`Saved. You were away ${hhmm(new Date(g.from))}–${hhmm(new Date(g.to))}. Open this class in Class notes and tap "What did I miss".`, 6500);
  } else { api.markAway(id); toast("Marked as away. Press the button again when you are back."); }
  updateAway();
});
function updateAway() {
  const api = A(), id = api?.recordingId;
  awayBtn.hidden = id == null;
  if (id == null) return;
  const open = api.awayOpen(id);
  awayBtn.classList.toggle("away", !!open);
  if (open) {
    const sec = Math.max(0, Math.round((Date.now() - open.from) / 1000));
    awayBtn.textContent = `I'm back · away ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  } else awayBtn.textContent = "I'm away";
}
setInterval(updateAway, 1000);
document.addEventListener("cn-change", updateAway);

// ---------- Talk it through ----------
// A tutor conversation about one class. Gemini asks one question at a time, reacts to the answer, and after
// TALK_TOTAL questions (or when you press "End and score") gives a score and what to revise. The question text
// is read aloud with the browser's speech synthesis, and answers can be spoken (SpeechRecognition) or typed.
// Both are browser features, so no extra server or key is needed; where they are missing the chat still works.
const TALK_TOTAL = 6;
const scopeIds = (s) => {
  const api = A();
  return S.scope === "all" ? api.sessions.map((x) => x.id)
    : S.scope === "folder" && s.folderId != null ? api.sessions.filter((x) => x.folderId === s.folderId).map((x) => x.id) : [s.id];
};
async function talkItThrough(s) {
  setTab("ask");
  const api = A();
  const ids = scopeIds(s); // the search space chosen under the message box
  const spaceName = S.scope === "all" ? `all your classes (${ids.length})` : S.scope === "folder" && s.folderId != null ? `the folder "${api.folders.find((f) => f.id === s.folderId)?.name}"` : s.title;
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  await dialog((dlg, finish) => {
    dlg.classList.add("lm-talk");
    const turns = [];
    let asked = 0, busy = false, over = false, listening = null, speakOn = store.get("lm_talk_speak", true);
    const log = h("div", { class: "lm-tlog", "aria-live": "polite" });
    const status = h("p", { class: "lm-tstat" });
    const input = h("input", { type: "text", placeholder: "Type your answer, or press the mic and speak…", "aria-label": "Your answer" });
    // One language setting for everything: what Gemini writes, what is read aloud, and what the mic listens for.
    const langs = api.langs, speechOf = () => (langs.find((l) => l.id === api.replyLang) ?? langs[0]).speech;
    const lang = h("select", { "aria-label": "Conversation language", onchange: () => {
      api.setReplyLang(lang.value); const main = $("#lmLang"); if (main) main.value = lang.value; checkVoice();
    } }, ...langs.map((l) => h("option", { value: l.id }, l.label)));
    lang.value = api.replyLang;
    const checkVoice = () => { // some computers have no voice for a language: say so instead of staying silent
      const code = speechOf().slice(0, 2);
      const has = !("speechSynthesis" in window) || speechSynthesis.getVoices().length === 0 || speechSynthesis.getVoices().some((v) => v.lang.toLowerCase().startsWith(code));
      voiceNote.hidden = has || !speakOn;
    };
    const voiceNote = h("p", { class: "lm-tnote", hidden: true }, "Your computer has no voice for this language, so questions will only be shown as text. You can still type or speak your answers.");
    const speakBox = h("input", { type: "checkbox", checked: speakOn, onchange: () => { speakOn = speakBox.checked; store.set("lm_talk_speak", speakOn); if (!speakOn) speechSynthesis?.cancel(); } });
    const say = (text) => {
      if (!speakOn || !("speechSynthesis" in window)) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/[*_#`]/g, ""));
      u.lang = speechOf(); speechSynthesis.speak(u);
    };
    const add = (who, text, md) => {
      const b = h("div", { class: `lm-tmsg ${who}` }, md ? h("div", { html: api.renderMarkdown(text) }) : text);
      log.append(b); log.scrollTop = log.scrollHeight;
    };
    const lock = (on) => { busy = on; input.disabled = on || over; mic.disabled = on || over || !Rec; endBtn.disabled = on; sendBtn.disabled = on || over; };
    const stopListening = () => { try { listening?.stop(); } catch { /* already stopped */ } listening = null; mic.classList.remove("on"); };
    async function tutorTurn() {
      lock(true); status.textContent = "Thinking…";
      try {
        const text = await api.coach(ids, turns, { n: asked + 1, total: TALK_TOTAL });
        turns.push({ role: "tutor", text }); asked++;
        add("tutor", text); say(text);
        status.textContent = `Question ${asked} of ${TALK_TOTAL}`;
      } catch (err) { status.textContent = api.friendly(err); if (!turns.length) over = true; }
      lock(false); if (!over) input.focus();
    }
    async function wrapUp() {
      stopListening(); speechSynthesis?.cancel();
      over = true; lock(true); status.textContent = "Marking your answers…";
      try {
        const text = await api.coach(ids, turns, { finish: true });
        add("result", text, true); status.textContent = "Done. This result is also saved in the class chat.";
        const msgs = loadChat(s.id);
        msgs.push({ role: "assistant", text: `**Talk it through result**\n${text}` });
        saveChat(s.id, msgs);
        say(text.split("\n")[0]);
      } catch (err) { status.textContent = api.friendly(err); }
      lock(true); endBtn.textContent = "Close"; endBtn.disabled = false;
    }
    async function answer(text) {
      text = text.trim(); if (!text || busy || over) return;
      stopListening(); input.value = "";
      turns.push({ role: "student", text }); add("student", text);
      if (asked >= TALK_TOTAL) await wrapUp(); else await tutorTurn();
    }
    const sendBtn = h("button", { type: "submit", class: "lm-send", "aria-label": "Send answer" }, icon("send"));
    const mic = h("button", { type: "button", class: "lm-tmic", "aria-label": "Speak your answer", title: Rec ? "Speak your answer" : "Speaking is not supported in this browser",
      onclick: () => {
        if (listening) { stopListening(); return; }
        speechSynthesis?.cancel();
        const r = new Rec(); r.lang = speechOf(); r.interimResults = true; r.continuous = false;
        r.onresult = (e) => { input.value = [...e.results].map((x) => x[0].transcript).join(" "); };
        r.onerror = (e) => { status.textContent = e.error === "not-allowed" ? "Microphone permission is blocked for this site." : "Speaking did not work in this browser. Type your answer instead."; stopListening(); };
        r.onend = () => { const t = input.value; stopListening(); if (t.trim()) answer(t); };
        listening = r; mic.classList.add("on"); status.textContent = "Listening… speak your answer";
        try { r.start(); } catch { stopListening(); }
      } }, icon("live"));
    if (!Rec) mic.disabled = true;
    const endBtn = h("button", { type: "button", class: "secondary", onclick: () => {
      if (over) return finish(null);
      if (!turns.some((t) => t.role === "student")) return finish(null);
      wrapUp();
    } }, "End and score");
    dlg.append(
      h("h3", {}, `Talk it through: ${spaceName}`),
      h("p", { class: "lm-tnote" }, `Gemini asks you ${TALK_TOTAL} questions about ${ids.length > 1 ? "this material" : "this class"} (its notes and attached photos or PDFs), one at a time, and gives you a score at the end. Choose a language below, for example Telugu + English.`),
      voiceNote, log, status,
      h("form", { class: "lm-tform", onsubmit: (e) => { e.preventDefault(); answer(input.value); } }, mic, input, sendBtn),
      h("div", { class: "lm-trow" },
        h("label", {}, speakBox, " Read questions aloud"), h("label", {}, "Language ", lang),
        h("span", { class: "lm-sp" }), endBtn, h("button", { type: "button", class: "secondary", onclick: () => finish(null) }, "Close")));
    dlg.addEventListener("close", () => { stopListening(); speechSynthesis?.cancel(); });
    if ("speechSynthesis" in window) speechSynthesis.onvoiceschanged = checkVoice;
    checkVoice();
    tutorTurn();
  });
  if (S.sel === s.id) renderMsgs(); // show the saved result in the chat
}

// ---------- a folder's (or "General") files page ----------
// A folder's files are shared by all classes in it; "General files" belong to no class at all.
function openFolderFiles(folderId) {
  S.sel = null; S.selFolder = folderId; S.view = "chat";
  renderAll();
}
function renderFolderPane() {
  const col = $("#lmChat");
  const api = A();
  const general = S.selFolder === "general";
  const folder = general ? null : api.folders.find((f) => f.id === S.selFolder);
  if (!general && !folder) { S.selFolder = null; renderAll(); return; }
  col.replaceChildren();
  page.dataset.view = S.view;
  const classes = general ? [] : api.sessions.filter((x) => x.folderId === folder.id).sort(byNewest);
  const target = general ? {} : { folderId: folder.id };
  const look = general ? { color: "#33415f", icon: "clip" } : subjectLook(folder.name);
  col.append(h("div", { class: "lm-head", id: "lmHead", style: `--c:${look.color}` }, rings(),
    h("button", { type: "button", class: "lm-back", "aria-label": "Back to classes", onclick: () => { S.view = "list"; page.dataset.view = "list"; } }, icon("back")),
    h("span", { class: "lm-hic", "aria-hidden": "true" }, icon(look.icon)),
    h("div", { class: "lm-htext" }, h("h2", {}, general ? "General files" : folder.name),
      h("small", {}, general ? "Not tied to any class or folder" : `${classes.length} class${classes.length === 1 ? "" : "es"}`)),
    (() => { const b = h("button", { type: "button", class: "small lm-cont", onclick: () => startClassIn(general ? null : folder.id) },
      icon("live"), h("span", { class: "lm-cont-txt" }, general ? "New class" : "Start class here"));
      b.querySelector(".lm-ic").style.cssText = "width:16px;height:16px"; return b; })()));
  const files = h("div", { class: "lm-files", id: "lmFiles" });
  const inner = h("div", { class: "lm-inner" }, files);
  if (!general) {
    inner.prepend(h("div", { class: "lm-fhead" }, h("b", {}, "Classes")),
      classes.length ? h("div", { class: "hm-cards" }, classes.map(classCard))
        : h("p", { class: "lm-fhint" }, "No classes yet. Move a class here with its ⋯ menu, or drag it onto the folder."));
  }
  col.append(h("div", { class: "lm-scroll", id: "lmScroll" }, inner));
  renderFiles(target);
}

// ---------- put it together ----------
function renderAll() {
  const api = A();
  if (!api) return;
  if (S.sel != null && !sessionById(S.sel)) { S.sel = null; S.view = "list"; }
  if (S.sel == null && S.selFolder == null && api.sessions.length && matchMedia("(min-width: 900px)").matches) {
    const last = store.get("lm_last_class");
    S.sel = api.recordingId ?? (sessionById(last) ? last : [...api.sessions].sort(byNewest)[0].id);
  }
  renderList();
  renderChat();
  markRecording();
}

// notes.js says something changed (a class started/ended, notes written, folder edited). Redraw cheaply.
let changeTimer;
document.addEventListener("cn-change", () => {
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => {
    markRecording();
    if (S.page !== "notes") return;
    renderList();
    const s = S.sel != null ? sessionById(S.sel) : null;
    if (S.selFolder != null && S.sel == null) { renderFolderPane(); return; }
    if (!s || !$("#lmHead")) { renderAll(); return; }
    // Keep the chat box and what you are typing as they are; only refresh the header, summary and scope list.
    $("#lmHead").replaceWith(buildHead(s));
    const scope = $("#lmScope"); if (scope) fillScope(scope, s);
    renderSummary(s);
  }, 60);
});


// ---------- Concepts page (the wiki) ----------
// Everything shown here is plain text set with textContent (via h), never as HTML, so a strange concept name
// from the model can never run as markup. Each concept shows the class, lecture time and exact quote behind it.
S.wid = null; S.wq = ""; S.wbusy = false; S.wlast = null; S.wsub = null; S.wshow = 24;
const WREL = { "is-a": "is a kind of", "part-of": "is part of", "prerequisite-of": "is needed to understand", "contrasts-with": "contrasts with", "example-of": "is an example of", "used-in": "is used in" };
async function renderWiki() {
  if (S.page !== "concepts") return;
  const api = A(); if (!api?.wiki) { wikiPage.replaceChildren(h("div", { class: "lm-blank" }, h("p", {}, "The wiki is not available yet."))); return; }
  let wiki; try { wiki = await api.wiki.get(); } catch (err) { fail(err); return; }
  if (S.page !== "concepts") return;
  if (S.wid && wiki.concepts[S.wid]) return renderConcept(wiki, S.wid);
  S.wid = null;
  const done = new Set(Object.keys(wiki.classes).map(Number));
  const ended = api.sessions.filter((s) => s.endedAt || s.id !== api.recordingId).slice().sort(byNewest);
  // The page redraws while a class is being read; remember the chosen class so the dropdown does not jump back to the first one.
  const pick = h("select", { "aria-label": "Class to add to the wiki", onchange: (e) => { S.wpick = e.target.value; } }, ...ended.map((s) => h("option", { value: String(s.id) }, `${s.title}${done.has(s.id) ? " (in wiki)" : ""}`)));
  if (S.wpick && ended.some((s) => String(s.id) === S.wpick)) pick.value = S.wpick;
  const build = h("button", { type: "button", class: "small", disabled: S.wbusy || !ended.length, onclick: async () => {
    S.wbusy = true; renderWiki();
    try {
      S.wlast = Number(pick.value);
      const r = await api.wiki.build(Number(pick.value));
      toast(`Added ${r.concepts} concepts and ${r.relations} links.${r.dropped.concepts + r.dropped.relations ? ` ${r.dropped.concepts + r.dropped.relations} unproven items were left out.` : ""}${r.cut ? " A very long class: only the first four parts were read." : ""}`, 7000);
    } catch (err) { fail(err); }
    S.wbusy = false; renderWiki();
  } }, icon("spark"), S.wbusy ? "Reading the class…" : "Add class to wiki");
  build.querySelector(".lm-ic").style.cssText = "width:14px;height:14px";
  const paste = h("button", { type: "button", class: "secondary small", disabled: S.wbusy, onclick: async () => {
    const r = await askTranscript(api.folders);
    if (!r) return;
    S.wbusy = true; renderWiki();
    let id = null;
    try {
      id = await api.importTranscript(r); S.wlast = id;
      const out = await api.wiki.build(id);
      toast(`Saved the class and added ${out.concepts} concepts and ${out.relations} links.${out.dropped.concepts + out.dropped.relations ? ` ${out.dropped.concepts + out.dropped.relations} unproven items were left out.` : ""}`, 8000);
    } catch (err) { fail(err); if (id != null) toast("The class was saved, but concepts could not be built. Pick it above and press Add class to wiki to retry.", 9000); }
    S.wbusy = false; renderWiki();
  } }, "Paste transcript");
  const exp = h("button", { type: "button", class: "secondary small", onclick: async () => {
    try {
      const bytes = await api.wiki.exportZip();
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes], { type: "application/zip" })); a.download = "class-wiki.zip"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (err) { fail(err); }
  } }, "Export wiki");
  const search = h("input", { type: "search", placeholder: "Search all concepts…", "aria-label": "Search concepts", value: S.wq, oninput: (e) => { S.wq = e.target.value; S.wshow = 24; list.replaceChildren(...cards()); } });
  // How many links each concept has, and how many concepts each subject has (for the subject buttons).
  const degree = {}, bySubject = new Map();
  for (const r of Object.values(wiki.relations)) { degree[r.from] = (degree[r.from] ?? 0) + 1; degree[r.to] = (degree[r.to] ?? 0) + 1; }
  for (const c of Object.values(wiki.concepts)) bySubject.set(c.subject, (bySubject.get(c.subject) ?? 0) + 1);
  if (S.wsub && !bySubject.has(S.wsub)) S.wsub = null;
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const cards = () => {
    const found = api.wiki.listConcepts(wiki, S.wq).filter((c) => !S.wsub || c.subject === S.wsub);
    if (!found.length) return [h("div", { class: "lm-blank" }, h("div", {}, h("div", { class: "lm-big" }, icon("concepts")), h("h3", {}, S.wq ? "No concept matches" : "No concepts yet"),
      h("p", {}, S.wq ? "Try another word." : "Pick a finished class below and press Add class to wiki. Gemini lists the concepts the teacher taught, and each one is kept only with a quote that really appears in the lecture.")))];
    const out = found.slice(0, S.wshow).map((c) => h("button", { type: "button", class: "lm-ccard", style: `--c:${subjectLook(c.subject).color}`, onclick: () => { S.wid = c.id; renderWiki(); scrollTo({ top: 0 }); } },
      icon(subjectLook(c.subject).icon), h("span", {}, h("b", {}, c.name), h("small", {}, `${c.subject} · ${plural(c.sources.length, "mention")}${degree[c.id] ? ` · ${plural(degree[c.id], "link")}` : ""}`)),
      c.definition ? h("div", { class: "lm-wmeta" }, c.definition) : null));
    if (found.length > S.wshow) out.push(h("button", { type: "button", class: "secondary lm-morecards", onclick: () => { S.wshow += 24; list.replaceChildren(...cards()); } }, `Show more (${found.length - S.wshow} left)`));
    return out;
  };
  const list = h("div", { class: "lm-ccards" }, ...cards());
  const empty = !Object.keys(wiki.concepts).length;
  const subjectButton = (name, n) => { const look = name ? subjectLook(name) : { color: "#1d56db", icon: "concepts" };
    return h("button", { type: "button", style: `--c:${look.color}`, "aria-pressed": String(S.wsub === name), onclick: () => { S.wsub = name; S.wshow = 24; renderWiki(); } }, icon(look.icon), name ?? "All", h("small", {}, String(n))); };
  const tools = h("details", { class: "lm-wfold", open: empty || S.wbusy || S.wtoolsOpen },
    h("summary", { onclick: (e) => { S.wtoolsOpen = !e.currentTarget.parentElement.open; } }, "Add or update classes"), h("div", { class: "lm-wtools" }, pick), h("div", { class: "lm-wtools" }, build, paste, exp));
  wikiPage.replaceChildren(...askSection(api, wiki),
    ...(empty ? [] : [
      h("div", { class: "lm-wbar" }, h("h2", {}, "All concepts"), h("button", { type: "button", class: "secondary small", onclick: () => { S.wtoolsOpen = true; tools.open = true; tools.scrollIntoView({ behavior: "smooth", block: "center" }); } }, icon("plus"), "Add a class"), search),
      h("div", { class: "lm-subj", role: "group", "aria-label": "Subject" }, subjectButton(null, Object.keys(wiki.concepts).length), ...[...bySubject].sort((x, y) => y[1] - x[1]).map(([n, k]) => subjectButton(n, k))),
      h("p", { class: "lm-wcount" }, `${plural(Object.keys(wiki.concepts).length, "concept")} · ${plural(Object.keys(wiki.relations).length, "link")} · ${Object.keys(wiki.classes).length} class${Object.keys(wiki.classes).length === 1 ? "" : "es"}. Saved on this device.`)]),
    list, ...dupSection(wiki, api), tools,
    ...buildReports(wiki));
}
// The Concepts picture: a few linked ideas. Our own drawing.
const WIKI_ART = '<svg viewBox="0 0 210 150" aria-hidden="true"><g stroke="#4a68b5" stroke-width="4"><path d="M105 75L42 34M105 75L172 38M105 75L52 120M105 75L164 116M42 34L172 38"/></g><circle cx="105" cy="75" r="25" fill="#ffc93c"/><circle cx="42" cy="34" r="17" fill="#7ba6ff"/><circle cx="172" cy="38" r="14" fill="#fff"/><circle cx="52" cy="120" r="13" fill="#fff"/><circle cx="164" cy="116" r="18" fill="#7ba6ff"/></svg>';
// Ask the wiki: the answer comes only from saved concepts, and each sentence points to numbered quotes underneath it.
S.wq2 = ""; S.wans = null; S.wasking = false;
function askSection(api, wiki) {
  const box = h("input", { type: "text", placeholder: "Ask your classes, e.g. How are Lasso and Ridge different?", "aria-label": "Ask the wiki", value: S.wq2, maxlength: "300",
    oninput: (e) => { S.wq2 = e.target.value; }, onkeydown: (e) => { if (e.key === "Enter") go.click(); } });
  const run = async (q) => {
    q = String(q ?? "").trim(); if (!q) return;
    S.wq2 = q; S.wasking = true; S.wans = null; renderWiki();
    try { S.wans = { q, ...(await api.wiki.ask(q)) }; } catch (err) { fail(err); }
    S.wasking = false; renderWiki();
  };
  const go = h("button", { type: "button", class: "small", disabled: S.wasking, onclick: () => run(S.wq2) }, S.wasking ? "Looking…" : "Ask");
  const top = api.wiki.listConcepts(wiki, "").slice(0, 3);
  const chips = !S.wans && !S.wasking && top.length ? h("div", { class: "lm-qchips" }, ...top.map((c) => h("button", { type: "button", class: "lm-qchip", onclick: () => run(`What is ${c.name}?`) }, `What is ${c.name}?`))) : null;
  const a = S.wans, out = [];
  if (a && !a.covered) out.push(h("div", { class: "lm-answer lm-none" }, `The wiki doesn't cover this yet. ${a.why || "Nothing it holds answers it with a quote."} Add the class that teaches it, or ask in the class chat.`));
  else if (a) out.push(h("div", { class: "lm-answer" },
    h("p", { class: "lm-atext" }, ...a.sentences.flatMap((x, i) => [i ? " " : "", x.text, h("sup", {}, ` [${x.cites.join(", ")}]`)])),
    h("h4", {}, "Where this comes from"),
    ...a.used.map((e, i) => h("div", { class: "lm-wquote" }, h("b", {}, `[${i + 1}] `),
      h("button", { type: "button", class: "lm-wlink", onclick: () => { S.wid = e.conceptId; renderWiki(); scrollTo({ top: 0 }); } }, e.label),
      h("div", {}, `"${e.quote}"`),
      h("div", { class: "lm-wmeta" }, `${e.classTitle}, ${e.src === "notes" ? "from the class notes" : hhmm(new Date(e.ts))}${e.approx ? " · close match (wording differs slightly)" : ""}`)))));
  const hero = h("div", { class: "lm-whero", html: WIKI_ART });
  hero.prepend(h("div", {}, h("h2", {}, "Ask your classes"), h("p", {}, "Answers come only from your saved concepts, each with its quote."), h("div", { class: "lm-askrow" }, box, go), chips));
  return [hero, ...out];
}
// Possible duplicates: two names in the same subject that look like one idea. Nothing changes until you press a button.
function dupSection(wiki, api) {
  const pairs = api.wiki.suggest(wiki);
  if (!pairs.length) return [];
  const act = (fn) => async () => { try { await fn(); } catch (err) { fail(err); } };
  const card = (p) => {
    const a = wiki.concepts[p.a], b = wiki.concepts[p.b];
    const side = (c) => h("div", {}, h("b", {}, c.name), h("small", {}, ` · ${c.sources.length} ${c.sources.length === 1 ? "mention" : "mentions"}`), c.definition ? h("div", { class: "lm-wmeta" }, c.definition) : null);
    return h("div", { class: "lm-wquote" }, h("div", { class: "lm-pair" }, side(a), side(b)), h("div", { class: "lm-wmeta" }, `Why suggested: ${p.why}.`),
      h("div", { class: "lm-wtools" },
        h("button", { type: "button", class: "small", onclick: act(() => api.wiki.merge(p.a, p.b)) }, `Same idea: keep "${a.name}"`),
        h("button", { type: "button", class: "small", onclick: act(() => api.wiki.merge(p.b, p.a)) }, `Same idea: keep "${b.name}"`),
        h("button", { type: "button", class: "secondary small", onclick: act(() => api.wiki.skip(p.a, p.b)) }, "Different ideas")));
  };
  return [h("details", { class: "lm-wfold lm-wdup", open: S.wdupOpen }, h("summary", { onclick: (e) => { S.wdupOpen = !e.currentTarget.parentElement.open; } }, `Possible duplicates (${pairs.length})`), h("p", { class: "lm-wmeta" }, "You decide. Nothing is merged by itself."), ...pairs.map(card))];
}
// One folded section per class: how much text was read, how much was kept, and every item that was left out with the reason.
function buildReports(wiki) {
  const rows = Object.entries(wiki.classes).filter(([, c]) => c.report);
  if (!rows.length) return [];
  return [h("details", { class: "lm-wfold", open: S.wlast != null || S.wrepOpen }, h("summary", { onclick: (e) => { S.wrepOpen = !e.currentTarget.parentElement.open; } }, "What was kept and left out"),
    ...rows.map(([cid, c]) => {
      const r = c.report, left = (r.asked.concepts - c.concepts) + (r.asked.relations - c.relations);
      return h("details", { class: "lm-wmeta", open: String(S.wlast) === String(cid) }, 
        h("summary", {}, `${c.title}: ${c.concepts} concepts and ${c.relations} links kept, ${Math.max(0, left)} left out (read ${r.lectureLines} lecture lines and ${r.noteLines} note lines)`),
        h("button", { type: "button", class: "secondary small", onclick: async (e) => {
          const text = [`CLASS: ${c.title}`, `kept ${c.concepts} concepts and ${c.relations} links; Gemini proposed ${r.asked.concepts} concepts and ${r.asked.relations} links; read ${r.lectureLines} lecture lines and ${r.noteLines} note lines`,
            `SAMPLE LECTURE LINES: ${JSON.stringify(r.sampleLecture ?? [])}`, `SAMPLE NOTE LINES: ${JSON.stringify(r.sampleNotes ?? [])}`, `SAMPLE LINKS FROM GEMINI: ${JSON.stringify(r.gotRelations ?? [])}`,
            "LEFT OUT:", ...r.droppedItems.map((d) => `- ${d.kind}: ${d.label} | reason: ${d.why} | quote: ${d.quote}`)].join("\n");
          try { await navigator.clipboard.writeText(text); e.target.textContent = "Copied. Paste it to Claude"; } catch { e.target.textContent = "Copy failed"; }
        } }, "Copy this report"),
        r.cut ? h("p", {}, "The class was very long: only the first four parts (about 50,000 characters each) of the lecture lines were read.") : null,
        ...(r.droppedItems.length ? r.droppedItems.map((d) => h("div", { class: "lm-wquote" }, `${d.kind}: ${d.label} (${d.why})`, h("div", { class: "lm-wmeta" }, d.quote ? `Gemini's quote: "${d.quote}"` : "no quote given"))) : [h("p", {}, "Nothing was left out.")]));
    }))];
}
function renderConcept(wiki, id) {
  const api = A(), pg = api.wiki.pageOf(wiki, id), c = pg.concept;
  const open = (cid) => h("button", { type: "button", class: "lm-wlink", onclick: () => { S.wid = cid; renderWiki(); scrollTo({ top: 0 }); } }, wiki.concepts[cid].name);
  const when = (ts) => hhmm(new Date(ts));
  wikiPage.replaceChildren(
    h("button", { type: "button", class: "secondary small", onclick: () => { S.wid = null; renderWiki(); } }, "← All concepts"),
    h("div", { class: "lm-cpage" },
    h("div", { class: "lm-chead", style: `--c:${subjectLook(c.subject).color}` }, rings(), h("h2", {}, c.name), h("span", { class: "lm-pill" }, c.subject)),
    h("p", { class: "lm-cdef" }, c.definition || "No definition yet."),
    ...(c.merged?.length ? [h("div", { class: "lm-wmeta" }, "Also called: ", ...c.merged.flatMap((m, i) => [i ? ", " : "", m.name, " ",
      h("button", { type: "button", class: "secondary small", onclick: async () => { try { await api.wiki.unmerge(c.id, m.id); } catch (err) { fail(err); } } }, "Split back")]))] : []),
    h("h3", {}, "Links"),
    ...(pg.links.length ? pg.links.map((l) => h("div", { class: "lm-lrow" },
      l.outgoing ? [c.name, ` ${WREL[l.type]} `, open(l.other.id)] : [open(l.other.id), ` ${WREL[l.type]} `, c.name],
      ...l.sources.slice(0, 2).map((s) => h("div", { class: "lm-wquote" }, `"${s.quote}"`, h("div", { class: "lm-wmeta" }, `${s.classTitle}, ${s.src === "notes" ? "from the class notes" : when(s.ts)}${s.approx ? " · close match (wording differs slightly)" : ""}`))))) : [h("p", { class: "lm-wmeta" }, "No links yet. They appear when the teacher connects this idea to another one.")]),
    ...(pg.elsewhere.length ? [h("p", { class: "lm-wmeta" }, "Same name in other subjects (not merged): ", ...pg.elsewhere.flatMap((o, i) => [i ? ", " : "", open(o.id), ` (${o.subject})`]))] : []),
    h("h3", {}, "Where it came from"),
    ...c.sources.map((s) => h("div", { class: "lm-wquote" }, `"${s.quote}"`, h("div", { class: "lm-wmeta" }, `${s.classTitle}, ${s.src === "notes" ? "from the class notes" : when(s.ts)}${s.approx ? " · close match (wording differs slightly)" : ""}`)))));
}

// ---------- Reminders page ----------
// Reminders come from two places: picked up automatically from what the teacher says during a class
// (notes.js), or added by hand here. Each card has the class it came from, so one tap goes back to it.
const KIND_LABEL = { homework: "Homework", revisit: "Revisit", research: "Research", deadline: "Deadline", other: "Reminder" };
S.rtab = "open";
function updateRemBadge() {
  const n = (A()?.reminders ?? []).filter((r) => !r.done).length;
  const b = $("#lmRemBadge"); if (!b) return;
  b.textContent = n > 99 ? "99+" : String(n); b.hidden = n === 0;
}
function renderReminders() {
  updateRemBadge();
  if (S.page !== "reminders") return;
  const api = A();
  const all = api?.reminders ?? [];
  const open = all.filter((r) => !r.done), done = all.filter((r) => r.done);
  const list = S.rtab === "done" ? done : open;
  const tab = (key, label, n) => h("button", { type: "button", class: "secondary small", "aria-pressed": String(S.rtab === key),
    onclick: () => { S.rtab = key; renderReminders(); } }, `${label} (${n})`);
  const addBtn = h("button", { type: "button", class: "small", onclick: () => addReminderByHand() }, icon("plus"), "Add");
  addBtn.querySelector(".lm-ic").style.cssText = "width:14px;height:14px";
  remPage.replaceChildren(h("div", { class: "lm-rhead" }, h("h2", {}), h("div", { class: "lm-rtabs" }, tab("open", "To do", open.length), tab("done", "Done", done.length)), addBtn));
  if (api && !api.remindersOk) {
    remPage.append(h("div", { class: "lm-blank" }, h("div", {}, h("h3", {}, "Reminders are not set up yet"),
      h("p", {}, "Run the latest supabase-setup.sql once in Supabase (SQL Editor), then reload this page."))));
    return;
  }
  if (!list.length) {
    remPage.append(h("div", { class: "lm-blank" }, h("div", {},
      h("div", { class: "lm-big" }, icon("reminders")),
      h("h3", {}, S.rtab === "done" ? "Nothing done yet" : "No reminders yet"),
      h("p", {}, S.rtab === "done" ? "Tick a reminder and it moves here."
        : "While a class is recording, anything the teacher asks you to do (homework, revisit a topic, research something) is added here automatically. You can also add your own."))));
    return;
  }
  for (const r of list) {
    const s = r.sessionId != null ? sessionById(r.sessionId) : null;
    const when = new Date(r.at ?? Date.now()).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    remPage.append(h("div", { class: `lm-rcard${r.done ? " done" : ""}` },
      h("input", { type: "checkbox", checked: r.done, "aria-label": `Mark "${r.title}" as ${r.done ? "not done" : "done"}`, onchange: () => api.toggleReminder(r.id) }),
      h("div", {},
        h("p", { class: "lm-rtitle" }, r.title),
        h("div", { class: "lm-rmeta" }, h("span", { class: "lm-rkind" }, KIND_LABEL[r.kind] ?? "Reminder"),
          r.dueText ? h("span", { class: "lm-rdue" }, `Due: ${r.dueText}`) : null,
          h("span", {}, s ? `${s.title} · ${when}` : `Added ${when}`)),
        r.detail ? h("p", { class: "lm-rdetail" }, r.detail) : null,
        h("div", { class: "lm-racts" },
          s ? h("button", { type: "button", class: "secondary small", onclick: () => { S.sel = s.id; S.selFolder = null; S.view = "chat"; setPage("notes", { remember: false }); renderAll(); } }, "Open the class") : null,
          h("button", { type: "button", class: "secondary small", onclick: async () => {
            if (await askConfirm({ title: "Delete this reminder?", text: `"${r.title}" will be removed.` })) api.removeReminder(r.id); } }, "Delete")))));
  }
}
async function addReminderByHand() {
  const title = await askText({ title: "New reminder", text: "What do you need to do?", ok: "Add", placeholder: "e.g. Revise outliers before Monday" });
  if (!title) return;
  try { await A().addReminder({ title, detail: "", kind: "other" }); toast("Reminder added."); } catch (err) { fail(err); }
}
// The footer says where notes really are: online (same on every device you sign in on), or only on this device.
let lastMeter = 0;
async function updateMeter() {
  const el = $("#lmMeter"), api = A(); if (!el || !api) return;
  if (Date.now() - lastMeter < 60000) return;
  lastMeter = Date.now();
  const u = await api.storageUsage();
  if (!u) { el.hidden = true; return; }
  const pct = Math.min(100, Math.round(u.used / u.quota * 100));
  el.hidden = false;
  el.replaceChildren(h("span", {}, `Online files: ${fmtSize(u.used)} of ${fmtSize(u.quota)} used`),
    h("span", { class: `lm-bar${pct >= 80 ? " warn" : ""}` }, h("i", { style: `width:${Math.max(pct, u.used ? 2 : 0)}%` })));
}
function updateFoot() {
  const api = A(), foot = $("#lmFoot"); if (!api || !foot) return;
  foot.firstChild.textContent = api.where !== "your online account" ? "Not signed in to an online account: notes are saved on this device only."
    : api.ready ? "Signed in: your notes are saved online and appear on every device you sign in on."
      : "Sign in (Settings) to save notes online. Until then they stay on this device.";
}
document.addEventListener("cn-change", () => { updateFoot(); updateMeter(); updateRemBadge(); if (S.page === "home") renderHome(); if (S.page === "reminders") renderReminders(); if (S.page === "concepts") renderWiki(); });
// A reminder picked up while a class is running: tell the person right away.
document.addEventListener("cn-reminder", (e) => {
  const t = e.detail?.titles ?? [];
  if (t.length) toast(`Reminder added: ${t[0]}${t.length > 1 ? ` (+${t.length - 1} more)` : ""}`, 6000);
});

// ---------- Home ----------
// Each subject (folder) gets its own colour and picture, worked out from its name, so the same subject looks the
// same on Home, in Class notes and in Concepts. White icons are readable on every one of these colours.
const COLORS = ["#1d56db", "#b8451f", "#0f766e", "#a62f6d", "#6b4fc4", "#94620a", "#2f7a35", "#b3303f"];
function subjectLook(name) {
  const n = String(name || "General").toLowerCase();
  let sum = 0; for (const ch of n) sum = (sum * 31 + ch.codePointAt(0)) >>> 0;
  const ic = /strateg|business|market|manage|financ|consult|econom|product/.test(n) ? "brief"
    : /math|algebra|statist|calcul|probab/.test(n) ? "calc"
      : /machine|\bml\b|learning|data|eda|analy|science/.test(n) ? "chart"
        : /cod(e|ing)|program|python|\bjava|\bsql|web|agent|\bai\b|automation|software/.test(n) ? "code" : "book";
  return { color: COLORS[sum % COLORS.length], icon: ic };
}
const lookOf = (s) => subjectLook(A().folders.find((f) => f.id === s.folderId)?.name ?? s.title);
const COVER = '<svg viewBox="0 0 240 112" preserveAspectRatio="xMaxYMid slice" aria-hidden="true"><g fill="none" stroke="#fff" stroke-width="13" opacity=".17"><circle cx="205" cy="20" r="28"/><circle cx="205" cy="20" r="56"/><circle cx="205" cy="20" r="84"/></g></svg>';
// The banner picture: speech going in on the left, neat notes coming out on the right. Our own drawing.
const HERO_ART = '<svg viewBox="0 0 360 220" aria-hidden="true"><g fill="#7ba6ff"><rect x="8" y="92" width="10" height="36" rx="5"/><rect x="28" y="70" width="10" height="80" rx="5"/><rect x="48" y="46" width="10" height="128" rx="5"/><rect x="68" y="78" width="10" height="64" rx="5"/><rect x="88" y="58" width="10" height="104" rx="5"/><rect x="108" y="90" width="10" height="40" rx="5"/></g><path d="M132 110h30m-10-10 10 10-10 10" fill="none" stroke="#ffc93c" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><rect x="196" y="22" width="150" height="186" rx="14" fill="#2b4a9b"/><rect x="180" y="12" width="150" height="186" rx="14" fill="#fff"/><rect x="198" y="34" width="78" height="12" rx="6" fill="#14213d"/><g fill="#d3ddf2"><rect x="198" y="60" width="114" height="8" rx="4"/><rect x="198" y="76" width="96" height="8" rx="4"/></g><rect x="198" y="98" width="114" height="34" rx="8" fill="#ffc93c"/><rect x="208" y="111" width="72" height="8" rx="4" fill="#14213d"/><g fill="#d3ddf2"><rect x="198" y="146" width="108" height="8" rx="4"/><rect x="198" y="162" width="70" height="8" rx="4"/></g></svg>';

const tile = (color, ic, title, sub, onclick) => h("button", { type: "button", class: "hm-tile", style: `--c:${color}`, onclick },
  h("span", { class: "hm-ti", "aria-hidden": "true" }, icon(ic)), h("span", {}, h("b", {}, title), h("small", {}, sub)));
const section = (title, link, body) => h("div", {}, h("div", { class: "hm-head" }, h("h2", {}, title),
  link ? h("button", { type: "button", class: "hm-link", onclick: link.run }, link.label) : null), body);

function goToClass(id) {
  const f = sessionById(id)?.folderId; if (f != null) { S.open.add(f); store.set("lm_open_folders", [...S.open]); }
  openClass(id); setPage("notes", { remember: false }); }
function goToFolder(id) {
  S.open.add(id); store.set("lm_open_folders", [...S.open]);
  S.sel = null; S.selFolder = id; S.view = "chat";
  setPage("notes", { remember: false });
}
// Study tools work on one class, so ask which one first. Nothing is sent to Gemini until a class is chosen.
async function studyWith(special) {
  const quick = QUICK.find((q) => q.special === special);
  const list = [...A().sessions].sort(byNewest);
  if (!list.length) { toast("Record a class first, or paste a transcript on the Concepts page."); return; }
  const id = await dialog((dlg, finish) => {
    dlg.append(h("h3", {}, `${quick.label}: which class?`), h("p", {}, quick.hint),
      h("div", { class: "lm-radios", style: "max-height:46vh;overflow:auto" }, list.map((x) => h("button", { type: "button", class: "secondary small lm-addto", onclick: () => finish(x.id) },
        x.title, h("small", {}, new Date(x.startedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" }))))),
      h("div", { class: "lm-acts" }, h("button", { type: "button", class: "secondary", onclick: () => finish(null) }, "Cancel")));
  });
  if (id == null || !sessionById(id)) return;
  goToClass(id);
  if (special === "talk") talkItThrough(sessionById(id)); else send(quick.label, quick);
}

function classCard(s) {
  const look = lookOf(s), api = A();
  const folder = api.folders.find((f) => f.id === s.folderId);
  const cover = h("span", { class: "hm-cover", html: COVER });
  cover.append(icon(look.icon));
  if (api.recordingId === s.id) cover.append(h("span", { class: "hm-live" }, "LIVE"));
  return h("button", { type: "button", class: "hm-card", style: `--c:${look.color}`, onclick: () => goToClass(s.id) }, cover,
    h("span", { class: "hm-body" }, h("span", { class: "hm-title" }, s.title),
      h("span", { class: "hm-meta" }, `${folder ? `${folder.name} · ` : ""}${new Date(s.startedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`)));
}

function renderHome() {
  const api = A(); if (!api || S.page !== "home") return;
  const list = [...api.sessions].sort(byNewest);
  const live = api.recordingId != null ? sessionById(api.recordingId) : null;
  const todo = (api.reminders ?? []).filter((r) => !r.done);
  const hero = h("div", { class: "hm-hero", html: HERO_ART });
  hero.prepend(h("div", {},
    h("h2", {}, live ? `${live.title} is live now` : "Follow every class, in your language"),
    h("p", {}, live ? "Captions and notes are being saved while your teacher talks." : "Start a class and get live captions, notes and answers to your questions."),
    h("div", { class: "hm-cta" },
      live ? h("button", { type: "button", class: "hm-go", onclick: () => setPage("live") }, icon("live"), "Open live class")
        : h("button", { type: "button", class: "hm-go", onclick: () => startClassIn(null) }, icon("live"), "Start a class"),
      h("button", { type: "button", class: "hm-alt", onclick: () => setPage("concepts") }, "Ask your classes"))));
  const kids = [hero];
  if (list.length) kids.push(section("Continue learning", { label: "See all", run: () => setPage("notes") }, h("div", { class: "hm-cards" }, list.slice(0, 4).map(classCard))));
  if (api.folders.length) kids.push(section("Your subjects", { label: "New folder", run: () => makeFolder() }, h("div", { class: "hm-tiles" }, api.folders.map((f) => {
    const n = list.filter((s) => s.folderId === f.id).length, look = subjectLook(f.name);
    return tile(look.color, look.icon, f.name, `${n} class${n === 1 ? "" : "es"}`, () => goToFolder(f.id));
  }))));
  kids.push(section("Study tools", null, h("div", { class: "hm-tiles" },
    tile("#1d56db", "book", "Study guide", "Key terms and practice questions", () => studyWith("guide")),
    tile("#b8451f", "cards", "Flashcards", "Test yourself", () => studyWith("cards")),
    tile("#0f766e", "concepts", "Mind map", "See how ideas connect", () => studyWith("map")),
    tile("#a62f6d", "talk", "Talk it through", "Spoken questions, then a score", () => studyWith("talk")))));
  if (todo.length) kids.push(section("To do", { label: `See all (${todo.length})`, run: () => setPage("reminders") }, h("div", {}, todo.slice(0, 3).map((r) =>
    h("button", { type: "button", class: "hm-todo", onclick: () => setPage("reminders") }, icon("reminders"), h("span", {}, r.title), r.dueText ? h("span", { class: "lm-rdue" }, r.dueText) : null)))));
  homePage.replaceChildren(...kids);
}

// ---------- start ----------
function init() {
  if (!A()) { // notes.js did not load (for example the Gemini library was blocked): say so instead of a blank page
    page.append(h("div", { class: "lm-blank", style: "grid-column:1/-1" }, h("div", {},
      h("h3", {}, "Class notes could not load"), h("p", {}, "Check your internet connection and reload the page."),
      h("button", { type: "button", onclick: () => location.reload() }, "Reload"))));
  }
  // Open on Home like a learning app. Without a Gemini key nothing works yet, so go where the key is asked for.
  let hasKey = false; try { hasKey = !!localStorage.getItem("gemini_api_key"); } catch { /* storage blocked */ }
  const start = hasKey ? "home" : "live";
  setPage(start, { remember: false });
}
init();
