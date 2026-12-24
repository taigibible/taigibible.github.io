'use strict';
/* 台語巴克禮聖經 — 主程式 */

const FHL = 'https://bible.fhl.net/json/qb.php';
const TTS = 'https://hapsing.ithuan.tw/bangtsam?taibun=';
const VERS = { hl: 'bklhl', cl: 'bklcl' };
// 真人朗讀錄音（何女士朗讀，信望愛資訊中心，FDL 授權）
const REAL_BASE = { ot: 'https://scottman58.github.io/taigi-bible-audio-ot/', nt: 'https://scottman58.github.io/taigi-bible-audio-nt/' };
const REAL_CACHE = 'real-audio-v1';
const realPath = (b, c) => `${String(b + 1).padStart(2, '0')}/${String(c).padStart(3, '0')}`;
const realUrl = (b, c, ext) => REAL_BASE[b < 39 ? 'ot' : 'nt'] + realPath(b, c) + ext;
const $ = (sel, el = document) => el.querySelector(sel);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- 本機儲存（失敗也不影響使用） ---------- */
const APP_VER = 'v1.027';  // 版本編號：v1.XXX，遇到 13 跳過
const store = {
  get(k, d) { try { const v = localStorage.getItem('tb:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('tb:' + k, JSON.stringify(v)); } catch (e) { } }
};
const settings = Object.assign({ script: 'hl', fs: 19, theme: 'auto', voice: 'real' }, store.get('settings', {}));
function saveSettings() { store.set('settings', settings); applySettings(); }
function applySettings() {
  document.documentElement.style.setProperty('--fs', settings.fs + 'px');
  if (settings.theme === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', settings.theme);
}
applySettings();

/* ---------- IndexedDB：存已下載的章 ---------- */
let dbP = null;
function db() {
  if (!dbP) dbP = new Promise((res) => {
    try {
      const r = indexedDB.open('taigi-bible', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('ch');
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch (e) { res(null); }
  });
  return dbP;
}
async function idbGet(key) {
  const d = await db(); if (!d) return undefined;
  return new Promise(res => { try { const q = d.transaction('ch').objectStore('ch').get(key); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); } catch (e) { res(undefined); } });
}
async function idbPut(key, val) {
  const d = await db(); if (!d) return;
  return new Promise(res => { try { const t = d.transaction('ch', 'readwrite'); t.objectStore('ch').put(val, key); t.oncomplete = () => res(); t.onerror = () => res(); } catch (e) { res(); } });
}
async function idbKeys() {
  const d = await db(); if (!d) return [];
  return new Promise(res => { try { const q = d.transaction('ch').objectStore('ch').getAllKeys(); q.onsuccess = () => res(q.result); q.onerror = () => res([]); } catch (e) { res([]); } });
}

/* ---------- 取經文 ---------- */
// 信望愛的漢羅資料在詩句換行處夾有網頁換行碼「<br/>」和全形空白縮排，顯示前拿掉
const cleanVerse = t => String(t || '')
  .replace(/(.?)<br\s*\/?>[\s\u3000]*(.?)/gi, (m, a, b) => a + (/[A-Za-z\u00C0-\u024F\u0300-\u036f\u0358\u207f]/.test(a) && /[A-Za-z\u00C0-\u024F]/.test(b) ? ' ' : '') + b)
  .replace(/<\/?[a-z][^>]*>/gi, '');
const memCache = new Map();
async function getChapter(script, b, c) {
  const key = `${script}:${b}:${c}`;
  if (memCache.has(key)) return memCache.get(key);
  let data = await idbGet(key);
  if (!data) {
    const url = `${FHL}?chineses=${encodeURIComponent(BOOKS[b][0])}&chap=${c}&version=${VERS[script]}&gb=0&strong=0`;
    let j;
    try { j = await (await fetch(url)).json(); }
    catch (e) { throw new Error(navigator.onLine ? '無法連到信望愛經文網站，請稍後再試。' : '這一章還沒下載過，需要網路才能讀取。'); }
    if (!j.record || !j.record.length) throw new Error('信望愛沒有回傳這一章的經文。');
    data = j.record.map(r => [Number(r.sec), String(r.bible_text || '').trim()]);
    await idbPut(key, data);
  }
  data = data.map(([v, t]) => [v, cleanVerse(t)]);
  memCache.set(key, data);
  return data;
}

/* ---------- 書卷、經節解析 ---------- */
const abbrIndex = new Map();
BOOKS.forEach(([ab, full], i) => { abbrIndex.set(ab, i); abbrIndex.set(full, i); });
// 常見別寫
[['約壹', 62], ['約貳', 63], ['約參', 64], ['啓', 65], ['啟示', 65], ['詩篇', 18]].forEach(([k, i]) => abbrIndex.set(k, i));

function findBook(s) {
  s = s.trim();
  if (abbrIndex.has(s)) return abbrIndex.get(s);
  return -1;
}
// 解析「提後 3:14-4:5」「約3:16」「詩 23」「提後 3:14~16」
function parseRef(input) {
  let s = (input || '').trim().replace(/[：﹕]/g, ':').replace(/[～〜~－—–]/g, '-').replace(/\s+/g, ' ');
  if (!s) return { err: '請輸入經節，例如：約 3:16' };
  const m = s.match(/^(.+?)\s*(\d+)(?::(\d+))?(?:\s*-\s*(\d+)(?::(\d+))?)?$/);
  if (!m) return { err: '看不懂這個經節格式，例：約 3:16 或 提後 3:14-4:5' };
  const b = findBook(m[1].replace(/\s/g, ''));
  if (b < 0) return { err: `找不到書卷「${m[1].trim()}」，請用和合本縮寫，例如：創、約、提後。` };
  const c1 = +m[2], v1 = m[3] ? +m[3] : null;
  let c2 = c1, v2 = null;
  if (m[4]) {
    if (m[5]) { c2 = +m[4]; v2 = +m[5]; }
    else if (v1 != null) { v2 = +m[4]; }
    else { c2 = +m[4]; }
  }
  const [ab, full, n] = BOOKS[b];
  for (const c of [c1, c2]) if (c < 1 || c > n) return { err: `${full}只有 ${n} 章。` };
  if (c2 < c1 || (c2 === c1 && v1 != null && v2 != null && v2 < v1)) return { err: '範圍的結尾在開頭之前，請檢查。' };
  return { b, c1, v1, c2, v2, isRange: !!m[4] };
}
const refLabel = (b, c, v) => `${BOOKS[b][0]} ${c}${v ? ':' + v : ''}`;

/* ---------- 小提示 ---------- */
let toastT;
function toast(msg, ms = 3500) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms);
}

/* ---------- 真人錄音的每節時間表 ---------- */
// 空白節、或整節只是註記「(Ha̍p-pēng tī téng-chat)＝併在上一節」「(Ū ê pán-pún…)＝有的抄本有這節」→ 不朗讀
const isNoteVerse = t => !t || !t.trim() || /^\s*[\(（]\s*(hap peng|u e pan pun)/.test(foldText(t));
const timingMem = new Map();
async function getTimings(b, c) {
  const key = `tm:${b}:${c}`;
  if (timingMem.has(key)) return timingMem.get(key);
  let raw = await idbGet(key);
  if (!raw) {
    try {
      const r = await fetch(realUrl(b, c, '.json'));
      if (!r.ok) throw new Error(r.status);
      raw = await r.json();
      await idbPut(key, raw);
    } catch (e) { timingMem.set(key, null); setTimeout(() => timingMem.delete(key), 60000); return null; }
  }
  const m = new Map();
  for (const [v, st, en] of raw.verses || []) if (st != null && en != null && en > st) m.set(v, { start: st, end: en });
  // 註記節沒有被唸出來：拿掉它，並把它的時間併回上一節，避免上一節被切掉
  try {
    const ch = await getChapter('cl', b, c);
    for (const [v, t] of ch) {
      if (!isNoteVerse(t) || !m.has(v)) continue;
      const note = m.get(v); m.delete(v);
      const prev = [...m.keys()].filter(k => k < v).pop();
      if (prev != null) m.get(prev).end = Math.max(m.get(prev).end, note.end);
    }
  } catch (e) { }
  timingMem.set(key, m);
  return m;
}
const realAudio = new Audio();
realAudio.preload = 'auto';

/* ---------- 語音播放器 ---------- */
const audioCache = new Map(); // 本次開啟期間已載入的語音
const player = {
  queue: [], idx: 0, audio: null, paused: false, active: false, token: 0, watch: 0, segEnd: 0, realFailed: new Set(),
  chapters: [], chIdx: 0, chTotal: 0,
  async start(items, label, chapters) {
    this.stop(true);
    this.orig = { items: items.slice(), chapters: (chapters || []).slice() };  // 整段循環時從頭再播
    this.chapters = chapters || []; this.chIdx = 0; this.chTotal = this.chapters.length;
    if (!items.length && !this.chapters.length) return;
    this.queue = items; this.idx = 0; this.active = true; this.paused = false; this.label = label;
    $('#player').hidden = false;
    if (!items.length) { if (!(await this.loadNextChapter())) return; }
    this.playCurrent();
  },
  // 長時間播放（整卷、整本）：一章一章載入
  async loadNextChapter() {
    const tk = this.token;
    while (this.chIdx < this.chapters.length) {
      const [b, c, from, to] = this.chapters[this.chIdx++];
      try {
        const ch = await getChapter('cl', b, c);
        if (tk !== this.token) return false;
        const vs = ch.filter(([v, t]) => !isNoteVerse(t) && (from == null || v >= from) && (to == null || v <= to));
        if (vs.length) { this.queue = vs.map(([v]) => ({ b, c, v })); this.idx = 0; return true; }
      } catch (e) { if (tk === this.token) { toast(e.message); this.stop(); } return false; }
    }
    this.stop(); return false;
  },
  async playCurrent() {
    const tk = ++this.token;
    const it = this.queue[this.idx];
    if (!it) { this.stop(); return; }
    updatePlayerUI(this.paused ? '已暫停' : '載入語音中…');
    markPlaying(it);
    let text;
    try {
      const ch = await getChapter('cl', it.b, it.c);
      const row = ch.find(r => r[0] === it.v);
      text = row ? row[1] : '';
    } catch (e) { if (tk === this.token) { toast(e.message); this.stop(); } return; }
    if (tk !== this.token) return;
    if (isNoteVerse(text)) { if (this.queue.length === 1) { toast('這一節是註記（或併在上一節），沒有單獨的朗讀。'); this.stop(); } else this.next(); return; }
    if (settings.voice !== 'ai' && !this.realFailed.has(`${it.b}:${it.c}`)) {
      const tm = await getTimings(it.b, it.c);
      if (tk !== this.token) return;
      const seg = tm && tm.get(it.v);
      if (seg) { this.playReal(it, seg, tm, tk); return; }
    }
    if (!text) { this.next(); return; }
    if (this.audio === realAudio) { try { realAudio.pause(); } catch (e) { } }
    const a = getAudio(text);
    this.audio = a;
    a.onended = () => { if (tk === this.token) this.next(); };
    a.onerror = () => {
      if (tk !== this.token) return;
      audioCache.delete(text);
      toast(navigator.onLine ? '台語語音服務暫時無法使用，請稍後再試。' : '需要網路才能播放這一節的語音。');
      this.stop();
    };
    a.onplaying = () => { if (tk === this.token) updatePlayerUI('朗讀中'); };
    try { a.currentTime = 0; } catch (e) { }
    if (!this.paused) a.play().catch(err => { if (tk === this.token && err.name !== 'AbortError') { updatePlayerUI('請按 ▶ 開始播放'); this.paused = true; setPauseIcon(true); } });
    // 預先載入下一節
    const nx = this.queue[this.idx + 1];
    if (!nx && this.chIdx < this.chapters.length) { const [nb, nc] = this.chapters[this.chIdx]; getChapter('cl', nb, nc).catch(() => { }); }
    if (nx) getChapter('cl', nx.b, nx.c).then(ch => { const r = ch.find(x => x[0] === nx.v); if (r && r[1]) getAudio(r[1]); }).catch(() => { });
  },
  playReal(it, seg, tm, tk) {
    const a = realAudio, url = realUrl(it.b, it.c, '.m4a');
    if (this.audio && this.audio !== a) { try { this.audio.pause(); } catch (e) { } }
    this.audio = a;
    const same = a.src === url;
    const contiguous = same && !a.paused && Math.abs(a.currentTime - seg.start) < 0.8;
    if (!same) a.src = url;
    this.segEnd = seg.end;
    a.onended = () => { if (tk === this.token) this.finishReal(tk); };
    a.onerror = () => {
      if (tk !== this.token) return;
      this.realFailed.add(`${it.b}:${it.c}`);  // 錄音讀不到 → 這一章改用 AI 語音
      this.playCurrent();
    };
    a.onplaying = () => { if (tk === this.token) updatePlayerUI('朗讀中（真人）'); };
    if (!contiguous) {
      const seek = () => { try { a.currentTime = seg.start; } catch (e) { } };
      if (a.readyState >= 1) seek(); else a.addEventListener('loadedmetadata', seek, { once: true });
    }
    if (!this.paused) a.play().catch(err => { if (tk === this.token && err.name !== 'AbortError') { updatePlayerUI('請按 ▶ 開始播放'); this.paused = true; setPauseIcon(true); } });
    clearInterval(this.watch);
    this.watch = setInterval(() => {
      if (tk !== this.token) { clearInterval(this.watch); return; }
      if (a.readyState < 1 || a.seeking || a.currentTime < this.segEnd - 0.03) return;
      // 下一節在同一章、緊接著 → 不停頓，直接接著唸
      const nx = this.queue[this.idx + 1];
      const ns = nx && nx.b === it.b && nx.c === it.c ? tm.get(nx.v) : null;
      if (loopMode !== 'one' && ns && ns.start - this.segEnd < 1.0 && ns.start >= this.segEnd - 1.0) {
        this.idx++; this.segEnd = ns.end; markPlaying(nx); updatePlayerUI(this.paused ? '已暫停' : '朗讀中（真人）');
        it = nx;
        return;
      }
      this.finishReal(tk);
    }, 40);
    // 預先載入下一章的時間表
    if (this.idx + 1 >= this.queue.length && this.chIdx < this.chapters.length) {
      const [nb, nc] = this.chapters[this.chIdx]; getChapter('cl', nb, nc).catch(() => { }); getTimings(nb, nc);
    }
  },
  finishReal(tk) {
    if (tk !== this.token) return;
    clearInterval(this.watch);
    const nx = this.queue[this.idx + 1];
    const cur = this.queue[this.idx];
    const atEnd = !nx && this.chIdx >= this.chapters.length;
    if (loopMode === 'one' || atEnd || !(nx && cur && nx.b === cur.b && nx.c === cur.c)) { try { realAudio.pause(); } catch (e) { } }
    this.next();
  },
  async next() {
    if (loopMode === 'one') return this.later(600, () => this.playCurrent());   // 單節循環：同一節再念一次
    this.idx++;
    if (this.idx < this.queue.length) return this.playCurrent();
    if (this.chIdx < this.chapters.length) { if (await this.loadNextChapter()) this.playCurrent(); return; }
    if (loopMode === 'all') return this.later(1000, () => this.restart());        // 整段循環：回到開頭
    this.stop();
  },
  later(ms, fn) {
    const tk = ++this.token;
    setTimeout(() => { if (tk === this.token && this.active) fn(); }, ms);
  },
  async restart() {
    const o = this.orig || { items: [], chapters: [] };
    this.chapters = o.chapters.slice(); this.chIdx = 0;
    this.queue = o.items.slice(); this.idx = 0;
    if (!this.queue.length && !(await this.loadNextChapter())) return;
    this.playCurrent();
  },
  togglePause() {
    if (!this.active) return;
    this.paused = !this.paused;
    setPauseIcon(this.paused);
    if (this.audio) { if (this.paused) this.audio.pause(); else this.audio.play().catch(() => { }); }
    updatePlayerUI(this.paused ? '已暫停' : '朗讀中');
  },
  // ⏮ / ⏭：上一節、下一節（範圍播放時才有）
  async skip(d) {
    if (!this.active) return;
    this.token++; clearInterval(this.watch);
    if (this.audio) { try { this.audio.pause(); } catch (e) { } }
    if (d > 0) {
      if (this.idx + 1 < this.queue.length) this.idx++;
      else if (this.chIdx < this.chapters.length) { if (!(await this.loadNextChapter())) return; }
      else if (loopMode === 'all') { await this.restart(); if (this.paused) updatePlayerUI('已暫停'); return; }
      else { this.stop(); return; }
    } else {
      if (this.idx > 0) this.idx--;
      else if (this.chIdx >= 2) {
        this.chIdx -= 2;
        if (!(await this.loadNextChapter())) return;
        this.idx = this.queue.length - 1;
      }
    }
    await this.playCurrent();
    if (this.paused) updatePlayerUI('已暫停');
  },
  stop(silent) {
    this.token++;
    clearInterval(this.watch);
    if (this.audio) { try { this.audio.pause(); } catch (e) { } this.audio.onended = this.audio.onerror = this.audio.onplaying = null; }
    this.audio = null; this.active = false; this.queue = []; this.paused = false; this.chapters = []; this.chIdx = this.chTotal = 0;
    setPauseIcon(false);
    if (!silent) $('#player').hidden = true;
    markPlaying(null);
  },
  current() { return this.active ? this.queue[this.idx] : null; }
};
function getAudio(text) {
  let a = audioCache.get(text);
  if (!a) {
    a = new Audio(TTS + encodeURIComponent(pojToTL(text)));
    a.preload = 'auto';
    audioCache.set(text, a);
    if (audioCache.size > 60) { const k = audioCache.keys().next().value; audioCache.delete(k); }
  }
  return a;
}
function updatePlayerUI(status) {
  const it = player.current();
  if (!it) return;
  const total = player.queue.length;
  const long = player.chTotal > 1;
  $('#playerLabel').textContent = refLabel(it.b, it.c, it.v);
  // 整卷／全本播放：只放「節進度 · 章進度」兩組數字，窄手機也放得下
  $('#playerStatus').textContent = long ? `${player.idx + 1}/${total} · ${player.chIdx}/${player.chTotal}${player.paused ? ' · 已暫停' : ''}`
    : [total > 1 ? `${player.idx + 1}/${total}` : '', status || ''].filter(Boolean).join(' · ');
  $('#playerPrev').hidden = $('#playerNext').hidden = !(total > 1 || long);
}
function markPlaying(it) {
  document.querySelectorAll('.verse.playing').forEach(el => el.classList.remove('playing'));
  document.querySelectorAll('.play.on').forEach(el => { el.classList.remove('on'); el.textContent = '▶'; });
  if (!it) return;
  // 若目前畫面不是這一章，就換過去
  if (currentView.name !== 'chapter') return; // 使用者在別的頁面，就不打擾
  if (currentView.b !== it.b || currentView.c !== it.c) {
    location.hash = `#/c/${it.b}/${it.c}`;
    return; // 畫面換好後 renderChapter 會再標示
  }
  const el = document.getElementById('v' + it.v);
  if (el) {
    el.classList.add('playing');
    const btn = el.querySelector('.play'); if (btn) { btn.classList.add('on'); btn.textContent = '■'; }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}
$('#playerPause').onclick = () => player.togglePause();
// 播放鍵圖示
const ICON = {
  pause: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z" fill="currentColor"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>',
  loop: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z" fill="currentColor"/></svg>',
  loop1: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2zm-4-2V9h-1l-2 1v1h1.5v4z" fill="currentColor"/></svg>'
};
function setPauseIcon(paused) {
  const b = $('#playerPause'); b.innerHTML = paused ? ICON.play : ICON.pause;
  b.setAttribute('aria-label', paused ? '繼續' : '暫停');
}
// 循環：off → all（整段）→ one（單節）
let loopMode = store.get('loop', 'off');
function setLoopUI() {
  const b = $('#playerLoop');
  b.innerHTML = loopMode === 'one' ? ICON.loop1 : ICON.loop;
  b.classList.toggle('on', loopMode !== 'off');
  b.setAttribute('aria-label', loopMode === 'off' ? '循環：關' : loopMode === 'all' ? '循環：整段' : '循環：單節');
}
$('#playerLoop').onclick = () => {
  loopMode = loopMode === 'off' ? 'all' : loopMode === 'all' ? 'one' : 'off';
  store.set('loop', loopMode); setLoopUI();
  toast(loopMode === 'off' ? '不循環' : loopMode === 'all' ? '整段循環' : '單節循環', 1500);
};
setPauseIcon(false); setLoopUI();
$('#playerPrev').onclick = () => player.skip(-1);
$('#playerNext').onclick = () => player.skip(1);
$('#playerStop').onclick = () => player.stop();

async function buildRange(r) {
  const items = [];
  for (let c = r.c1; c <= r.c2; c++) {
    const ch = await getChapter('cl', r.b, c);
    const maxV = ch.length ? ch[ch.length - 1][0] : 0;
    const from = (c === r.c1 && r.v1) ? r.v1 : 1;
    let to = maxV;
    if (c === r.c2 && r.v2 != null) to = r.v2;
    else if (c === r.c2 && !r.isRange && r.v1) to = r.v1; // 單節
    if (from > maxV) throw new Error(`${BOOKS[r.b][0]} ${c} 章只有 ${maxV} 節。`);
    if (to > maxV) throw new Error(`${BOOKS[r.b][0]} ${c} 章只有 ${maxV} 節。`);
    for (const [v, t] of ch) if (v >= from && v <= to && !isNoteVerse(t)) items.push({ b: r.b, c, v });
  }
  return items;
}
async function playRange(text, errEl) {
  const r = parseRef(text);
  if (r.err) { errEl ? (errEl.textContent = r.err) : toast(r.err); return; }
  if (!r.isRange && r.v1 == null) { r.isRange = true; } // 整章
  try {
    const items = await buildRange(r);
    if (errEl) errEl.textContent = '';
    store.set('lastRange', text);
    if (items.length) location.hash = `#/c/${items[0].b}/${items[0].c}`;
    player.start(items, text);
  } catch (e) { errEl ? (errEl.textContent = e.message) : toast(e.message); }
}

function chapterList(fromBook, toBook) {
  const list = [];
  for (let b = fromBook; b < toBook; b++) for (let c = 1; c <= BOOKS[b][2]; c++) list.push([b, c]);
  return list;
}
function playBooks(fromBook, toBook, label) { location.hash = `#/c/${fromBook}/1`; player.start([], label, chapterList(fromBook, toBook)); }

/* 讓讀經頁的書卷列剛好貼在上排標題下面（上排高度會因提示文字而變） */
(() => {
  const tb = document.querySelector('.topbar');
  const set = () => document.documentElement.style.setProperty('--tb', tb.offsetHeight + 'px');
  set();
  if (window.ResizeObserver) new ResizeObserver(set).observe(tb); else window.addEventListener('resize', set);
})();

/* ---------- 上排的漢羅／全羅切換 ---------- */
function drawScriptSeg() {
  document.querySelectorAll('#scriptSeg button').forEach(x => x.classList.toggle('on', x.dataset.s === settings.script));
}
document.querySelectorAll('#scriptSeg button').forEach(btn => btn.onclick = () => {
  if (settings.script === btn.dataset.s) return;
  settings.script = btn.dataset.s; saveSettings(); drawScriptSeg();
  if (currentView.name === 'chapter') {
    const { b, c } = currentView, keep = topVisibleVerse();
    renderChapter(b, c, null).then(() => { if (keep) { const el = document.getElementById('v' + keep); if (el) el.scrollIntoView({ block: 'start' }); } });
  } else route();
});
drawScriptSeg();

/* 首頁書卷格：太長的全名縮小字體，英文只在空格換行、不切斷單字 */
function fitBookNames() {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;left:-9999px';
  document.body.appendChild(probe);
  document.querySelectorAll('.hb .nm, .hb .fz').forEach(el => {
    el.style.fontSize = '';
    const room = el.parentElement.clientWidth - 6;
    const parts = el.classList.contains('nm') ? el.textContent.split(' ') : [el.textContent];
    let f = parseFloat(getComputedStyle(el).fontSize);
    const widest = () => { probe.style.fontSize = f + 'px'; return Math.max(...parts.map(w => { probe.textContent = w; return probe.offsetWidth; })); };
    while (f > 7 && widest() > room) f -= 0.5;
    el.style.fontSize = f + 'px';
  });
  probe.remove();
}
let fitTimer = 0;
window.addEventListener('resize', () => { clearTimeout(fitTimer); fitTimer = setTimeout(() => { if (currentView.name === 'home') fitBookNames(); }, 150); });

/* ---------- 跳到經節（全頁選擇器） ---------- */
async function openJump(cur) {
  const r = await Picker.open({ mode: 'jump', cur });
  if (!r) return;
  const h = `#/c/${r.b}/${r.c}${r.v ? '/' + r.v : ''}`;
  if (location.hash === h) route(); else location.hash = h;
}

/* ---------- 範圍朗讀：起點、迄點 ---------- */
const cmpRef = (a, b) => (a.b - b.b) || (a.c - b.c) || (a.v - b.v);
const refText = r => `${BOOKS[r.b][0]} ${r.c}:${r.v}`;
function rangeLabel(s, e) {
  if (s.b !== e.b) return `${refText(s)}－${refText(e)}`;
  if (s.c !== e.c) return `${refText(s)}-${e.c}:${e.v}`;
  return s.v === e.v ? refText(s) : `${refText(s)}-${e.v}`;
}
function rangeChapters(s, e) {
  const list = [];
  for (let b = s.b; b <= e.b; b++) {
    const c1 = b === s.b ? s.c : 1, c2 = b === e.b ? e.c : BOOKS[b][2];
    for (let c = c1; c <= c2; c++) list.push([b, c, b === s.b && c === s.c ? s.v : null, b === e.b && c === e.c ? e.v : null]);
  }
  return list;
}
function rangeVerseCount(s, e) {
  let n = 0;
  for (const [b, c, from, to] of rangeChapters(s, e)) n += (to ?? BOOK_VC[b][c - 1]) - (from ?? 1) + 1;
  return n;
}
function setupRangeBox() {
  const rg = store.get('range', { s: null, e: null });
  const draw = () => {
    const set = (el, lbl, r) => {
      el.classList.toggle('empty', !r);
      el.innerHTML = `<span class="lbl">${lbl}</span><small>${r ? esc(refText(r)) : '請選擇'}</small>`;
    };
    set($('#rStart'), '起', rg.s); set($('#rEnd'), '迄', rg.e);
    const ok = rg.s && rg.e;
    const btn = $('#rangePlay');
    btn.disabled = !ok;
    btn.textContent = ok ? `▶ 朗讀（共 ${rangeVerseCount(rg.s, rg.e)} 節）` : '▶ 朗讀';
    store.set('range', rg);
  };
  draw();
  $('#rStart').onclick = async () => {
    const r = await Picker.open({ mode: 'start', cur: rg.s });
    if (!r) return;
    rg.s = r;
    const warn = $('#rangeWarn');
    if (rg.e && cmpRef(rg.e, rg.s) < 0) {
      warn.textContent = `起點改到 ${refText(rg.s)}，比原本的迄點 ${refText(rg.e)} 還後面，所以迄點已清除，請重選。`;
      rg.e = null;
    } else if (warn) warn.textContent = '';
    draw();
  };
  $('#rEnd').onclick = async () => {
    if (!rg.s) { toast('請先選起點'); return; }
    const r = await Picker.open({ mode: 'end', min: rg.s, startBook: rg.e ? rg.e.b : rg.s.b, cur: rg.e });
    if (!r) return;
    rg.e = r; $('#rangeWarn').textContent = '';
    draw();
  };
  $('#rangePlay').onclick = () => {
    if (!rg.s || !rg.e) return;
    location.hash = `#/c/${rg.s.b}/${rg.s.c}`;
    player.start([], rangeLabel(rg.s, rg.e), rangeChapters(rg.s, rg.e));
  };
}

/* ---------- 書籤、上次位置 ---------- */
const getBookmarks = () => store.get('bookmarks', []);
const isBookmarked = (b, c, v) => getBookmarks().some(x => x.b === b && x.c === c && x.v === v);
function toggleBookmark(b, c, v) {
  let bm = getBookmarks();
  if (isBookmarked(b, c, v)) { bm = bm.filter(x => !(x.b === b && x.c === c && x.v === v)); toast(`已移除書籤 ${refLabel(b, c, v)}`); }
  else { bm.unshift({ b, c, v, t: Date.now() }); toast(`已加入書籤 ${refLabel(b, c, v)}`); }
  store.set('bookmarks', bm);
  return isBookmarked(b, c, v);
}

/* ---------- 畫面 ---------- */
let currentView = { name: '' };
const view = () => $('#view');

function renderHome() {
  currentView = { name: 'home' };
  const last = store.get('last', null);
  const grid = (from, to) => BOOKS.slice(from, to).map(([ab, full], k) => {
    const i = from + k;
    return `<a href="#/b/${i}" class="hb cat-${BOOK_CAT[i]}"><span class="en">${BOOK_EN[i]}</span><span class="zh">${ab}</span>` +
      `<span class="nm" lang="en">${BOOK_EN_NAME[i]}</span><span class="fz">${full}</span></a>`;
  }).join('');
  view().innerHTML = `
    <div class="box">
      <button class="btn wide" id="jumpBtn" type="button">跳到經節 ›</button>
    </div>
    <div class="box">
      <div class="muted" style="font-size:14px;margin-bottom:6px">範圍朗讀（可跨章、跨卷）</div>
      <div class="pick">
        <button class="pickbtn" id="rStart" type="button"></button>
        <button class="pickbtn" id="rEnd" type="button"></button>
      </div>
      <div id="rangeWarn" class="err" style="margin:0 0 8px"></div>
      <button class="btn wide" id="rangePlay" type="button"></button>
    </div>
    <div class="box">
      <div class="muted" style="font-size:14px;margin-bottom:6px">連續播放</div>
      <div class="row">
        <button class="btn ghost" type="button" data-play="all">▶ 整本聖經</button>
        <button class="btn ghost" type="button" data-play="ot">▶ 舊約</button>
        <button class="btn ghost" type="button" data-play="nt">▶ 新約</button>
      </div>
      <div class="muted" style="font-size:13px;margin-top:6px">要播某一卷：點書卷後按「▶ 播放整卷」。</div>
    </div>
    ${last ? `<p><a href="#/c/${last.b}/${last.c}">繼續閱讀：${esc(refLabel(last.b, last.c))}｜${esc(BOOKS[last.b][1])}</a></p>` : ''}
    <h2>舊約（39 卷）</h2><div class="hgrid">${grid(0, OT_COUNT)}</div>
    <h2>新約（27 卷）</h2><div class="hgrid">${grid(OT_COUNT, 66)}</div>
    <footer class="about">經文：1933 年巴克禮台語譯本，資料來自<a href="https://bible.fhl.net/" target="_blank" rel="noopener">信望愛資訊中心</a><br>真人朗讀：何女士（信望愛資訊中心，FDL 授權）<br>AI 台語語音：<a href="https://ithuan.tw/" target="_blank" rel="noopener">意傳科技</a></footer>`;
  $('#jumpBtn').onclick = () => openJump(last ? { b: last.b, c: last.c } : null);
  fitBookNames();
  setupRangeBox();
  view().querySelectorAll('[data-play]').forEach(btn => btn.onclick = () => {
    const k = btn.dataset.play;
    if (k === 'all') playBooks(0, 66, '整本聖經');
    else if (k === 'ot') playBooks(0, OT_COUNT, '舊約');
    else playBooks(OT_COUNT, 66, '新約');
  });
}

function renderBook(b) {
  currentView = { name: 'book', b };
  const [ab, full, n] = BOOKS[b];
  let links = '';
  for (let c = 1; c <= n; c++) links += `<a href="#/c/${b}/${c}">${c}</a>`;
  view().innerHTML = `<h1>${esc(ab)}｜${esc(full)}</h1>
    <div class="chap-tools"><button class="btn" id="playBook" type="button">▶ 播放整卷（${n} 章）</button></div>
    <div class="grid chapters">${links}</div>`;
  $('#playBook').onclick = () => playBooks(b, b + 1, full);
  setupBookDownload(b);
}
async function bookCachedCount(b) {
  try {
    const cache = await caches.open(REAL_CACHE);
    let n = 0;
    for (let c = 1; c <= BOOKS[b][2]; c++) if (await cache.match(realUrl(b, c, '.m4a'))) n++;
    return n;
  } catch (e) { return 0; }
}
async function setupBookDownload(b) {
  if (!('caches' in window)) return;
  const n = BOOKS[b][2];
  const box = document.createElement('div');
  box.className = 'box'; box.style.marginTop = '16px';
  box.innerHTML = `<div>離線收聽：已下載 <b id="bkN">…</b> / ${n} 章真人錄音</div>
    <div class="row" style="margin-top:8px"><button class="btn ghost" id="bkDl" type="button">下載這卷錄音</button><span id="bkMsg" class="muted" style="font-size:14px"></span></div>
    <div class="progress"><div id="bkBar"></div></div>`;
  view().appendChild(box);
  const show = k => { const el = $('#bkN'); if (el) el.textContent = k; const bar = $('#bkBar'); if (bar) bar.style.width = Math.round(k / n * 100) + '%'; };
  const me = currentView;
  const k0 = await bookCachedCount(b);
  if (currentView !== me) return;
  show(k0);
  $('#bkDl').onclick = async () => {
    const btn = $('#bkDl'); btn.disabled = true; btn.textContent = '下載中…';
    const cache = await caches.open(REAL_CACHE);
    let k = 0, fail = 0;
    for (let c = 1; c <= n; c++) {
      try {
        const u = realUrl(b, c, '.m4a');
        if (!(await cache.match(u))) {
          const r = await fetch(u);
          if (!r.ok) throw new Error(r.status);
          await cache.put(u, r);
        }
        await getTimings(b, c);
        k++;
      } catch (e) { fail++; }
      if (currentView.name === 'book' && currentView.b === b) show(k);
    }
    const msg = fail ? `有 ${fail} 章下載失敗，可再按一次補下載。` : '下載完成，沒網路也能聽這一卷。';
    toast(msg, 4000);
    if (currentView.name === 'book' && currentView.b === b) { const bt = $('#bkDl'); bt.disabled = false; bt.textContent = '下載這卷錄音'; $('#bkMsg').textContent = msg; }
  };
}

async function renderChapter(b, c, v) {
  currentView = { name: 'chapter', b, c };
  const [ab, full, n] = BOOKS[b];
  store.set('last', { b, c });
  view().innerHTML = `
    <div class="subbar" id="subbar">
     <div class="sb-row">
      <button class="sb-title" id="chapTitle" type="button" aria-label="選擇書卷、章、節">
        <span class="sb-en">${esc(BOOK_EN[b])} ${c}｜${esc(BOOK_EN_NAME[b])}</span>
        <span class="sb-zh"><h1>${esc(ab)} ${c}｜${esc(full)}</h1><span class="caret">▾</span></span>
      </button>
      <button class="sb-nav" id="sbPrev" type="button" aria-label="上一章"${prevChap(b, c) ? '' : ' disabled'}>‹</button>
      <button class="sb-nav" id="sbNext" type="button" aria-label="下一章"${nextChap(b, c) ? '' : ' disabled'}>›</button>
     </div>
     <div class="chap-tools sb-tools">
      <button class="btn" id="playAll" type="button">▶ 整章播放</button>
      <a class="btn ghost" href="#/b/${b}" style="text-decoration:none">選章</a>
      <label class="vb-cont" title="點某一節的 ▶ 後，接著唸到本章結束"><input type="checkbox" id="qCont"${settings.cont ? ' checked' : ''}> 續讀 Read on</label>
     </div>
    </div>
    <ol class="verses" id="verses"><li class="muted">載入中…</li></ol>
    <div class="chap-nav">
      ${prevChap(b, c) ? `<a class="btn ghost" style="text-decoration:none" href="#/c/${prevChap(b, c).join('/')}">‹ 上一章</a>` : '<span></span>'}
      ${nextChap(b, c) ? `<a class="btn ghost" style="text-decoration:none" href="#/c/${nextChap(b, c).join('/')}">下一章 ›</a>` : '<span></span>'}
    </div>`;
  $('#chapTitle').onclick = () => openJump({ b, c });
  { const sbEl = $('#subbar'), setH = () => document.documentElement.style.setProperty('--sbh', sbEl.offsetHeight + 'px'); setH(); if (window.ResizeObserver) new ResizeObserver(setH).observe(sbEl); }
  $('#sbPrev').onclick = () => { const p = prevChap(b, c); if (p) location.hash = `#/c/${p[0]}/${p[1]}`; };
  $('#sbNext').onclick = () => { const n2 = nextChap(b, c); if (n2) location.hash = `#/c/${n2[0]}/${n2[1]}`; };
  $('#qCont').onchange = e => { settings.cont = e.target.checked; saveSettings(); };
  $('#playAll').onclick = async () => {
    try { const items = await buildRange({ b, c1: c, c2: c, v1: null, v2: null, isRange: true }); player.start(items, refLabel(b, c)); }
    catch (e) { toast(e.message); }
  };
  let data;
  try { data = await getChapter(settings.script, b, c); }
  catch (e) { if (currentView.b === b && currentView.c === c) $('#verses').innerHTML = `<li class="err">${esc(e.message)}</li>`; return; }
  if (currentView.name !== 'chapter' || currentView.b !== b || currentView.c !== c) return;
  $('#verses').innerHTML = data.map(([n2, t]) => `
    <li class="verse${v === n2 ? ' hl' : ''}" id="v${n2}">
      <button class="play" type="button" data-v="${n2}" aria-label="朗讀第 ${n2} 節">▶</button>
      <div class="vtext"><span class="vnum">${n2}</span>${esc(t)}</div>
      <button class="star${isBookmarked(b, c, n2) ? ' on' : ''}" type="button" data-v="${n2}" aria-label="書籤">${isBookmarked(b, c, n2) ? '★' : '☆'}</button>
    </li>`).join('');
  setupSelection(b, c, data);
  $('#verses').onclick = async e => {
    if (Date.now() < sel.suppressUntil) return;
    const row = e.target.closest('.verse');
    if (sel.active) { if (row) toggleSel(+row.id.slice(1)); return; }
    const p = e.target.closest('.play'), s = e.target.closest('.star');
    if (p) {
      const vv = +p.dataset.v, cur = player.current();
      if (cur && cur.b === b && cur.c === c && cur.v === vv && (player.queue.length === 1 || settings.cont)) { player.stop(); return; }
      if (settings.cont) {
        // 「續讀」打勾：從這一節唸到本章最後
        try {
          const all = await buildRange({ b, c1: c, c2: c, v1: null, v2: null, isRange: true });
          const i = all.findIndex(x => x.v === vv);
          player.start(i >= 0 ? all.slice(i) : [{ b, c, v: vv }], refLabel(b, c));
        } catch (err) { toast(err.message); }
        return;
      }
      player.start([{ b, c, v: vv }], refLabel(b, c, vv));
    } else if (s) {
      const on = toggleBookmark(b, c, +s.dataset.v);
      s.classList.toggle('on', on); s.textContent = on ? '★' : '☆';
    }
  };
  const cur = player.current();
  if (cur && cur.b === b && cur.c === c) markPlaying(cur);
  else if (v) { const el = document.getElementById('v' + v); if (el) el.scrollIntoView({ block: 'center' }); }
  else if (!restoreScroll()) window.scrollTo(0, 0);
  backPending = false;
}
function topVisibleVerse() {
  const els = document.querySelectorAll('.verse');
  const sb = document.getElementById('subbar');
  const lim = sb ? sb.getBoundingClientRect().bottom : 70;
  for (const el of els) if (el.getBoundingClientRect().bottom > lim + 4) return el.id.slice(1);
  return null;
}
function prevChap(b, c) { if (c > 1) return [b, c - 1]; if (b > 0) return [b - 1, BOOKS[b - 1][2]]; return null; }
function nextChap(b, c) { if (c < BOOKS[b][2]) return [b, c + 1]; if (b < 65) return [b + 1, 1]; return null; }

/* 選取經節、複製：長按進入選取，點其他節可加選／取消，按「複製」複製到剪貼簿 */
const sel = { active: false, b: -1, c: -1, set: new Set(), data: [], suppressUntil: 0 };
function setupSelection(b, c, data) {
  clearSelection();
  sel.b = b; sel.c = c; sel.data = data;
  const list = $('#verses');
  let timer = 0, sx = 0, sy = 0, longFired = false;
  const cancel = () => { clearTimeout(timer); timer = 0; };
  list.addEventListener('pointerdown', e => {
    const row = e.target.closest('.verse');
    if (!row || sel.active || e.target.closest('button')) return;
    sx = e.clientX; sy = e.clientY;
    cancel();
    timer = setTimeout(() => {
      timer = 0; sel.active = true; longFired = true; sel.suppressUntil = Date.now() + 1500;
      toggleSel(+row.id.slice(1));
      if (navigator.vibrate) try { navigator.vibrate(30); } catch (err) { }
    }, 500);
  });
  list.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => list.addEventListener(t, () => {
    cancel();
    if (longFired) { longFired = false; sel.suppressUntil = Date.now() + 150; }  // 放開手指後緊接的那一下點擊不算
  }));
  list.addEventListener('contextmenu', e => { if (e.target.closest('.verse')) e.preventDefault(); });
}
function toggleSel(v) {
  const row = document.getElementById('v' + v);
  if (!row) return;
  if (sel.set.has(v)) sel.set.delete(v); else sel.set.add(v);
  row.classList.toggle('sel', sel.set.has(v));
  if (!sel.set.size) { clearSelection(); return; }
  sel.active = true;
  const btn = $('#copyBtn'); btn.hidden = false; btn.textContent = `複製（${sel.set.size}）`;
  $('#scriptSeg').hidden = true;
  updateHint();
}
function clearSelection() {
  sel.active = false; sel.set.clear();
  document.querySelectorAll('.verse.sel').forEach(el => el.classList.remove('sel'));
  const btn = $('#copyBtn'); if (btn) btn.hidden = true;
  const seg = document.getElementById('scriptSeg'); if (seg) seg.hidden = false;
  updateHint();
}
// 標題下的小字提示：只在讀經頁顯示
function updateHint() {
  const h = document.getElementById('hint');
  if (!h) return;
  h.hidden = currentView.name !== 'chapter';
  h.textContent = sel.active ? '點其他經節可加選' : '長按經節可複製';
}
// 格式：經文 經文 ... 經文 約翰福音 3:16-17,20 (巴克禮1933)
function selectionText() {
  const ab = BOOKS[sel.b][1];  // 書卷全名
  const rows = sel.data.filter(([v]) => sel.set.has(v));
  const order = sel.data.map(([v]) => v);
  const groups = [];
  for (const [v, t] of rows) {
    const g = groups[groups.length - 1];
    if (g && order.indexOf(v) === order.indexOf(g.last) + 1) { g.last = v; g.texts.push(t); }
    else groups.push({ first: v, last: v, texts: [t] });
  }
  const text = groups.map(g => g.texts.join(' ')).join(' ... ');
  const ref = groups.map(g => `${g.first}${g.last !== g.first ? '-' + g.last : ''}`).join(',');
  return `${text} ${ab} ${sel.c}:${ref} (巴克禮1933)`;
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch (e) { return false; }
}
$('#copyBtn').onclick = async () => {
  if (!sel.set.size) return;
  const n = sel.set.size, text = selectionText();
  clearSelection();
  toast(await copyText(text) ? `已複製 ${n} 節` : '無法複製，請再試一次');
};

/* 搜尋 */
const TOTAL_CHAPTERS = BOOKS.reduce((s, x) => s + x[2], 0);
async function countDownloaded() {
  const keys = await idbKeys();
  const n = { hl: 0, cl: 0 };
  keys.forEach(k => { const s = String(k).split(':')[0]; if (n[s] != null) n[s]++; });
  return n;
}
async function renderSearch(q) {
  const me = currentView = { name: 'search' };
  const scope = store.get('searchScope', 'all');
  view().innerHTML = `
    <button class="btn ghost back" id="backBtn" type="button">‹ 返回</button>
    <h1>搜尋經文</h1>
    <div class="box">
      <form id="sForm" class="row" autocomplete="off">
        <input id="sInput" type="search" placeholder="漢字或白話字，例：Siong-te" value="${esc(q || '')}" aria-label="搜尋字詞">
        <select id="sScope" aria-label="範圍">
          <option value="all"${scope === 'all' ? ' selected' : ''}>全部</option>
          <option value="ot"${scope === 'ot' ? ' selected' : ''}>舊約</option>
          <option value="nt"${scope === 'nt' ? ' selected' : ''}>新約</option>
        </select>
        <button class="btn" type="submit">搜尋</button>
      </form>
      <div class="muted" style="font-size:13px;margin-top:6px">白話字可以不打聲調和連字號。</div>
      <div id="sNote" class="muted" style="font-size:14px;margin-top:6px"></div>
    </div>
    <div id="sCount" class="muted"></div>
    <ul class="results" id="sRes"></ul>`;
  $('#sForm').onsubmit = e => { e.preventDefault(); store.set('searchScope', $('#sScope').value); location.hash = '#/search/' + encodeURIComponent($('#sInput').value.trim()); };
  const n = await countDownloaded();
  if (currentView !== me) return;
  if (n.hl < TOTAL_CHAPTERS || n.cl < TOTAL_CHAPTERS) {
    $('#sNote').innerHTML = `搜尋只會找已下載的章節（漢羅 ${n.hl}／全羅 ${n.cl}，全本 ${TOTAL_CHAPTERS} 章）。<a href="#/settings">到設定下載全本</a>，就能搜尋整本聖經。`;
  }
  if (!q) { $('#sInput').focus(); return; }
  await doSearch(q, scope);
}
async function doSearch(q, scope) {
  const fq = foldText(q).trim();
  if (!fq) return;
  const isLatin = /[a-z]/.test(fq) && !/[一-鿿]/.test(q);
  $('#sCount').textContent = '搜尋中…';
  const keys = await idbKeys();
  const want = isLatin ? ['cl', 'hl'] : ['hl', 'cl'];
  const results = []; const seen = new Set();
  const range = scope === 'ot' ? [0, OT_COUNT] : scope === 'nt' ? [OT_COUNT, 66] : [0, 66];
  const sorted = keys.map(k => String(k).split(':')).filter(([s, b]) => want.includes(s) && +b >= range[0] && +b < range[1])
    .sort((x, y) => (+x[1] - +y[1]) || (+x[2] - +y[2]) || (want.indexOf(x[0]) - want.indexOf(y[0])));
  for (const [s, b, c] of sorted) {
    const data = await getChapter(s, +b, +c);
    for (const [v, t] of data) {
      const id = `${b}:${c}:${v}`;
      if (seen.has(id)) continue;
      if (foldText(t).includes(fq)) { seen.add(id); results.push({ b: +b, c: +c, v, t }); }
    }
  }
  results.sort((x, y) => x.b - y.b || x.c - y.c || x.v - y.v);
  $('#sCount').textContent = `找到 ${results.length} 節` + (results.length > 300 ? '（只列出前 300 節）' : '');
  $('#sRes').innerHTML = results.slice(0, 300).map(r =>
    `<li><a href="#/c/${r.b}/${r.c}/${r.v}"><span class="ref">${esc(refLabel(r.b, r.c, r.v))}</span>${highlight(r.t, fq)}</a></li>`).join('');
}
function highlight(t, fq) {
  // 以「去聲調後」的位置找出原文對應區段
  const map = []; let folded = '';
  const nfd = t.normalize('NFD');
  for (let i = 0; i < nfd.length; i++) {
    const ch = nfd[i];
    let f = ch.replace(/[̀-ͯ͘]/, '').replace('ⁿ', 'n').replace('-', ' ').toLowerCase();
    if (/\s/.test(f) && /\s$/.test(folded)) f = '';
    for (const x of f) { folded += x; map.push(i); }
  }
  const at = folded.indexOf(fq);
  if (at < 0) return esc(t);
  const s = map[at], e = (map[at + fq.length - 1] ?? nfd.length - 1) + 1;
  let e2 = e; while (e2 < nfd.length && /[̀-ͯ͘]/.test(nfd[e2])) e2++;
  return esc(nfd.slice(0, s).normalize('NFC')) + '<mark>' + esc(nfd.slice(s, e2).normalize('NFC')) + '</mark>' + esc(nfd.slice(e2).normalize('NFC'));
}

/* 書籤 */
async function renderBookmarks() {
  currentView = { name: 'bookmarks' };
  const bm = getBookmarks();
  view().innerHTML = `<button class="btn ghost back" id="backBtn" type="button">‹ 返回</button>
    <h1>書籤</h1>${bm.length ? '' : '<p class="muted">還沒有書籤。在經節右邊按 ☆ 就能加入。</p>'}<ul class="results" id="bmList"></ul>`;
  const list = $('#bmList');
  for (const x of bm) {
    let t = '';
    try { const ch = await getChapter(settings.script, x.b, x.c); const r = ch.find(y => y[0] === x.v); t = r ? r[1] : ''; } catch (e) { }
    const li = document.createElement('li');
    li.innerHTML = `<button class="rm" type="button" aria-label="移除">✕</button><a href="#/c/${x.b}/${x.c}/${x.v}"><span class="ref">${esc(refLabel(x.b, x.c, x.v))}</span>${esc(t)}</a>`;
    li.querySelector('.rm').onclick = () => { toggleBookmark(x.b, x.c, x.v); li.remove(); };
    list.appendChild(li);
  }
}

/* 設定 */
let dlRunning = false;
async function renderSettings() {
  const me = currentView = { name: 'settings' };
  const n = await countDownloaded();
  if (currentView !== me) return;
  view().innerHTML = `
    <button class="btn ghost back" id="backBtn" type="button">‹ 返回</button>
    <h1>設定</h1>
    <div class="box">
      <div style="margin-bottom:8px">字體大小：<b id="fsVal">${settings.fs}</b> px</div>
      <div class="row"><button class="btn ghost" id="fsDown" type="button">A−</button><button class="btn ghost" id="fsUp" type="button">A+</button></div>
      <p class="vtext" style="margin:10px 0 0">Siōng-tè thiàⁿ sè-kan / 上帝疼世間</p>
    </div>
    <div class="box">
      <div style="margin-bottom:8px">朗讀聲音</div>
      <div class="seg" id="voiceSeg">
        <button type="button" data-voice="real" class="${settings.voice !== 'ai' ? 'on' : ''}">真人朗讀</button>
        <button type="button" data-voice="ai" class="${settings.voice === 'ai' ? 'on' : ''}">AI 語音</button>
      </div>
      <div class="muted" style="font-size:13px;margin-top:6px">真人朗讀：何女士（信望愛資訊中心）。錄音缺少的經節會自動改用 AI 語音。<a href="#/check">抽查朗讀是否對準</a></div>
    </div>
    <div class="box">
      <div style="margin-bottom:8px">外觀</div>
      <div class="seg" id="themeSeg">
        <button type="button" data-t="auto" class="${settings.theme === 'auto' ? 'on' : ''}">跟手機</button>
        <button type="button" data-t="light" class="${settings.theme === 'light' ? 'on' : ''}">淺色</button>
        <button type="button" data-t="dark" class="${settings.theme === 'dark' ? 'on' : ''}">深色</button>
      </div>
    </div>
    <div class="box">
      <div>離線經文：漢羅 <b id="nHl">${n.hl}</b>／全羅 <b id="nCl">${n.cl}</b>（全本各 ${TOTAL_CHAPTERS} 章）</div>
      <div class="muted" style="font-size:14px;margin:6px 0 10px">下載全本後，沒網路也能讀任何一章，也能搜尋整本聖經。約 10 MB，需要幾分鐘，建議用 Wi-Fi。</div>
      <button class="btn" id="dlAll" type="button"${dlRunning ? ' disabled' : ''}>${dlRunning ? '下載中…' : '下載全本'}</button>
      <div class="progress"><div id="dlBar" style="width:${Math.round((n.hl + n.cl) / (2 * TOTAL_CHAPTERS) * 100)}%"></div></div>
      <div id="dlMsg" class="muted" style="font-size:14px;margin-top:6px"></div>
    </div>
    <footer class="about">經文：1933 年巴克禮台語譯本，資料來自<a href="https://bible.fhl.net/" target="_blank" rel="noopener">信望愛資訊中心</a><br>真人朗讀：何女士（信望愛資訊中心，FDL 授權）　AI 台語語音：<a href="https://ithuan.tw/" target="_blank" rel="noopener">意傳科技</a><br>版本 ${APP_VER}</footer>`;
  const setFs = d => { settings.fs = Math.min(32, Math.max(14, settings.fs + d)); saveSettings(); $('#fsVal').textContent = settings.fs; };
  $('#fsDown').onclick = () => setFs(-1);
  $('#fsUp').onclick = () => setFs(+1);
  $('#themeSeg').querySelectorAll('button').forEach(btn => btn.onclick = () => {
    settings.theme = btn.dataset.t; saveSettings();
    $('#themeSeg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === btn));
  });
  $('#dlAll').onclick = downloadAll;
  $('#voiceSeg').querySelectorAll('button').forEach(btn => btn.onclick = () => {
    settings.voice = btn.dataset.voice; saveSettings(); player.stop();
    $('#voiceSeg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === btn));
  });
}
async function downloadAll() {
  if (dlRunning) return;
  dlRunning = true;
  const btn = $('#dlAll'); if (btn) { btn.disabled = true; btn.textContent = '下載中…'; }
  const keys = new Set((await idbKeys()).map(String));
  const jobs = [];
  for (const s of ['hl', 'cl']) BOOKS.forEach((bk, b) => { for (let c = 1; c <= bk[2]; c++) if (!keys.has(`${s}:${b}:${c}`)) jobs.push([s, b, c]); });
  let done = 2 * TOTAL_CHAPTERS - jobs.length, failed = 0;
  const upd = () => {
    const bar = $('#dlBar'); if (bar) bar.style.width = Math.round(done / (2 * TOTAL_CHAPTERS) * 100) + '%';
    const m = $('#dlMsg'); if (m) m.textContent = `已完成 ${done} / ${2 * TOTAL_CHAPTERS}` + (failed ? `，失敗 ${failed}` : '');
  };
  upd();
  let i = 0;
  async function worker() {
    while (i < jobs.length) {
      const [s, b, c] = jobs[i++];
      try { await getChapter(s, b, c); memCache.delete(`${s}:${b}:${c}`); done++; } catch (e) { failed++; }
      upd();
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  dlRunning = false;
  const n = await countDownloaded();
  if ($('#nHl')) { $('#nHl').textContent = n.hl; $('#nCl').textContent = n.cl; }
  const b2 = $('#dlAll'); if (b2) { b2.disabled = false; b2.textContent = '下載全本'; }
  toast(failed ? `下載完成，但有 ${failed} 章失敗，再按一次「下載全本」可補下載。` : '全本下載完成，現在可以離線閱讀與搜尋了。', 5000);
}

/* 抽查：隨機 30 節，聽聽看真人錄音有沒有對準 */
async function renderCheck() {
  const me = currentView = { name: 'check' };
  let list = store.get('checkList', null);
  view().innerHTML = `<button class="btn ghost back" id="backBtn" type="button">‹ 返回</button>
    <h1>抽查朗讀是否對準</h1>
    <p class="muted" style="font-size:14px">每一節按 ▶ 聽，聽完按「準」或「不準」。「不準」是指開頭少字、結尾被切掉、或唸到前後節。</p>
    <div id="ckSum" class="box"></div><ul class="results" id="ckList"><li class="muted">挑選經節中…</li></ul>
    <button class="btn ghost" id="ckNew" type="button" style="margin-top:12px">重新抽 30 節</button>`;
  $('#ckNew').onclick = () => { store.set('checkList', null); renderCheck(); };
  if (!list) {
    list = []; const seen = new Set(); let tries = 0;
    while (list.length < 30 && tries++ < 120) {
      const b = Math.floor(Math.random() * 66), c = 1 + Math.floor(Math.random() * BOOKS[b][2]);
      const tm = await getTimings(b, c);
      if (!tm || !tm.size) continue;
      const vs = [...tm.keys()], v = vs[Math.floor(Math.random() * vs.length)];
      if (seen.has(`${b}:${c}:${v}`)) continue;
      seen.add(`${b}:${c}:${v}`); list.push({ b, c, v, r: null });
    }
    if (currentView !== me) return;
    if (!list.length) { $('#ckList').innerHTML = '<li class="err">讀不到真人錄音的時間表（錄音還沒放上網，或沒有網路）。</li>'; return; }
    store.set('checkList', list);
  }
  const draw = () => {
    const ok = list.filter(x => x.r === 'ok').length, bad = list.filter(x => x.r === 'bad');
    $('#ckSum').innerHTML = `已聽 ${ok + bad.length} / ${list.length} 節：準 <b>${ok}</b>、不準 <b>${bad.length}</b>` +
      (bad.length ? `<div style="margin-top:6px;font-size:14px">不準的節（請告訴 Claude）：${bad.map(x => esc(refLabel(x.b, x.c, x.v))).join('、')}</div>` : '');
    $('#ckList').innerHTML = list.map((x, i) => `<li><div class="row">
      <button class="play" type="button" data-i="${i}" aria-label="播放">▶</button>
      <a href="#/c/${x.b}/${x.c}/${x.v}" style="flex:1"><span class="ref">${esc(refLabel(x.b, x.c, x.v))}</span></a>
      <button class="btn ${x.r === 'ok' ? '' : 'ghost'}" type="button" data-ok="${i}">準</button>
      <button class="btn ${x.r === 'bad' ? '' : 'ghost'}" type="button" data-bad="${i}">不準</button></div></li>`).join('');
  };
  draw();
  $('#ckList').onclick = e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.i != null) { const x = list[+t.dataset.i]; const cur = player.current(); if (cur && cur.b === x.b && cur.c === x.c && cur.v === x.v) { player.stop(); return; } player.start([{ b: x.b, c: x.c, v: x.v }], refLabel(x.b, x.c, x.v)); return; }
    if (t.dataset.ok != null) list[+t.dataset.ok].r = 'ok';
    if (t.dataset.bad != null) list[+t.dataset.bad].r = 'bad';
    store.set('checkList', list); draw();
  };
}

/* ---------- 路由 ---------- */
function route() {
  clearSelection();
  const h = location.hash.replace(/^#\/?/, '');
  const p = h.split('/');
  try {
    if (p[0] === 'b' && BOOKS[+p[1]]) return renderBook(+p[1]);
    if (p[0] === 'c' && BOOKS[+p[1]]) {
      const b = +p[1], c = Math.min(Math.max(1, +p[2] || 1), BOOKS[b][2]);
      return renderChapter(b, c, p[3] ? +p[3] : null);
    }
    if (p[0] === 'search') return renderSearch(p[1] ? decodeURIComponent(p.slice(1).join('/')) : '');
    if (p[0] === 'bookmarks') return renderBookmarks();
    if (p[0] === 'settings') return renderSettings();
    if (p[0] === 'check') return renderCheck();
    return renderHome();
  } finally {
    updateHint();
    if (p[0] !== 'c' && !restoreScroll()) window.scrollTo(0, 0);
  }
}
// 「返回」：回到進入設定／搜尋／書籤之前的畫面，並捲回原來的位置
const scrollMem = {};
let lastMainHash = '#/', backPending = false;
const isAux = h => /^#\/(settings|search|bookmarks|check)/.test(h);
function restoreScroll() {
  if (!backPending) return false;
  backPending = false;
  const y = scrollMem[location.hash || '#/'];
  if (y == null) return false;
  requestAnimationFrame(() => window.scrollTo(0, y));
  return true;
}
document.addEventListener('click', e => {
  if (!e.target.closest('#backBtn')) return;
  backPending = true;
  location.hash = /^#\/check/.test(location.hash) ? '#/settings' : lastMainHash;
});
let curY = 0, curHash = location.hash || '#/', routing = false;
window.addEventListener('scroll', () => { if (!routing && (location.hash || '#/') === curHash) curY = window.scrollY; }, { passive: true });
window.addEventListener('hashchange', e => {
  const old = new URL(e.oldURL).hash || '#/';
  scrollMem[old] = curY;
  curHash = location.hash || '#/'; curY = 0;
  routing = true; setTimeout(() => { routing = false; curY = window.scrollY; }, 600);
  if (!isAux(old)) lastMainHash = old;
  route();
});
route();

/* ---------- 安裝按鈕（上方「安裝／已安裝」） ---------- */
let deferredPrompt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function setInstallBtn(state) {   // 'install' | 'installed' | 'hide'
  const bt = document.getElementById('installBtn'); if (!bt) return;
  if (state === 'hide') { bt.hidden = true; return; }
  bt.hidden = false; bt.classList.toggle('done', state === 'installed');
  bt.textContent = state === 'installed' ? '已安裝' : '安裝';
}
function showInstallHelp() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const steps = ios
    ? '<li>用 <b>Safari</b> 打開這個網站</li><li>按下方的「分享」按鈕 <b>⬆︎</b></li><li>選「<b>加入主畫面</b>」，再按「新增」</li>'
    : '<li>用 <b>Chrome</b> 打開這個網站</li><li>按右上角的 <b>⋮</b> 選單</li><li>選「<b>安裝應用程式</b>」或「<b>加到主畫面</b>」</li>';
  const box = document.createElement('div');
  box.className = 'modal';
  box.innerHTML = `<div class="modal-card"><h2>安裝到主畫面</h2><ol>${steps}</ol>
    <p class="muted" style="font-size:13px">安裝後可以像一般 App 一樣從主畫面打開，也能離線閱讀。</p>
    <button class="btn wide" type="button">知道了</button></div>`;
  box.onclick = e => { if (e.target === box || e.target.closest('button')) box.remove(); };
  document.body.appendChild(box);
}
if (isStandalone()) setInstallBtn('hide');
else {
  setInstallBtn(store.get('installed', false) ? 'installed' : 'install');
  if (navigator.getInstalledRelatedApps) navigator.getInstalledRelatedApps().then(l => { if (l && l.length) setInstallBtn('installed'); }).catch(() => { });
}
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); deferredPrompt = e;
  store.set('installed', false);
  if (!isStandalone()) setInstallBtn('install');
});
window.addEventListener('appinstalled', () => {
  deferredPrompt = null; store.set('installed', true);
  setInstallBtn(isStandalone() ? 'hide' : 'installed');
  toast('安裝完成', 3000);
});
document.getElementById('installBtn').onclick = async () => {
  if (deferredPrompt) {
    const p = deferredPrompt; deferredPrompt = null;
    p.prompt();
    const r = await p.userChoice.catch(() => null);
    if (r && r.outcome === 'accepted') { store.set('installed', true); setInstallBtn('installed'); }
    return;
  }
  if (document.getElementById('installBtn').classList.contains('done')) {
    toast('已經安裝過了，可以從主畫面的「台語聖經」圖示打開。', 4000); return;
  }
  showInstallHelp();
};

/* ---------- 離線支援 ---------- */
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => { });
}
