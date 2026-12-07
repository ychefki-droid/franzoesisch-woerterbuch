/* ============================================================
   Französisch · Mein Wörterbuch
   Läuft vollständig im Browser. Daten: IndexedDB auf diesem Gerät.
   Übersetzung: MyMemory API. Wörterbuchdaten: de.wiktionary.org.
   ============================================================ */
'use strict';

/* ---------- kleine Helfer ---------- */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const norm = s => (s || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.,;:!?¿¡"»«]+$/u, '');
const esc = s => (s == null ? '' : String(s)).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DAY = 86400000;
const frSide = e => (e.dir === 'fr-de' ? e.source : e.target);
const deSide = e => (e.dir === 'fr-de' ? e.target : e.source);

function datum(ts) {
  const d = new Date(ts), n = Date.now();
  if (n - ts < 60000) return 'gerade eben';
  if (n - ts < 3600000) return Math.round((n - ts) / 60000) + ' Min.';
  if (new Date().toDateString() === d.toDateString()) return 'heute';
  if (n - ts < 7 * DAY) return Math.round((n - ts) / DAY) + ' Tage';
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- Einstellungen (localStorage) ---------- */
const S = {
  get dir()    { return localStorage.getItem('dir') || 'de-fr'; },
  set dir(v)   { localStorage.setItem('dir', v); },
  get email()  { return localStorage.getItem('mmEmail') || ''; },
  set email(v) { localStorage.setItem('mmEmail', v); },
  get wikt()   { return localStorage.getItem('wikt') !== '0'; },
  set wikt(v)  { localStorage.setItem('wikt', v ? '1' : '0'); },
};

/* ============================================================
   1. Datenbank
   ============================================================ */
const DB_NAME = 'franz-woerterbuch', STORE = 'entries';
let dbp;

function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = ev => {
      const d = ev.target.result;
      const os = d.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      os.createIndex('key', 'key', { unique: true });
      os.createIndex('created', 'created');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

async function store(mode = 'readonly') {
  const d = await db();
  return d.transaction(STORE, mode).objectStore(STORE);
}
const wrap = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

const allEntries = async () => wrap((await store()).getAll());
const byKey      = async k => wrap((await store()).index('key').get(k));
const saveEntry  = async e => wrap((await store('readwrite')).put(e));
const dropEntry  = async id => wrap((await store('readwrite')).delete(id));
const clearAll   = async () => wrap((await store('readwrite')).clear());

/* ============================================================
   2. Übersetzen (MyMemory)
   ============================================================ */
async function translate(text, dir) {
  const u = new URL('https://api.mymemory.translated.net/get');
  u.searchParams.set('q', text);
  u.searchParams.set('langpair', dir === 'de-fr' ? 'de|fr' : 'fr|de');
  if (S.email) u.searchParams.set('de', S.email);

  const r = await fetch(u, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Server antwortet mit ' + r.status);
  const d = await r.json();

  const code = Number(d.responseStatus);
  if (code >= 400) {
    const det = String(d.responseDetails || '');
    if (code === 429 || /ALL AVAILABLE FREE TRANSLATIONS/i.test(det))
      throw new Error('Das Tageslimit ist erreicht. Morgen geht es weiter — oder trage unter „Daten“ eine E-Mail für das höhere Limit ein.');
    throw new Error(det || 'Die Übersetzung hat nicht funktioniert.');
  }

  const main = (d.responseData && d.responseData.translatedText || '').trim();
  if (!main) throw new Error('Keine Übersetzung erhalten.');
  if (/^MYMEMORY WARNING/i.test(main)) throw new Error('MyMemory meldet: ' + main.replace(/^MYMEMORY WARNING:?\s*/i, ''));

  // Alternativvorschläge aus den Treffern ziehen
  const q = norm(text), seen = new Set([norm(main)]);
  let ms = (d.matches || []).filter(m => m && m.translation);
  const exact = ms.filter(m => norm(m.segment) === q);
  if (exact.length) ms = exact;
  const alts = [];
  ms.sort((a, b) => (Number(b.quality) || 0) - (Number(a.quality) || 0) || (b.match || 0) - (a.match || 0));
  for (const m of ms) {
    const t = String(m.translation).trim();
    const n = norm(t);
    if (!n || n === q || seen.has(n) || /^MYMEMORY/i.test(t)) continue;
    seen.add(n);
    alts.push(t);
    if (alts.length === 5) break;
  }
  return { main, alts };
}

/* ============================================================
   3. Wiktionary — Genus, Aussprache, Beispiele
   Best-effort-Auswertung des Klartext-Auszugs. Kann lückenhaft sein.
   ============================================================ */
async function wiktionary(word) {
  const w = (word || '').trim();
  if (!S.wikt || !w || /\s/.test(w) || w.length > 40) return null;
  for (const title of [w, w.toLowerCase()]) {
    try {
      const u = new URL('https://de.wiktionary.org/w/api.php');
      u.search = new URLSearchParams({
        action: 'query', prop: 'extracts', explaintext: '1', redirects: '1',
        format: 'json', origin: '*', titles: title,
      });
      const r = await fetch(u);
      if (!r.ok) continue;
      const d = await r.json();
      const pages = d.query && d.query.pages || {};
      for (const p of Object.values(pages)) {
        const parsed = parseWikt(p.extract || '');
        if (parsed) { parsed.title = p.title; return parsed; }
      }
    } catch (_) { /* offline o. Ä. — nicht kritisch */ }
    if (w === w.toLowerCase()) break;
  }
  return null;
}

function parseWikt(text) {
  const head = text.match(/^==\s*[^\n]*\(Französisch\)\s*==\s*$/m);
  if (!head) return null;
  const rest = text.slice(head.index + head[0].length);
  const nxt = rest.search(/^==[^=]/m);
  const sec = nxt >= 0 ? rest.slice(0, nxt) : rest;

  const out = {};
  const pos = sec.match(/^===+\s*([^=\n]+?)\s*===+\s*$/m);
  if (pos) {
    const p = pos[1].trim();
    out.pos = p.replace(/,\s*(m|f|n|mf|fm)\s*$/, '').trim();
    const g = p.match(/,\s*(mf|fm|m|f|n)\s*$/);
    if (g) out.genus = g[1];
  }
  const ipa = sec.match(/IPA:\s*\[([^\]]+)\]/);
  if (ipa) out.ipa = ipa[1].trim();
  const pl = sec.match(/Plural(?:\s*\d*)?:\s*([^\n,;]+)/);
  if (pl) out.plural = pl[1].replace(/[(·)·]/g, '').trim();

  out.meanings = block(sec, 'Bedeutungen').map(stripNum).filter(Boolean).slice(0, 4);
  out.synonyms = block(sec, 'Synonyme').map(stripNum).join(', ').split(/,\s*/).filter(Boolean).slice(0, 6);

  const ex = block(sec, 'Beispiele', 4).map(stripNum).filter(Boolean);
  out.examples = [];
  for (let i = 0; i < ex.length && out.examples.length < 2; i += 2)
    out.examples.push({ fr: ex[i], de: ex[i + 1] || '' });

  const any = out.pos || out.ipa || out.meanings.length || out.examples.length;
  return any ? out : null;
}

function stripNum(l) { return l.replace(/^\[[\d\s,.–-]+\]\s*/, '').trim(); }

/* MyMemory uebernimmt die Grossschreibung der deutschen Eingabe ("Geduld" ->
   "Patience"). Franzoesische Substantive werden aber kleingeschrieben. Wir
   korrigieren nur dann, wenn es die Kleinschreibung als Eintrag im
   franzoesischen Wiktionary wirklich gibt - Eigennamen wie "Allemagne", deren
   Kleinform es nicht gibt, bleiben so, wie sie sind. */
async function frLemma(word) {
  const lower = word.toLowerCase();
  if (lower === word) return word;
  try {
    const u = new URL('https://fr.wiktionary.org/w/api.php');
    u.search = new URLSearchParams({ action: 'query', titles: lower, format: 'json', origin: '*' });
    const r = await fetch(u);
    if (!r.ok) return word;
    const d = await r.json();
    for (const pg of Object.values((d.query && d.query.pages) || {}))
      if (!('missing' in pg)) return lower;
  } catch (_) { /* offline: dann eben unveraendert */ }
  return word;
}

function block(sec, label, max = 6) {
  const m = sec.match(new RegExp('^' + label + ':[ \\t]*$', 'm'));
  if (!m) return [];
  const lines = [];
  for (const raw of sec.slice(m.index + m[0].length).split('\n')) {
    const t = raw.trim();
    if (!t) { if (lines.length) break; else continue; }
    if (/^=+/.test(t)) break;
    if (/^[A-ZÄÖÜ][A-Za-zÄÖÜäöüß\s/-]{2,48}:/.test(t) && !/^\[/.test(t)) break;
    lines.push(t);
    if (lines.length >= max) break;
  }
  return lines;
}

/* ============================================================
   4. Speichern
   ============================================================ */
async function remember({ source, target, dir, alts, wikt }) {
  const key = dir + '::' + norm(source);
  const now = Date.now();
  const old = await byKey(key);

  if (old) {
    old.lookups = (old.lookups || 1) + 1;
    old.lastSeen = now;
    if (norm(old.target) !== norm(target)) {                 // neue Variante merken, alte behalten
      old.alts = Array.from(new Set([target, ...(old.alts || []), ...(alts || [])])).slice(0, 8);
    } else {
      old.alts = Array.from(new Set([...(old.alts || []), ...(alts || [])])).slice(0, 8);
    }
    if (!old.wikt && wikt) old.wikt = wikt;
    await saveEntry(old);
    return { entry: old, neu: false };
  }

  const entry = {
    key, dir, source: source.trim(), target: target.trim(),
    alts: (alts || []).slice(0, 6), wikt: wikt || null,
    context: '', notes: '',
    created: now, lastSeen: now, lookups: 1,
    box: 1, lastReview: null, learned: false,
  };
  entry.id = await saveEntry(entry);
  return { entry, neu: true };
}

/* ============================================================
   5. Ansicht: Übersetzen
   ============================================================ */
let current = null;   // der gerade angezeigte Eintrag

function setDir(dir) {
  S.dir = dir;
  $$('.dir-btn').forEach(b => b.classList.toggle('is-on', b.dataset.dir === dir));
  $('#trInput').setAttribute('lang', dir === 'de-fr' ? 'de' : 'fr');
}

function status(msg, isErr) {
  const s = $('#trStatus');
  if (!msg) { s.hidden = true; return; }
  s.textContent = msg; s.hidden = false;
  s.classList.toggle('err', !!isErr);
}

async function doTranslate(ev) {
  if (ev) ev.preventDefault();
  const text = $('#trInput').value.trim();
  if (!text) return;
  if (text.length > 500) { status('Bitte höchstens 500 Zeichen auf einmal.', true); return; }

  const dir = S.dir;
  $('#trGo').disabled = true;
  status('Übersetze …');
  $('#trResult').hidden = true;

  try {
    const { main, alts } = await translate(text, dir);
    let frWord = dir === 'fr-de' ? text : main;
    const wikt = await wiktionary(frWord);

    // Schreibweise des franzoesischen Lemmas geradeziehen. Korrigiert wird nur die
    // Ausgabe der API, nie die Eingabe des Nutzers.
    let target = main;
    if (dir === 'de-fr' && !/\s/.test(main) && /^[A-ZÀ-Þ]/.test(main)) {
      const lemma = (wikt && wikt.title && norm(wikt.title) === norm(main))
        ? wikt.title              // Wiktionary-DE kennt das Wort: dessen Schreibweise gilt
        : await frLemma(main);    // sonst im franzoesischen Wiktionary nachsehen
      if (lemma !== main) { target = lemma; frWord = lemma; }
    }

    const { entry, neu } = await remember({ source: text, target, dir, alts, wikt });
    current = entry;
    status('');
    showResult(entry, neu);
    $('#trInput').value = '';
    await refreshAll();
  } catch (err) {
    status(err.message || 'Unbekannter Fehler.', true);
    if (!navigator.onLine) status('Keine Internetverbindung — neue Übersetzungen brauchen Netz. Dein Wörterbuch bleibt nutzbar.', true);
  } finally {
    $('#trGo').disabled = false;
  }
}

function showResult(e, neu) {
  $('#trResult').hidden = false;
  $('#resSource').textContent = e.source + (e.lookups > 1 ? `  ·  ${e.lookups}× nachgeschlagen` : '');
  $('#resTarget').textContent = e.target;
  const sv = $('#resSaved');
  sv.hidden = false;
  sv.textContent = neu ? 'gespeichert' : 'schon im Wörterbuch';

  // Wiktionary-Block
  const meta = $('#resMeta');
  meta.innerHTML = '';
  const w = e.wikt;
  if (w) {
    const add = (dt, dd) => { if (dd) meta.insertAdjacentHTML('beforeend', `<dt>${esc(dt)}</dt><dd>${esc(dd)}</dd>`); };
    const GEN = { m: 'männlich (le)', f: 'weiblich (la)', n: 'neutrum', mf: 'männlich/weiblich', fm: 'männlich/weiblich' };
    add('Wortart', [w.pos, w.genus ? GEN[w.genus] : ''].filter(Boolean).join(', '));
    add('Aussprache', w.ipa ? '[' + w.ipa + ']' : '');
    add('Plural', w.plural);
    if (w.meanings && w.meanings.length) add('Bedeutung', w.meanings.join(' · '));
    if (w.synonyms && w.synonyms.length) add('Synonyme', w.synonyms.join(', '));
    (w.examples || []).forEach(x => {
      meta.insertAdjacentHTML('beforeend',
        `<dd class="ex"><b>${esc(x.fr)}</b>${x.de ? esc(x.de) : ''}</dd>`);
    });
  }
  meta.hidden = !meta.children.length;

  // Alternativen
  const chips = $('#resAltChips');
  chips.innerHTML = '';
  (e.alts || []).filter(a => norm(a) !== norm(e.target)).slice(0, 5).forEach(a => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = a;
    b.onclick = async () => {
      current.alts = Array.from(new Set([current.target, ...(current.alts || [])])).filter(x => norm(x) !== norm(a));
      current.target = a;
      await saveEntry(current);
      showResult(current, false);
      toast('Als Hauptübersetzung übernommen');
      refreshAll();
    };
    chips.appendChild(b);
  });
  $('#resAlts').hidden = !chips.children.length;

  $('#resContext').value = e.context || '';
  $('#resNotes').value = e.notes || '';
}

const saveField = (field, el) => async () => {
  if (!current) return;
  current[field] = el.value;
  await saveEntry(current);
  renderDict();
};

/* ============================================================
   6. Ansicht: Wörterbuch
   ============================================================ */
let dictFilter = 'all';

async function renderDict() {
  const q = norm($('#dictSearch').value);
  const sort = $('#dictSort').value;
  let list = await allEntries();

  if (dictFilter !== 'all') list = list.filter(e => e.dir === dictFilter);
  if (q) list = list.filter(e =>
    norm(e.source).includes(q) || norm(e.target).includes(q) ||
    norm(e.notes).includes(q) || norm(e.context).includes(q) ||
    (e.alts || []).some(a => norm(a).includes(q)));

  const cmp = {
    new:   (a, b) => b.created - a.created,
    old:   (a, b) => a.created - b.created,
    often: (a, b) => (b.lookups || 1) - (a.lookups || 1) || b.created - a.created,
    az:    (a, b) => frSide(a).localeCompare(frSide(b), 'fr'),
    open:  (a, b) => (a.learned - b.learned) || (a.box - b.box) || b.created - a.created,
  }[sort];
  list.sort(cmp);

  const box = $('#dictList');
  if (!list.length) {
    box.innerHTML = `<div class="empty">${q || dictFilter !== 'all'
      ? 'Nichts gefunden.'
      : 'Noch leer. Jedes Wort, das du übersetzt, landet automatisch hier.'}</div>`;
    $('#dictStats').textContent = '';
    return;
  }

  box.innerHTML = list.map(e => {
    const w = e.wikt || {};
    const sub = [
      e.dir === 'fr-de' ? 'FR→DE' : 'DE→FR',
      w.genus ? ({ m: 'le', f: 'la', mf: 'le/la', fm: 'le/la', n: '' })[w.genus] : '',
      w.ipa ? '[' + w.ipa + ']' : '',
      e.lookups > 1 ? e.lookups + '×' : '',
      datum(e.created),
      e.learned ? 'gelernt' : 'Box ' + e.box,
    ].filter(Boolean).join(' · ');
    return `<article class="item ${e.learned ? 'done' : ''}" data-id="${e.id}">
      <div class="item-top">
        <span class="item-fr">${esc(frSide(e))}</span>
        <span class="item-de">${esc(deSide(e))}</span>
      </div>
      <p class="item-sub">${esc(sub)}</p>
      ${e.notes ? `<p class="item-note">${esc(e.notes)}</p>` : ''}
      ${e.context ? `<p class="item-note">${esc(e.context)}</p>` : ''}
      <div class="item-acts">
        <button type="button" class="mini ${e.learned ? 'on' : ''}" data-act="learned">${e.learned ? 'gelernt ✓' : 'gelernt'}</button>
        <button type="button" class="mini" data-act="edit">bearbeiten</button>
        <button type="button" class="mini" data-act="del">löschen</button>
      </div>
    </article>`;
  }).join('');

  const total = (await allEntries()).length;
  const gel = list.filter(e => e.learned).length;
  $('#dictStats').textContent = `${list.length} von ${total} Einträgen${gel ? ` · ${gel} als gelernt markiert` : ''}`;
}

async function dictClick(ev) {
  const btn = ev.target.closest('.mini');
  if (!btn) return;
  const id = Number(btn.closest('.item').dataset.id);
  const e = (await allEntries()).find(x => x.id === id);
  if (!e) return;

  if (btn.dataset.act === 'learned') {
    e.learned = !e.learned;
    if (e.learned) e.box = 5;
    await saveEntry(e); renderDict(); refreshCounts();
  }
  if (btn.dataset.act === 'del') {
    if (!confirm(`„${frSide(e)}“ wirklich löschen?`)) return;
    await dropEntry(id); toast('Gelöscht'); renderDict(); refreshCounts();
  }
  if (btn.dataset.act === 'edit') {
    const t = prompt('Übersetzung von „' + e.source + '“:', e.target);
    if (t === null) return;
    if (t.trim()) e.target = t.trim();
    const n = prompt('Eigene Notiz:', e.notes || '');
    if (n !== null) e.notes = n.trim();
    await saveEntry(e); toast('Geändert'); renderDict();
  }
}

/* ============================================================
   7. Ansicht: Üben (Leitner, 5 Fächer)
   ============================================================ */
const INTERVAL = [0, 0, 2, 5, 12, 30];            // Tage je Box 1–5
const isDue = e => !e.learned && (e.lastReview === null || Date.now() - e.lastReview >= INTERVAL[e.box] * DAY);

let queue = [], shown = null, revealed = false;

async function startPractice() {
  queue = (await allEntries()).filter(isDue).sort(() => Math.random() - 0.5);
  nextCard();
}

function nextCard() {
  const empty = $('#practiceEmpty'), box = $('#practiceBox');
  if (!queue.length) {
    box.hidden = true; empty.hidden = false;
    empty.innerHTML = 'Für heute nichts fällig.<br><br>Neue Wörter erscheinen hier, sobald du sie übersetzt hast — Wiederholungen nach 2, 5, 12 und 30 Tagen.';
    return;
  }
  empty.hidden = true; box.hidden = false;
  shown = queue[0]; revealed = false;
  $('#quizPrompt').textContent = frSide(shown);
  $('#quizAnswer').textContent = deSide(shown);
  const w = shown.wikt || {};
  const extra = [w.genus ? ({ m: 'le', f: 'la', mf: 'le/la', fm: 'le/la', n: '' })[w.genus] : '',
                 w.ipa ? '[' + w.ipa + ']' : '',
                 (shown.alts || []).slice(0, 2).join(', ')].filter(Boolean).join('  ·  ');
  $('#quizExtra').textContent = extra;
  $('#quizExtra').hidden = !extra;
  $('#quizAnswer').hidden = true;
  $('#quizExtra').hidden = true;
  $('#quizReveal').hidden = false;
  $('#quizGrade').hidden = true;
  $('#practiceStats').textContent = `${queue.length} fällig · Box ${shown.box} von 5`;
}

function reveal() {
  revealed = true;
  $('#quizAnswer').hidden = false;
  $('#quizExtra').hidden = !$('#quizExtra').textContent;
  $('#quizReveal').hidden = true;
  $('#quizGrade').hidden = false;
}

async function grade(ok) {
  if (!shown) return;
  shown.box = ok ? Math.min(5, shown.box + 1) : 1;
  shown.lastReview = Date.now();
  if (ok && shown.box === 5) shown.learned = true;
  await saveEntry(shown);
  queue.shift();
  if (!ok) queue.push(shown);           // falsch → noch mal in dieser Runde
  nextCard();
  refreshCounts();
}

/* ============================================================
   8. Export / Import
   ============================================================ */
function download(name, text, mime) {
  const blob = new Blob(['﻿', text], { type: mime + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const COLS = ['Französisch', 'Deutsch', 'Richtung', 'Wortart', 'Genus', 'Plural', 'IPA',
              'Alternativen', 'Kontext', 'Notiz', 'Abfragen', 'Box', 'Gelernt', 'Angelegt'];

async function exportCsv() {
  const q = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const rows = [COLS.join(';')];
  for (const e of (await allEntries()).sort((a, b) => a.created - b.created)) {
    const w = e.wikt || {};
    rows.push([frSide(e), deSide(e), e.dir, w.pos || '', w.genus || '', w.plural || '', w.ipa || '',
               (e.alts || []).join(' | '), e.context || '', e.notes || '', e.lookups || 1, e.box,
               e.learned ? 'ja' : 'nein', new Date(e.created).toISOString().slice(0, 10)].map(q).join(';'));
  }
  download(`woerterbuch-${new Date().toISOString().slice(0, 10)}.csv`, rows.join('\r\n'), 'text/csv');
  toast(rows.length - 1 + ' Einträge exportiert');
}

async function exportAnki() {
  const lines = [];
  for (const e of (await allEntries()).sort((a, b) => a.created - b.created)) {
    const w = e.wikt || {};
    const front = [frSide(e), w.genus ? '(' + ({ m: 'le', f: 'la', mf: 'le/la', fm: 'le/la', n: '' })[w.genus] + ')' : '', w.ipa ? '[' + w.ipa + ']' : '']
      .filter(Boolean).join(' ');
    const back = [deSide(e), (e.alts || []).length ? 'auch: ' + e.alts.slice(0, 3).join(', ') : '',
                  e.notes || '', (w.examples || []).map(x => x.fr + (x.de ? ' — ' + x.de : '')).join('<br>')]
      .filter(Boolean).join('<br>');
    const clean = s => String(s).replace(/[\t\r\n]+/g, ' ').trim();
    lines.push(clean(front) + '\t' + clean(back) + '\tfranzösisch ' + e.dir);
  }
  download(`anki-franzoesisch-${new Date().toISOString().slice(0, 10)}.txt`, lines.join('\n'), 'text/plain');
  toast(lines.length + ' Karten — in Anki über „Datei → Importieren“');
}

async function exportJson() {
  const data = { app: 'franz-woerterbuch', version: 1, exported: new Date().toISOString(), entries: await allEntries() };
  download(`backup-woerterbuch-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 1), 'application/json');
  toast('Vollbackup gespeichert');
}

function splitCsv(text) {
  const delim = (() => {
    const l = text.split(/\r?\n/)[0] || '';
    const c = { ';': 0, ',': 0, '\t': 0 };
    for (const ch of l) if (ch in c) c[ch]++;
    return Object.keys(c).sort((a, b) => c[b] - c[a])[0];
  })();
  const rows = []; let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}

async function importFile(file) {
  const text = (await file.text()).replace(/^﻿/, '');
  let neu = 0, dop = 0;

  const put = async obj => {
    const key = obj.dir + '::' + norm(obj.source);
    if (await byKey(key)) { dop++; return; }
    await saveEntry(Object.assign({
      key, alts: [], wikt: null, context: '', notes: '',
      created: Date.now(), lastSeen: Date.now(), lookups: 1,
      box: 1, lastReview: null, learned: false,
    }, obj, { key }));
    neu++;
  };

  if (/^\s*[{[]/.test(text)) {                                  // JSON-Backup
    const d = JSON.parse(text);
    const list = Array.isArray(d) ? d : (d.entries || []);
    for (const e of list) {
      if (!e || !e.source || !e.dir) continue;
      const { id, ...rest } = e;
      await put(rest);
    }
  } else {                                                      // CSV
    const rows = splitCsv(text);
    if (!rows.length) throw new Error('Die Datei enthält keine Zeilen.');
    const head = rows[0].map(h => h.trim().toLowerCase());
    const ix = n => head.findIndex(h => h.startsWith(n));
    let iFr = ix('franz'), iDe = ix('deutsch'), iDir = ix('richtung');
    if (iFr < 0 || iDe < 0) { iFr = 0; iDe = 1; }               // Kopfzeile unbekannt → erste zwei Spalten
    const start = (iFr === 0 && iDe === 1 && ix('franz') < 0) ? 0 : 1;
    for (const r of rows.slice(start)) {
      const fr = (r[iFr] || '').trim(), de = (r[iDe] || '').trim();
      if (!fr || !de) continue;
      const dir = (iDir >= 0 && /fr-de/.test(r[iDir] || '')) ? 'fr-de' : 'de-fr';
      const o = dir === 'fr-de' ? { source: fr, target: de } : { source: de, target: fr };
      const iN = ix('notiz'), iK = ix('kontext');
      await put(Object.assign({ dir }, o, {
        notes: iN >= 0 ? (r[iN] || '').trim() : '',
        context: iK >= 0 ? (r[iK] || '').trim() : '',
      }));
    }
  }
  return { neu, dop };
}

/* ============================================================
   9. Oberfläche verdrahten
   ============================================================ */
async function refreshCounts() {
  const all = await allEntries();
  $('#headCount').textContent = all.length ? all.length + (all.length === 1 ? ' Eintrag' : ' Einträge') : '';
  const due = all.filter(isDue).length;
  const b = $('#dueBadge');
  b.hidden = !due; b.textContent = due > 99 ? '99+' : due;
}

async function renderRecent() {
  const all = (await allEntries()).sort((a, b) => b.lastSeen - a.lastSeen).slice(0, 5);
  $('#recentLabel').hidden = !all.length;
  $('#recentList').innerHTML = all.map(e => `<article class="item">
      <div class="item-top">
        <span class="item-fr">${esc(frSide(e))}</span>
        <span class="item-de">${esc(deSide(e))}</span>
      </div></article>`).join('');
}

async function refreshAll() { await refreshCounts(); await renderRecent(); await renderDict(); }

function showView(name) {
  $$('.view').forEach(v => v.classList.toggle('is-on', v.id === 'view-' + name));
  $$('.tab').forEach(t => t.classList.toggle('is-on', t.dataset.view === name));
  window.scrollTo({ top: 0 });
  if (name === 'practice') startPractice();
  if (name === 'dict') renderDict();
}

function init() {
  setDir(S.dir);
  $('#setEmail').value = S.email;
  $('#setWikt').checked = S.wikt;

  $('#dirSwitch').addEventListener('click', e => {
    const b = e.target.closest('.dir-btn'); if (b) setDir(b.dataset.dir);
  });
  $('#trForm').addEventListener('submit', doTranslate);
  $('#trInput').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doTranslate(); }
  });
  $('#resContext').addEventListener('change', saveField('context', $('#resContext')));
  $('#resNotes').addEventListener('change', saveField('notes', $('#resNotes')));

  $('#tabs').addEventListener('click', e => {
    const t = e.target.closest('.tab'); if (t) showView(t.dataset.view);
  });

  $('#dictSearch').addEventListener('input', renderDict);
  $('#dictSort').addEventListener('change', renderDict);
  $('#dictList').addEventListener('click', dictClick);
  $('#dictFilters').addEventListener('click', e => {
    const p = e.target.closest('.pill'); if (!p) return;
    dictFilter = p.dataset.filter;
    $$('.pill').forEach(x => x.classList.toggle('is-on', x === p));
    renderDict();
  });

  $('#quizReveal').addEventListener('click', reveal);
  $('#quizGrade').addEventListener('click', e => {
    const b = e.target.closest('[data-grade]'); if (b) grade(b.dataset.grade === '1');
  });
  document.addEventListener('keydown', e => {
    if (!$('#view-practice').classList.contains('is-on') || $('#practiceBox').hidden) return;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); revealed ? grade(true) : reveal(); }
    if (revealed && (e.key === '1' || e.key === 'ArrowLeft')) grade(false);
    if (revealed && (e.key === '2' || e.key === 'ArrowRight')) grade(true);
  });

  $('#expCsv').addEventListener('click', exportCsv);
  $('#expAnki').addEventListener('click', exportAnki);
  $('#expJson').addEventListener('click', exportJson);
  $('#impFile').addEventListener('change', async ev => {
    const f = ev.target.files[0]; if (!f) return;
    const note = $('#impNote');
    try {
      const { neu, dop } = await importFile(f);
      note.hidden = false;
      note.textContent = `${neu} neue Einträge übernommen${dop ? `, ${dop} waren schon vorhanden` : ''}.`;
      toast(neu + ' importiert');
      refreshAll();
    } catch (err) {
      note.hidden = false;
      note.textContent = 'Import fehlgeschlagen: ' + err.message;
    }
    ev.target.value = '';
  });
  $('#setEmail').addEventListener('change', e => { S.email = e.target.value.trim(); toast('Gespeichert'); });
  $('#setWikt').addEventListener('change', e => { S.wikt = e.target.checked; });
  $('#wipe').addEventListener('click', async () => {
    if (!confirm('Wirklich alle Einträge auf diesem Gerät löschen? Das lässt sich nicht rückgängig machen.')) return;
    await clearAll(); toast('Wörterbuch geleert'); refreshAll();
  });

  refreshAll();

  if ('serviceWorker' in navigator && location.protocol === 'https:')
    navigator.serviceWorker.register('sw.js').catch(() => {});
}

document.addEventListener('DOMContentLoaded', init);
