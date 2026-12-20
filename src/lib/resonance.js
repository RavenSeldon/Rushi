// BEN.MD · Resonance v1. Vendored with the player. Only data crosses sites.
function resonanceCatalog() {
  const root = location.hostname === 'benamuwo.me'
    ? new URL('/resonance/', location.origin)
    : new URL('https://ravenseldon.github.io/Resonance/');
  const key = 'ben.resonance.catalog.v1';
  const tracks = [];
  const ids = new Set();
  function decode(data) {
    if (data?.version !== 1 || !Array.isArray(data.tracks) || !data.tracks.length || data.tracks.length > 2000) throw Error('Invalid catalog');
    const unique = new Set();
    return data.tracks.map(({id, ext, artist, title}) => {
      if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id) || unique.has(id) ||
          !['mp3','m4a'].includes(ext) || [artist,title].some(s => typeof s !== 'string' || !s.trim() || s.length > 120)) throw Error('Invalid song');
      unique.add(id);
      return { id: 'rs-' + id, artist, title, ext, src: new URL('audio/' + id + '.' + ext, root).href };
    });
  }
  // Additions never reorder a running playlist. Retirements take effect next visit.
  function append(list) {
    const added = list.filter(t => !ids.has(t.id));
    added.forEach(t => { ids.add(t.id); tracks.push(t); });
    return added;
  }
  try { append(decode(JSON.parse(localStorage.getItem(key)))); } catch { /* optional */ }
  function watch(accept) {
    let busy = false, last = 0;
    async function refresh() {
      if (busy || document.hidden || Date.now() - last < 10000) return;
      busy = true; last = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const response = await fetch(new URL('library.json', root), {
          signal: controller.signal, cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer'
        });
        if (!response.ok) return;
        const data = await response.json();
        const added = append(decode(data));
        try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* optional */ }
        if (added.length) accept(added);
      } catch { /* Local playlist and active audio remain intact. */ }
      finally { clearTimeout(timer); busy = false; }
    }
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('pageshow', refresh);
    setInterval(refresh, 90000);
  }
  return { tracks, watch };
}

export { resonanceCatalog };
