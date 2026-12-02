"use strict";
// Plain reading of a רונן החזאי Excel file: parsed on the device, nothing is uploaded.
const $ = (id) => document.getElementById(id);
const PICK_KEY = "ronen-simple-pick";
let SITES = [];           // [{label, risk, days:[...], items:[{kind,text,action}]}]
let FILE = { title: "", updated: "" };

/* ---------- reading the workbook ---------- */
const clean = (v) => (v == null ? "" : String(v).trim());
const num = (v) => (typeof v === "number" ? v : v === "" || v == null ? null : isNaN(+v) ? null : +v);

// header text → field, by the start of the column title (robust to older files with extra columns)
const FIELDS = [
  ["place", (h) => h === "מקום"], ["risk", (h) => h === "רמת סיכון"],
  ["date", (h) => h === "תאריך"], ["day", (h) => h === "יום"], ["cond", (h) => h === "מצב"],
  ["mx", (h) => h.startsWith("טמפ׳ מקסימלית")], ["mn", (h) => h.startsWith("טמפ׳ מינימלית")],
  ["fx", (h) => h.startsWith("טמפ׳ מורגשת")], ["rc", (h) => h.startsWith("סיכוי לגשם")],
  ["rm", (h) => h.startsWith("כמות גשם")], ["rh", (h) => h.startsWith("שעות גשם")],
  ["w", (h) => h.startsWith("רוח (")], ["g", (h) => h.startsWith("משבים")], ["uv", (h) => h === "UV"],
  ["aq", (h) => h === "איכות אוויר"], ["wave", (h) => h.startsWith("גובה גלים")],
];
function headerMap(row) {
  const map = {};
  row.forEach((h, i) => {
    const t = clean(h);
    const f = FIELDS.find(([, test]) => test(t));
    if (f && map[f[0]] == null) map[f[0]] = i;
  });
  return map;
}
const isDayHeader = (row) => {
  const t = row.map(clean);
  return t.includes("תאריך") && t.includes("יום") && t.includes("מצב");
};

function parseWorkbook(wb) {
  const sites = new Map();
  const site = (label) => {
    if (!sites.has(label)) sites.set(label, { label, risk: "", days: [], items: [] });
    return sites.get(label);
  };
  const addItem = (s, kind, text, action) => {
    text = clean(text);
    if (!text || /^אין התרעות/.test(text)) return;
    if (s.items.some((x) => x.text === text)) return;
    s.items.push({ kind: clean(kind), text, action: !!clean(action) });
  };

  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true });
    if (!rows.length) continue;
    if (!FILE.title && /קובץ נתוני/.test(clean(rows[0][0]))) FILE.title = clean(rows[0][0]);
    const upd = rows.find((r) => clean(r[0]) === "עדכון אחרון של הנתונים");
    if (upd && !FILE.updated) FILE.updated = clean(upd[1]);

    // alerts sheet of the unified file: מקום | סוג | פירוט | פעולה נדרשת
    if (clean(rows[0][0]) === "מקום" && clean(rows[0][2]) === "פירוט") {
      for (const r of rows.slice(1)) if (clean(r[0])) addItem(site(clean(r[0])), r[1], r[2], r[3]);
      continue;
    }

    const hi = rows.findIndex((r) => r && isDayHeader(r));
    if (hi < 0) continue;
    const H = headerMap(rows[hi]);
    const single = H.place == null;
    let singleSite = null;
    if (single) {
      const pr = rows.find((r) => clean(r[0]) === "מקום");
      if (!pr) continue;
      singleSite = site(clean(pr[1]));
      const rr = rows.find((r) => clean(r[0]) === "רמת סיכון");
      if (rr) singleSite.risk = clean(rr[1]);
    }
    let r = hi + 1;
    for (; r < rows.length; r++) {
      const row = rows[r];
      if (!row || !clean(row[H.date])) break;
      const s = single ? singleSite : site(clean(row[H.place]));
      if (!single && H.risk != null && !s.risk) s.risk = clean(row[H.risk]);
      const get = (k) => (H[k] == null ? null : row[H[k]]);
      s.days.push({
        date: clean(get("date")), day: clean(get("day")), cond: clean(get("cond")),
        mx: num(get("mx")), mn: num(get("mn")), fx: num(get("fx")), rc: num(get("rc")), rm: num(get("rm")),
        rh: clean(get("rh")), w: num(get("w")), g: num(get("g")), uv: num(get("uv")), aq: clean(get("aq")),
      });
    }
    // single-place file: official alerts and safety notes are listed under the table
    if (single) {
      for (; r < rows.length; r++) {
        const row = rows[r] || [];
        const head = clean(row[0]);
        if (head === "התרעות רשמיות" || head === "הערות בטיחות לפי נתוני התחזית") {
          const kind = head === "התרעות רשמיות" ? "התרעה רשמית" : "הערת בטיחות";
          for (r++; r < rows.length && rows[r] && (clean(rows[r][0]) || clean(rows[r][1])); r++) {
            const x = rows[r];
            addItem(singleSite, head === "התרעות רשמיות" ? `${clean(x[0])} (התרעה רשמית)` : kind, x[1], x[2]);
          }
          r--;
        }
      }
    }
  }
  return [...sites.values()].filter((s) => s.days.length);
}

/* ---------- plain language ---------- */
const HOT = 30, COLD = 15;
const shortDay = (d) => d.day.replace(/^יום\s+/, "");
const daysList = (arr) => arr.length === 1 ? arr[0] : arr.slice(0, -1).join(", ") + " ו" + arr[arr.length - 1];
const rainWord = (p) => p >= 70 ? "גשם כמעט בטוח" : p >= 40 ? "סביר שירד גשם" : "סיכוי קטן לגשם";

function siteFacts(s) {
  const hot = s.days.filter((d) => d.mx != null && d.mx > HOT);
  const cold = s.days.filter((d) => [d.mn, d.mx, d.fx].some((v) => v != null && v < COLD));
  const wet = s.days.filter((d) => (d.rc ?? 0) > 0 || (d.rm ?? 0) > 0);
  const windy = s.days.filter((d) => (d.g ?? 0) >= 50);
  const uv = s.days.filter((d) => (d.uv ?? 0) >= 8);
  const heatLoad = s.items.some((x) => /עומס חום/.test(x.text));
  const commander = s.items.some((x) => x.action) || hot.length > 0 && heatLoad || wet.length > 0 || cold.length > 0;
  return { hot, cold, wet, windy, uv, heatLoad, commander };
}

function bullets(s, f) {
  const out = [];
  if (f.hot.length) {
    const top = f.hot.reduce((a, b) => (b.mx > a.mx ? b : a));
    out.push({ t: "hot", text: `חם: מעל 30° ב${daysList(f.hot.map(shortDay))}. השיא ${Math.round(top.mx)}° ב${shortDay(top)}.` + (f.heatLoad ? " יש התרעת עומס חום." : "") });
  }
  if (f.cold.length) {
    const low = f.cold.reduce((a, b) => ((b.mn ?? 99) < (a.mn ?? 99) ? b : a));
    out.push({ t: "cold", text: `קר: מתחת ל-15° ב${daysList(f.cold.map(shortDay))}. הכי קר ${Math.round(low.mn)}° ב${shortDay(low)}. להצטייד בביגוד חם.` });
  }
  if (f.wet.length) {
    const top = f.wet.reduce((a, b) => ((b.rc ?? 0) > (a.rc ?? 0) ? b : a));
    out.push({ t: "rain", text: `גשם: ${daysList(f.wet.map((d) => `${shortDay(d)} (${Math.round(d.rc ?? 0)}%)`))}. ${rainWord(top.rc ?? 0)} ב${shortDay(top)}.` +
      (Math.max(...f.wet.map((d) => d.rm ?? 0)) >= 10 ? ` גשם כבד: עד ${Math.round(Math.max(...f.wet.map((d) => d.rm ?? 0)))} מ״מ. להתרחק מנחלים ומכבישים מוצפים.` : "") });
  }
  if (f.windy.length) out.push({ t: "wind", text: `רוח חזקה: משבים של ${Math.round(Math.max(...f.windy.map((d) => d.g)))} קמ״ש ב${daysList(f.windy.map(shortDay))}.` });
  if (f.uv.length) out.push({ t: "uv", text: `קרינת שמש גבוהה ב${daysList(f.uv.map(shortDay))}: כובע, קרם הגנה ושתייה.` });
  if (!out.length) out.push({ t: "ok", text: "מזג אוויר נוח, בלי חום, קור או גשם חריגים." });
  return out;
}

// level for colouring: 0 calm, 1 notice, 2 action needed, 3 severe (from the file's risk column)
function level(s, f) {
  const fromFile = { "נמוכה": 0, "מוגברת": 1, "גבוהה": 2, "חמורה": 3 }[s.risk] ?? 0;
  return Math.max(fromFile, f.commander ? 2 : f.hot.length || f.windy.length || f.uv.length ? 1 : 0);
}
const LEVEL = [
  { cls: "lv-0", word: "שגרה" }, { cls: "lv-1", word: "לשים לב" },
  { cls: "lv-2", word: "נדרשת היערכות" }, { cls: "lv-3", word: "מצב חמור" },
];

/* ---------- icons ---------- */
const I = {
  sun: '<circle cx="12" cy="12" r="4.2" fill="#F5B301"/><g stroke="#F5B301" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M5.3 18.7L7 17M17 7l1.7-1.7"/></g>',
  partly: '<circle cx="9" cy="9" r="3.6" fill="#F5B301"/><path d="M8 19h9a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.6A2.8 2.8 0 0 0 8 19z" fill="#B9C6D2"/>',
  cloud: '<path d="M7 19h10a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.6 1.7A3.2 3.2 0 0 0 7 19z" fill="#9AA9B7"/>',
  rain: '<path d="M7 15h10a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.6 1.7A3.2 3.2 0 0 0 7 15z" fill="#8193A4"/><g stroke="#2F7FD8" stroke-width="2" stroke-linecap="round"><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/></g>',
  storm: '<path d="M7 14h10a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.6 1.7A3.2 3.2 0 0 0 7 14z" fill="#5E6E7D"/><path d="M12.5 13l-3 5h3l-1.5 4.5 4.5-6h-3l1.5-3.5z" fill="#F5B301"/>',
  haze: '<g stroke="#B49A6A" stroke-width="2" stroke-linecap="round"><path d="M4 8h16M6 12h14M4 16h12M8 20h10"/></g>',
  snow: '<g stroke="#5FA8E8" stroke-width="1.8" stroke-linecap="round"><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/></g>',
  wind: '<g fill="none" stroke="#7D8C99" stroke-width="2" stroke-linecap="round"><path d="M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h7"/></g>',
};
function icon(cond) {
  const c = cond || "";
  const k = /רעמים|סוער/.test(c) ? "storm" : /שלג/.test(c) ? "snow" : /גשם|גשום/.test(c) ? "rain"
    : /אביך|חול|ערפל|הביל/.test(c) ? "haze" : /רוחות/.test(c) ? "wind"
    : /מעונן חלקית/.test(c) ? "partly" : /מעונן/.test(c) ? "cloud" : "sun";
  return `<svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">${I[k]}</svg>`;
}
const tempCls = (v) => (v == null ? "" : v > HOT ? "t-hot" : v < COLD ? "t-cold" : "");
const fmt = (v) => (v == null ? "—" : Math.round(v));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ---------- selection ---------- */
let picked = new Set();
function parsePick(text) {
  const want = new Set();
  const labels = SITES.map((s) => s.label);
  for (const tok of text.split(/[,،\s;]+/).filter(Boolean)) {
    const range = tok.match(/^(\d+)[-–](\d+)$/);
    if (range) {
      const [a, b] = [+range[1], +range[2]].sort((x, y) => x - y);
      labels.filter((l) => /^\d+$/.test(l) && +l >= a && +l <= b).forEach((l) => want.add(l));
      continue;
    }
    const hit = labels.filter((l) => l === tok || l.includes(tok));
    hit.forEach((l) => want.add(l));
  }
  return want;
}
function savePick() {
  try { localStorage.setItem(PICK_KEY, JSON.stringify([...picked])); } catch (e) { /* private mode */ }
}
function loadPick() {
  try {
    const arr = JSON.parse(localStorage.getItem(PICK_KEY) || "[]").filter((l) => SITES.some((s) => s.label === l));
    return new Set(arr);
  } catch (e) { return new Set(); }
}

/* ---------- rendering ---------- */
function render() {
  const shown = SITES.filter((s) => picked.has(s.label));
  // chips
  $("chips").innerHTML = SITES.map((s) => {
    const f = siteFacts(s), lv = level(s, f);
    return `<button type="button" class="chip ${LEVEL[lv].cls}" aria-pressed="${picked.has(s.label)}" data-l="${esc(s.label)}"><i></i>${esc(s.label)}</button>`;
  }).join("");
  $("chips").querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => {
    const l = b.dataset.l;
    picked.has(l) ? picked.delete(l) : picked.add(l);
    if (!picked.size) picked = new Set(SITES.map((s) => s.label));
    savePick(); render();
  }));

  // summary tiles
  const facts = shown.map((s) => ({ s, f: siteFacts(s) }));
  const n = (fn) => facts.filter(fn).length;
  const cmd = facts.filter(({ f }) => f.commander).map(({ s }) => s.label);
  const hottest = facts.flatMap(({ s }) => s.days.map((d) => ({ s, d }))).filter((x) => x.d.mx != null).sort((a, b) => b.d.mx - a.d.mx)[0];
  const coldest = facts.flatMap(({ s }) => s.days.map((d) => ({ s, d }))).filter((x) => x.d.mn != null).sort((a, b) => a.d.mn - b.d.mn)[0];
  $("summary").innerHTML = `
    <div class="tile tile-main ${cmd.length ? "lv-2" : "lv-0"}">
      <span class="tile-n">${cmd.length}</span>
      <span class="tile-l">מתוך ${shown.length} אתרים דורשים הערכת מצב מפקד</span>
      ${cmd.length ? `<span class="tile-sub">${esc(cmd.join(", "))}</span>` : ""}
    </div>
    <div class="tile"><span class="tile-n t-rain-n">${n(({ f }) => f.wet.length)}</span><span class="tile-l">אתרים עם צפי לגשם</span></div>
    <div class="tile"><span class="tile-n t-hot">${n(({ f }) => f.hot.length)}</span><span class="tile-l">אתרים עם חום מעל 30°</span></div>
    <div class="tile"><span class="tile-n t-cold">${n(({ f }) => f.cold.length)}</span><span class="tile-l">אתרים עם קור מתחת ל-15°</span></div>
    ${hottest ? `<div class="tile tile-x"><span class="tile-l">הכי חם</span><span class="tile-v">${fmt(hottest.d.mx)}° · ${esc(hottest.s.label)} · ${esc(shortDay(hottest.d))}</span></div>` : ""}
    ${coldest ? `<div class="tile tile-x"><span class="tile-l">הכי קר</span><span class="tile-v">${fmt(coldest.d.mn)}° · ${esc(coldest.s.label)} · ${esc(shortDay(coldest.d))}</span></div>` : ""}`;

  // quick grid: one row per site, one cell per day
  const dayHeads = (shown[0] || SITES[0]).days.map(shortDay);
  $("grid").innerHTML = `<div class="g-row g-head"><span></span>${dayHeads.map((d) => `<span>${esc(d)}</span>`).join("")}</div>` +
    facts.map(({ s, f }) => {
      const lv = level(s, f);
      return `<a class="g-row" href="#site-${encodeURIComponent(s.label)}"><span class="g-name ${LEVEL[lv].cls}"><i></i>${esc(s.label)}</span>` +
        s.days.map((d) => {
          const wet = (d.rc ?? 0) > 0 || (d.rm ?? 0) > 0;
          const cls = d.mx > HOT ? "c-hot" : [d.mn, d.mx].some((v) => v != null && v < COLD) ? "c-cold" : "c-ok";
          const label = `${s.label}, ${d.day}: ${fmt(d.mx)} עד ${fmt(d.mn)} מעלות${wet ? `, ${Math.round(d.rc ?? 0)}% גשם` : ""}`;
          return `<span class="g-cell ${cls}" title="${esc(label)}" aria-label="${esc(label)}"><b>${fmt(d.mx)}°</b><small>${fmt(d.mn)}°</small>${wet ? `<em>${Math.round(d.rc ?? 0)}%</em>` : ""}</span>`;
        }).join("") + "</a>";
    }).join("");

  // one card per site
  $("cards").innerHTML = facts.map(({ s, f }) => {
    const lv = level(s, f);
    const acts = s.items.filter((x) => x.action);
    const other = s.items.filter((x) => !x.action);
    return `<article class="card ${LEVEL[lv].cls}" id="site-${esc(encodeURIComponent(s.label))}">
      <header class="card-h">
        <h2>${esc(s.label)}</h2>
        <span class="badge">${LEVEL[lv].word}</span>
      </header>
      ${f.commander ? `<p class="cmd"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3l10 18H2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v5M12 17.5v.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>נדרש לבצע הערכת מצב מפקד</p>` : ""}
      <ul class="bl">${bullets(s, f).map((b) => `<li class="b-${b.t}">${esc(b.text)}</li>`).join("")}</ul>
      <ol class="days">${s.days.map((d) => {
        const rc = Math.round(d.rc ?? 0);
        return `<li>
          <span class="d-n">${esc(shortDay(d))}</span>
          ${icon(d.cond)}
          <span class="d-c">${esc(d.cond || "")}</span>
          <span class="d-t"><b class="${tempCls(d.mx)}">${fmt(d.mx)}°</b><span class="${tempCls(d.mn)}">${fmt(d.mn)}°</span></span>
          <span class="d-r${rc > 0 ? " on" : ""}" aria-label="סיכוי לגשם ${rc} אחוז"><span style="height:${Math.max(rc, 4)}%"></span><em>${rc}%</em></span>
        </li>`;
      }).join("")}</ol>
      ${acts.length ? `<details class="acts"><summary>פירוט מלא מהקובץ: מה דורש הערכת מצב (${acts.length})</summary><ul>${acts.map((x) => `<li><b>${esc(x.kind)}</b> ${esc(x.text)}</li>`).join("")}</ul></details>` : ""}
      ${other.length ? `<details class="acts acts-more"><summary>עוד מידע (${other.length})</summary><ul>${other.map((x) => `<li><b>${esc(x.kind)}</b> ${esc(x.text)}</li>`).join("")}</ul></details>` : ""}
    </article>`;
  }).join("");

  $("pickQ").placeholder = SITES.length > 1 ? `למשל: ${SITES.slice(0, 3).map((s) => s.label).join(", ")}` : "";
}

/* ---------- loading a file ---------- */
function status(text, err) {
  $("status").textContent = text || "";
  $("status").classList.toggle("err", !!err);
}
async function load(buf, name) {
  if (!window.XLSX) { status("רכיב קריאת האקסל עוד לא נטען. בדקו חיבור לאינטרנט ונסו שוב.", true); return; }
  try {
    FILE = { title: "", updated: "" };
    const wb = XLSX.read(buf, { type: "array" });
    SITES = parseWorkbook(wb);
  } catch (e) {
    console.error(e);
    status("לא הצלחתי לקרוא את הקובץ. ודאו שזה קובץ אקסל (xlsx) שיצא מרונן החזאי.", true);
    return;
  }
  if (!SITES.length) {
    status("לא מצאתי בקובץ טבלת תחזית. הקריאה הפשוטה עובדת על קבצים שיצאו מרונן החזאי.", true);
    $("view").hidden = true;
    return;
  }
  status("");
  picked = loadPick();
  if (!picked.size) picked = new Set(SITES.map((s) => s.label));
  $("fileInfo").innerHTML = `<strong>${esc(FILE.title || name || "קובץ אקסל")}</strong>` +
    `<span>${SITES.length === 1 ? "מקום אחד" : `${SITES.length} אתרים`}${FILE.updated ? ` · הנתונים עודכנו ${esc(FILE.updated)}` : ""}</span>` +
    `<label for="file" class="s-again">קובץ אחר</label>`;
  $("drop").hidden = true;
  $("view").hidden = false;
  render();
}
function readFile(f) {
  if (!f) return;
  status("קורא את הקובץ…");
  f.arrayBuffer().then((b) => load(b, f.name.replace(/\.xlsx$/i, "")));
}

$("file").addEventListener("change", (e) => { readFile(e.target.files[0]); e.target.value = ""; });
const drop = $("drop");
["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => { e.preventDefault(); readFile(e.dataTransfer.files[0]); });
$("pickForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("pickQ").value.trim();
  if (!q) return;
  const want = parsePick(q);
  if (!want.size) { status(`לא מצאתי בקובץ את "${q}".`, true); return; }
  status("");
  picked = want; savePick(); render();
  $("summary").scrollIntoView({ behavior: "smooth", block: "start" });
});
$("pickAll").addEventListener("click", () => {
  picked = new Set(SITES.map((s) => s.label)); $("pickQ").value = ""; savePick(); render();
});

// Android: a file shared to the installed app arrives through the service worker
if (new URLSearchParams(location.search).has("shared") && "caches" in window) {
  caches.open("ronen-share").then(async (c) => {
    const res = await c.match("shared.xlsx");
    if (!res) return;
    await c.delete("shared.xlsx");
    load(await res.arrayBuffer(), decodeURIComponent(res.headers.get("X-Name") || ""));
  });
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(() => {});
