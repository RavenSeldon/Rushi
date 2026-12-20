// Rushi's soundtrack: the Tale's player (SchroCivWeb, src/app.js), ported.
//
// Drop .mp3/.m4a/.aac/.ogg files into src/assets/audio/ and the next build plays
// them, in filename order, as one looping playlist. No files, no player: the
// star is not rendered at all.
//
// One <audio> element lives outside React, so it is created once and survives
// every route change: travelling between stars and systems never interrupts the
// music. An <audio> element is not paused when the tab is hidden, so the music
// carries on behind other tabs and windows until it is paused here.
import { resonanceCatalog } from './resonance.js';
import { orderTracks } from './tracks.js';

const FOUND = import.meta.glob('../assets/audio/*.{mp3,m4a,aac,ogg,MP3,M4A,AAC,OGG}', {
  eager: true,
  query: '?url',
  import: 'default',
});
const { tracks: TRACKS, skipped } = orderTracks(FOUND);
if (skipped.length) console.warn('Soundtrack: skipped ' + skipped.join(', ') + ' — use only letters, digits, dot, dash, underscore.');

export const HAS_SOUNDTRACK = TRACKS.length > 0;

const KEY = 'rushi-audio';
const REST = 3000; // after the last track, the first returns three seconds later
const GRACE = 600000; // a closed tab's place is held for ten minutes
const VOLUME = 0.4; // background bed, not foreground; adjust to taste

const listeners = new Set();
let wantPlaying = false;
let el = null;

function setup() {
  if (el || !HAS_SOUNDTRACK || typeof document === 'undefined') return el;
  el = document.createElement('audio');
  el.hidden = true;
  document.body.appendChild(el);

  // Two tiers of memory. sessionStorage is the same-tab record: a reload resumes
  // exactly, intent included. localStorage is the wider one: close the tab, come
  // back within GRACE, and the place is still held. Only the position crosses
  // that gap, never the intent: a fresh document carries no user gesture, so the
  // browser would refuse to play anyway. The star waits to be pressed.
  const readSession = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const readLocal = () => {
    try {
      const v = JSON.parse(localStorage.getItem(KEY));
      return v && Number.isFinite(v.ts) && Date.now() - v.ts <= GRACE ? { i: v.i, id: v.id, t: v.t } : {};
    } catch { return {}; }
  };
  const inTab = readSession();
  const prior = Number.isInteger(inTab.i) ? inTab : readLocal();
  const shelf = resonanceCatalog();
  const ids = orderTracks(Object.fromEntries(Object.keys(FOUND).map(path => [path,path.split('/').pop()]))).tracks;
  const nativeCount = ids.length;
  function appendSongs(songs) {
    for (const song of songs) {
      ids.push(song.id);
      TRACKS.push(song.src);
    }
  }
  appendSongs(shelf.tracks);

  const restored = prior.id ? ids.indexOf(prior.id) :
    (Number.isInteger(prior.i) && prior.i >= 0 && prior.i < nativeCount ? prior.i : -1);
  let index = Math.max(0,restored);
  if (restored < 0) prior.t = 0;

  let restTimer = null;

  const save = () => {
    const at = { id:ids[index], i: index, t: el.currentTime };
    try { sessionStorage.setItem(KEY, JSON.stringify({ ...at, playing: wantPlaying })); } catch { /* private mode */ }
    try { localStorage.setItem(KEY, JSON.stringify({ ...at, ts: Date.now() })); } catch { /* private mode */ }
  };
  const reflect = () => listeners.forEach((fn) => fn(wantPlaying));
  // Light the star on intent, but drop it again if the browser refuses to play,
  // so the control never claims sound that is not happening.
  const start = () => { wantPlaying = true; reflect(); return el.play().then(reflect, () => { wantPlaying = false; reflect(); }); };
  const stop = () => { wantPlaying = false; clearTimeout(restTimer); el.pause(); reflect(); };

  el.volume = VOLUME;
  el.loop = false; // the ended handler owns looping, so it can rest
  const resuming = !!prior.playing && !location.hash.startsWith('#rs1=') && !anotherResonancePlayer();
  const seek = prior.t > 0 ? prior.t : 0;
  // A visitor who never presses play pays nothing; one returning to a held place
  // pays for metadata only, so the position is set before they press.
  el.preload = resuming ? 'auto' : seek ? 'metadata' : 'none';
  el.src = TRACKS[index];
  const seekThen = (after) => el.addEventListener('loadedmetadata', () => {
    if (!travelling && index === restored && seek && seek < el.duration) el.currentTime = seek;
    if (after) after();
  }, { once: true });

  // A missing network track cannot strand the native loop.
  el.addEventListener('error', () => {
    if (index < nativeCount || !el.error) return;
    index = 0;
    el.src = TRACKS[0];
    save();
    if (wantPlaying) start().catch(() => {});
  });
  el.addEventListener('ended', () => {
    const wrapped = index + 1 >= TRACKS.length;
    index = (index + 1) % TRACKS.length;
    el.src = TRACKS[index];
    save();
    if (wrapped) restTimer = setTimeout(() => { if (wantPlaying) el.play().then(reflect, reflect); }, REST);
    else el.play().then(reflect, reflect);
  });
  addEventListener('pagehide', save);
  setInterval(save, 4000);
  let travelling = false;
  const travel = resonanceTravel({
    site:'rushi', reload:true, audio:()=>el, ids:()=>ids, current:()=>ids[index],
    play:start, stop:()=>{stop();save();}, busy:()=>wantPlaying,
    select(i,time) {
      travelling=true; stop(); index=i; el.preload='metadata'; el.src=TRACKS[index];
      el.currentTime=time;
      el.addEventListener('loadedmetadata', () => {
        if (i===index && time < el.duration) el.currentTime=time;
      }, {once:true});
    },
    mount(menu) {
      const wrap=document.createElement('span');
      Object.assign(wrap.style,{display:'inline-grid',placeItems:'center',position:'relative',
        width:'32px',height:'32px',borderRadius:'50%',color:'#efdeb8',font:'18px system-ui'});
      wrap.textContent='♫↗';
      wrap.title=menu.title;
      Object.assign(menu.style,{position:'absolute',inset:'0',opacity:'0',width:'100%',height:'100%',margin:'0'});
      menu.addEventListener('focus',()=>{wrap.style.outline='2px solid currentColor';});
      menu.addEventListener('blur',()=>{wrap.style.outline='';});
      wrap.append(menu);
      document.getElementById('rushi-resonance')?.append(wrap);
    }
  });
  shelf.watch(songs=>{appendSongs(songs);travel.refresh();});
  if (!travelling && resuming) {
    if (seek) seekThen(start);
    else start();
  } else if (seek) seekThen();

  toggle = () => {
    if (wantPlaying) stop();
    else start();
    save();
  };
  return el;
}

let toggle = () => {};

/** Press the star. */
export function toggleSoundtrack() { setup(); toggle(); }

/** Subscribe to the reader's intent (true = music on). Returns an unsubscribe. */
export function onSoundtrack(fn) {
  setup();
  listeners.add(fn);
  fn(wantPlaying);
  return () => listeners.delete(fn);
}

function anotherResonancePlayer() {
  try {
    const p=JSON.parse(localStorage.getItem('ben.resonance.playback.v1'));
    return p && Date.now()-p.at<1800000 && (p.site!=='rushi' || (p.playing && Date.now()-p.at<6000));
  } catch {return false;}
}

// Resonance travel v1. Source: Resonance/tools/travel.js. Only public track IDs travel.
function resonanceTravel(port) {
  if (window.top !== window) return { refresh() {} };
  const sites = {
    fka: ['A Little Love', 'https://benamuwo.me/fka/'],
    blog: ['Neurascape Music', 'https://benamuwo.me/music'],
    palace: ['Maitrādvaita', 'https://maitradvaita.com/'],
    rushi: ['Maitrism', 'https://maitrism.com/'],
    seat: ['Seventh Seat', 'https://benamuwo.me/seventh-seat/'],
    tale: ['The Tale', 'https://benamuwo.me/schrodingers_civ/tale/epilogue/'],
  };
  const legacy = {
    "01_01-fission": "a4454a8281aa3de19087d3497af298c9c12eb05930829d11b2418ee36bcf9bdd",
    "02_02-sirens": "ea3b564fffbb1be444346880e1636b8650da1a8ce1bf0b21e65d05ba16eb9625",
    "03_03-mercury": "d6748119e5e3d5abab5a9d6b992a958b9de4eb2a0c13fce5b655666fbd929cb8",
    "04_04-lament": "a9d3ad81235bd2e07d7278d3d51bb9963344ff03158cd43760d1db75c9208ca9",
    "04a_04a-good": "23cef1cb58735a74934a28a4785a8f068a97be1f444d936cf0b4f029b2b471d3",
    "05_05-mind_loaded": "6eaa26000397fce714f3b09ab1c8d799893d6f6bc1b696759230b6168633c1ed",
    "05a_05a-requiem": "b03a10da890ea4d3a699a6574ae3eb09e0a9fde6e31c4614e80f2022d25584ca",
    "06_06-listen": "a5c0e805b68f52ad9d8368cc577035266b6282ffade0dff189b8d98b454be004",
    "afterglow": "fb17ce15782034fba6bf2b286fa535dd49fa0b723b23bc3a5749a53510ae817b",
    "low-tide": "21de5d923189594006f671b9f3f3a5506a019e1a9687b9c6142157be22319913",
    "night-bus": "6ece560b911061cdeab46ebea5f28f41b6f240e17a7f03944011f1666f14930c"
  };
  const normalize = value => {
    if (typeof value !== 'string') return '';
    if (/^rs-[a-f0-9]{64}$/.test(value)) return value.slice(3);
    return legacy[value.replace(/[.]m4a$/, '')] || '';
  };
  const key = 'ben.resonance.playback.v1';
  const sessionKey = key + '.depart';
  const owner = Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-');
  const id = () => normalize(port.current());
  const audio = () => port.audio();
  const active = () => !!audio() && !audio().paused && !audio().ended;
  const valid = x => x && typeof x.owner === 'string' && typeof x.playing === 'boolean' &&
    typeof x.id === 'string' && /^(?:[a-f0-9]{64})?$/.test(x.id) &&
    Number.isSafeInteger(x.ms) && x.ms >= 0 && x.ms < 86400000 &&
    Number.isSafeInteger(x.at) && Math.abs(Date.now() - x.at) < 1800000;
  let remote;
  function relay(data) {
    document.dispatchEvent(new CustomEvent(key + '.out', { detail: JSON.stringify(data) }));
  }
  function read(session = false) {
    try {
      const data = JSON.parse(session ? sessionStorage.getItem(sessionKey) : localStorage.getItem(key));
      if (session) sessionStorage.removeItem(sessionKey);
      if (!session && valid(remote) && (!valid(data) || remote.at > data.at)) return remote;
      return valid(data) ? data : null;
    } catch { return null; }
  }
  function snapshot(playing) {
    const track = id();
    return { owner, site: port.site, id: track, playing, at: Date.now(),
      ms: track ? Math.round(1000 * (port.position?.() || audio()?.currentTime || 0)) : 0 };
  }
  let bus;
  try { bus = new BroadcastChannel(key); } catch { /* Storage events also work. */ }
  let mine = false, lastSave = 0, waiting, prepared, gate, lastSeen = 0;
  const write = data => {
    try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* optional */ }
    lastSave = lastSeen = data.at;
    relay(data);
  };
  function publish(playing, force = false) {
    if (!mine || gate) return;
    const latest = read();
    if (!force && latest && latest.owner !== owner && latest.at >= lastSave) return;
    const data = snapshot(playing);
    write(data);
    if (force || !playing) bus?.postMessage(data);
  }
  function ungate(final) {
    if (!gate) return;
    const pending = gate;
    gate = null;
    clearTimeout(pending.timer);
    const el = pending.el;
    if (mine && active() && final?.id && final.id === id()) {
      try { el.currentTime = final.ms / 1000; } catch { /* keep prepared position */ }
    }
    el.muted = pending.muted;
    if (mine && active()) publish(true);
    prepared = null;
  }
  function stop() {
    mine = false;
    waiting = null;
    port.stop();
    ungate();
    hidePrompt();
  }
  function receive(data) {
    if (data?.reply === owner && gate && valid(data) && data.owner === gate.from) {
      ungate(data);
      return;
    }
    if (!valid(data) || data.owner === owner || data.reply) return;
    const latest = read();
    if (latest && latest.at >= data.at && (latest.owner !== data.owner || (!latest.playing && data.playing))) return;
    if (data.playing && data.at > lastSeen && waiting?.resume) waiting = null;
    if (data.playing && (mine || active() || port.busy?.())) {
      const final = snapshot(false);
      stop();
      const answer = { ...final, reply: data.owner };
      bus?.postMessage(answer);
      relay(answer);
      return;
    }
    if (!data.playing && !active() && !mine && prepared && data.id === prepared && id() === prepared && data.at > lastSeen) {
      prepare(data, false);
    }
  }
  if (bus) bus.onmessage = e => receive(e.data);
  addEventListener('storage', e => {
    if (e.key === key && e.newValue) {
      try { receive(JSON.parse(e.newValue)); } catch { /* ignore invalid state */ }
    }
  });

  // Listen in capture so lazy players and the browser's own audio controls participate.
  function claim() {
    if (!active()) return;
    const prev = read();
    waiting = null;
    hidePrompt();
    mine = true;
    if (!gate && bus && prev?.playing && prev.owner !== owner && Date.now() - prev.at < 6000) {
      const el = audio();
      gate = { el, from: prev.owner, muted: el.muted, timer: setTimeout(() => ungate(), 1100) };
      el.muted = true;
      const data = snapshot(true);
      write(data);
      bus.postMessage(data);
    } else {
      prepared = null;
      publish(true, true);
    }
  }
  for (const event of ['play', 'pause', 'timeupdate', 'seeked', 'ended', 'error']) {
    document.addEventListener(event, e => {
      if (e.target !== audio()) return;
      if (event === 'seeked' && !active() && id() && !prepared && read()?.owner === owner) {
        write(snapshot(false));
      }
      if (event === 'play') claim();
      else if (event === 'pause' || event === 'ended' || event === 'error') {
        if (!active() && mine) {
          ungate();
          publish(false);
          mine = false;
        }
      } else if (active() && (event === 'seeked' || Date.now() - lastSave > 1000)) publish(true);
    }, true);
  }

  let prompt;
  function hidePrompt() { prompt?.remove(); prompt = null; }
  function resumePrompt(ms) {
    hidePrompt();
    const b = document.createElement('button');
    prompt = b;
    b.type = 'button';
    b.dataset.resonanceResume = '';
    b.textContent = '▷  Resume · ' + Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');
    Object.assign(b.style, { position:'fixed', bottom:'max(78px,12vh)', left:'50%', transform:'translateX(-50%)',
      zIndex:2147483646, border:'1px solid #e7cb96', background:'#181523', color:'#fff2da', borderRadius:'24px',
      font:'500 15px system-ui', padding:'12px 20px', cursor:'pointer', whiteSpace:'nowrap' });
    b.onclick = () => { hidePrompt(); port.play(); };
    // On the first palace visit the threshold hides all other body children.
    (document.querySelector('.threshold[role=dialog]') || document.body).append(b);
    setTimeout(() => { if (prompt === b) hidePrompt(); }, 15000);
  }
  function refresh() {
    if (!waiting || active() || port.private?.()) return;
    const { data, resume } = waiting;
    if (Date.now() - data.at > (resume ? 60000 : 1800000)) { waiting = null; return; }
    const i = port.ids().findIndex(v => normalize(v) === data.id);
    if (i < 0) return;
    waiting = null;
    lastSeen = data.at;
    prepared = data.id;
    port.select(i, data.ms / 1000);
    if (resume && !audio()?.muted) {
      if (!document.hidden) port.play();
      setTimeout(() => {
        if (prepared === data.id && !active() && id() === data.id) resumePrompt(data.ms);
      }, 450);
    }
  }
  function prepare(data, resume) {
    if (!valid(data) || !data.id || active() || port.private?.()) return;
    waiting = { data, resume };
    refresh();
  }
  function focus() {
    const data = read();
    if (!document.hidden && !active() && data && data.owner !== owner && data.at > lastSeen && !waiting && !prompt)
      prepare(data, false);
  }
  addEventListener('focus', focus);
  document.addEventListener('visibilitychange', focus);
  addEventListener('pageshow', e => { if (e.persisted) arrive(); });
  // WebKit can start the next document before pagehide during a slow load.
  // Save intent early without interrupting playback or prompting on navigation.
  addEventListener('beforeunload', () => {
    if (!mine || !active()) return;
    try { sessionStorage.setItem(sessionKey, JSON.stringify(snapshot(true))); } catch {}
  });
  addEventListener('pagehide', () => {
    if (!mine && !active()) {
      if (port.busy?.()) stop();
      return;
    }
    const data = snapshot(active());
    publish(false);
    try { sessionStorage.setItem(sessionKey, JSON.stringify(data)); } catch { /* optional */ }
    stop();
  });

  // A transfer lives only in the URL fragment and is consumed before normal route handling.
  function arrive() {
    const m = location.hash.match(/^#rs1=([a-f0-9]{64})[.](\d{1,8})[.]([01])[.](\d{13})$/);
    const departed = read(true), latest = read();
    if (m) {
      try { history.replaceState(history.state, '', location.pathname + location.search); } catch {}
      const data = { id:m[1], ms:Number(m[2]), playing:m[3]==='1', at:Number(m[4]), owner:'link' };
      if (valid(data) && Math.abs(Date.now() - data.at) < 60000) {
        prepare(data, data.playing);
        return;
      }
    }
    if (departed && (departed.site !== port.site || port.reload) && Date.now()-departed.at < 30000 &&
        (!latest || departed.owner === latest.owner)) {
      prepare(departed, departed.playing);
    } else if (latest && latest.owner !== owner && latest.site !== port.site) prepare(latest, false);
  }
  function send(url) {
    const state = snapshot(active());
    if (!state.id || !valid(state)) return url;
    const other = read();
    if (other?.playing && other.owner !== owner && !active() && Date.now()-other.at<6000)
      return url;
    publish(false);
    stop();
    return url + '#rs1=' + state.id + '.' + state.ms + '.' + Number(state.playing) + '.' + state.at;
  }
  const menu = document.createElement('select');
  menu.dataset.resonanceTravel = '';
  menu.setAttribute('aria-label','Continue listening on another site');
  menu.title = 'Continue listening on another site';
  menu.add(new Option('Continue on…', ''));
  for (const [name, [title]] of Object.entries(sites))
    if (name !== port.site) menu.add(new Option(title, name));
  Object.assign(menu.style, { display:'block', maxWidth:'100%', width:'auto', minHeight:'36px', margin:'10px 0',
    font:'500 14px system-ui', padding:'6px 10px', color:'#f9ecda', backgroundColor:'#1b1726',
    border:'1px solid #aa97b477', borderRadius:'16px', cursor:'pointer', colorScheme:'dark' });
  menu.onchange = () => {
    const dest = sites[menu.value];
    menu.selectedIndex = 0;
    if (dest) location.assign(send(dest[1]));
  };
  port.mount(menu);
  const cancelPending = () => { waiting = null; prepared = null; hidePrompt(); };
  for (const control of port.controls || []) {
    control?.addEventListener('change', cancelPending);
  }
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href]');
    if (!a || a.hasAttribute('download') || a.hash || !active()) return;
    if (!Object.entries(sites).some(([name, [, url]]) => name !== port.site && url === a.href)) return;
    const original = a.getAttribute('href');
    a.href = send(a.href);
    setTimeout(() => a.setAttribute('href', original), 0);
  });
  // The optional browser companion connects tabs opened independently on different origins.
  // Incoming messages may prepare a recording or relinquish ownership, never start audio.
  document.addEventListener(key + '.in', event => {
    let data;
    try { data = JSON.parse(event.detail); } catch { return; }
    if (!valid(data) || data.owner === owner) return;
    if (!data.reply && (!remote || data.at >= remote.at)) remote = data;
    receive(data);
    if (!data.reply && !active() && !waiting && data.at > lastSeen && read()?.owner === data.owner &&
        (lastSeen === 0 || (prepared && !prompt && data.id !== prepared && id() === prepared)))
      prepare(data, false);
  });
  arrive();
  document.dispatchEvent(new Event(key + '.hello'));
  return { refresh };
}
