/* Gallery feed regression tests. Native Node ZIP/crypto/streams; minimal DOM and
 * the existing asynchronous IDB test double. No browser navigation or network.
 * This verifies sync logic, not real browser storage, audio, layout or SW updates.
 * Usage: node tests/test_gallery_sync.cjs /absolute/path/to/image-pack.zip
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto, createHash } = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const JSZip = require(path.join(ROOT, 'vendor/jszip.min.js'));
const PACK = process.argv[2] || path.resolve(ROOT, 'gallery/2026-11-29_Image_Blind_Box_v6.zip');
const SOURCE = fs.readFileSync(path.join(ROOT, 'gallery.js'), 'utf8');
const IDB_SOURCE = fs.readFileSync(path.join(__dirname, 'gallery-memory-idb.js'), 'utf8')
  .replace('stores=new Map()', 'stores=window.__seedGalleryDisk||new Map()');
const BASE = 'https://ear-trainer.test/ear_trainer/';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const packEntry = (id, file, bytes) => ({ id, file, bytes: bytes.length, sha256: hash(bytes) });
const feed = packs => ({ format: 'ear-trainer-gallery-feed', version: 1, packs });

async function until(predicate, message, timeout = 10000) {
  const end = Date.now() + timeout;
  while (!await predicate()) {
    if (Date.now() >= end) throw new Error('Timed out: ' + message);
    await sleep(5);
  }
}

class Element extends EventTarget {
  constructor(tagName = 'div') {
    super();
    this.tagName = tagName.toUpperCase();
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.textContent = '';
    this.style = {};
    this.dataset = {};
    this.classList = { toggle() {} };
    this.children = [];
    this.attrs = new Map();
  }
  replaceChildren(...children) { this.children = children; }
  append(...children) { this.children.push(...children); }
  setAttribute(key, value) { this.attrs.set(key, value); this[key] = value; }
  removeAttribute(key) { this.attrs.delete(key); delete this[key]; }
  click() { this.onclick?.({ target: this }); }
  remove() {}
}

function fixture(entry, files, initialFeed, persisted, opts={}) {
  const base=opts.base||BASE;
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const document = new EventTarget();
  Object.assign(document, {
    readyState: 'complete', hidden: false,
    documentElement: { lang: 'en', dataset: entry.startsWith('single-file/') ? { single: '1' } : {} },
    getElementById: element, createElement: tagName => new Element(tagName), body: new Element()
  });
  const events = new EventTarget(), timers = new Set(), intervals = new Set();
  const f = { files, manifest: initialFeed, requests: [], manifestStatus: 200,
    status: {}, override: {}, holdFile: null, holdKind: null, pending: 0, aborted: 0 };
  const abortError = () => new DOMException('Cancelled', 'AbortError');
  async function fakeFetch(input, options = {}) {
    const url = new URL(String(input));
    if(url.hostname==='api.github.com'){assert.equal(options.credentials,'omit');f.requests.push('github-list');return new Response(JSON.stringify(opts.github||[]),{status:opts.githubStatus||200});}
    assert.equal(url.origin + url.pathname.slice(0, url.pathname.lastIndexOf('/') + 1), base + 'gallery/');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.credentials, 'same-origin');
    const name = decodeURIComponent(url.pathname.split('/').at(-1));
    f.requests.push(name);
    if (options.signal?.aborted) throw abortError();
    if (name === 'manifest.json') return new Response(JSON.stringify(f.manifest), { status: f.manifestStatus });
    if (f.status[name]) return new Response('', { status: f.status[name] });
    const bytes = f.override[name] || f.files[name];
    if (!bytes) return new Response('', { status: 404 });
    if (name === f.holdFile && f.holdKind === 'headers') {
      f.pending++;
      return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          f.pending--; f.aborted++; reject(abortError());
        }, { once: true });
      });
    }
    if (name === f.holdFile && f.holdKind === 'body') {
      f.pending++;
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(bytes.subarray(0, 8)));
          options.signal.addEventListener('abort', () => {
            f.pending--; f.aborted++; controller.error(abortError());
          }, { once: true });
        }
      }));
    }
    return new Response(bytes);
  }
  const context = vm.createContext({
    document, location: new URL(base + entry), console, JSZip,
    Blob, Response, ReadableStream, URL, TextEncoder, TextDecoder,
    DOMException, Event, AbortController, crypto: webcrypto, structuredClone,
    setTimeout(fn, ms) { const timer = setTimeout(fn, ms); timers.add(timer); return timer; },
    clearTimeout(timer) { clearTimeout(timer); timers.delete(timer); },
    setInterval(fn, ms) { const timer = setInterval(fn, ms); intervals.add(timer); return timer; },
    clearInterval(timer) { clearInterval(timer); intervals.delete(timer); },
    fetch: fakeFetch,
    indexedDB: { open() { throw new Error('Unexpected non-gallery database'); } },
    TrainingTracker: { pause() {}, galleryIntervals:()=>opts.rows||[] },
    addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    __seedGalleryDisk: persisted
  });
  context.window = context;
  vm.runInContext(IDB_SOURCE, context, { filename: 'gallery-memory-idb.js' });
  vm.runInContext(opts.source || SOURCE, context, { filename: 'gallery.js' });
  return {
    context, f, document, element,
    state: () => context.EarGallery.readState(),
    count: name => f.requests.filter(item => item === name).length,
    dispose() {
      for (const timer of timers) clearTimeout(timer);
      for (const timer of intervals) clearInterval(timer);
      for (const el of elements.values()) if (typeof el.src === 'string' && el.src.startsWith('blob:')) URL.revokeObjectURL(el.src);
    }
  };
}

async function run(entry, files, packs) {
  let h = fixture(entry, files, feed([packs[0]]));
  try {
    await until(async () => h.context.EarGallery.loaded && !h.context.EarGallery.busy &&
      (await h.state()).remotePacks?.includes(packs[0].id), 'initial automatic import');
    let state = await h.state();
    assert.equal(state.items.length, 10);
    assert(state.items.every(item => item.ms === 0));
    assert.equal(h.count(packs[0].file), 1);
    assert.equal(h.element('galleryProgress').hidden, true);
    assert.equal(h.element('galleryCollectionGrid').children.length, 0);
    assert.equal(h.element('galleryImage').src, undefined);

    const now = Date.now();
    await h.context.EarGallery.credit(now - 120000, now);
    const before = await h.state();
    assert.equal(before.items[0].ms, 120000);
    await h.context.EarGallery.syncRemote();
    assert.deepEqual(await h.state(), before);
    assert.equal(h.count(packs[0].file), 1, 'completed pack must not download again');

    // Reject a malformed feed before fetching any of its new entries.
    h.f.manifest = feed([packs[0], { ...packs[1], file: '../outside.zip' }]);
    await h.context.EarGallery.syncRemote();
    assert.deepEqual(await h.state(), before);
    assert.equal(h.count(packs[1].file), 0);

    // Exact byte size, SHA-256, HTTP errors, and offline feed all preserve progress.
    h.f.manifest = feed([packs[0], { ...packs[1], bytes: packs[1].bytes + 1 }]);
    await h.context.EarGallery.syncRemote();
    assert.deepEqual(await h.state(), before);
    h.f.manifest = feed([packs[0], { ...packs[1], bytes: packs[1].bytes - 1 }]);
    await h.context.EarGallery.syncRemote();
    assert.deepEqual(await h.state(), before);
    h.f.manifest = feed(packs.slice(0, 2));
    const corrupt = Buffer.from(files[packs[1].file]); corrupt[corrupt.length - 1] ^= 1;
    h.f.override[packs[1].file] = corrupt;
    await h.context.EarGallery.syncRemote();
    assert.deepEqual(await h.state(), before);
    delete h.f.override[packs[1].file];
    h.f.status[packs[1].file] = 503;
    await h.context.EarGallery.syncRemote();
    assert.deepEqual(await h.state(), before);
    delete h.f.status[packs[1].file];
    h.f.manifestStatus = 503;
    await h.context.EarGallery.syncRemote();
    assert.deepEqual(await h.state(), before);
    assert.equal(h.context.EarGallery.busy, false);
    h.f.manifestStatus = 200;

    assert.equal(await h.context.EarGallery.syncRemote(), true);
    state = await h.state();
    assert.equal(state.items.length, 11);
    assert.deepEqual(state.items.slice(0, 10), before.items);
    assert.equal(state.items[10].ms, 0);
    assert(state.remotePacks.includes(packs[1].id));
    assert.equal(h.count(packs[0].file), 1);

    // Recreate the module against retained storage: same images/progress, no ZIP refetch.
    const disk = h.context.__galleryDisk, kept = state;
    h.dispose();
    h = fixture(entry, files, feed(packs.slice(0, 2)), disk);
    await until(() => h.context.EarGallery.loaded, 'restored metadata');
    await sleep(25);
    await h.context.EarGallery.syncRemote();
    assert.deepEqual(await h.state(), kept);
    assert.equal(h.count(packs[0].file), 0);
    assert.equal(h.count(packs[1].file), 0);

    // Starting practice cancels an outstanding network request, without locking Start.
    h.f.manifest = feed(packs.slice(0, 3));
    h.f.holdFile = packs[2].file; h.f.holdKind = 'headers';
    let running = h.context.EarGallery.syncRemote();
    await until(() => h.f.pending === 1, 'pending ZIP headers');
    assert.equal(h.context.EarGallery.busy, false);
    h.context.EarGallery.setPractice(true, false);
    await running;
    assert.equal(h.f.aborted, 1);
    assert.deepEqual(await h.state(), kept);
    let requests = h.f.requests.length;
    assert.equal(await h.context.EarGallery.syncRemote(), false);
    assert.equal(h.f.requests.length, requests);
    h.context.EarGallery.setPractice(false, true);
    assert.equal(await h.context.EarGallery.syncRemote(), false);
    assert.equal(h.f.requests.length, requests, 'Free Play must not fetch');

    h.f.manifest = feed(packs.slice(0, 2)); h.f.holdFile = null;
    h.context.EarGallery.setPractice(false, false);
    await sleep(25);
    h.f.manifest = feed(packs.slice(0, 3));
    h.f.holdFile = packs[2].file; h.f.holdKind = 'body';
    running = h.context.EarGallery.syncRemote();
    await until(() => h.f.pending === 1, 'pending ZIP body');
    h.context.EarGallery.setPractice(false, true);
    await running;
    assert.equal(h.f.aborted, 2);
    assert.deepEqual(await h.state(), kept);

    // Backgrounding after download but before persistence must not mark a pack done.
    h.f.manifest = feed(packs.slice(0, 2)); h.f.holdFile = null;
    h.context.EarGallery.setPractice(false, false);
    await sleep(25);
    let releaseParse, parsing = false;
    const gate = new Promise(resolve => { releaseParse = resolve; });
    h.context.JSZip = { loadAsync: async (...args) => {
      parsing = true; await gate; return JSZip.loadAsync(...args);
    } };
    h.f.manifest = feed(packs.slice(0, 3));
    running = h.context.EarGallery.syncRemote();
    await until(() => parsing && h.context.EarGallery.busy, 'validated import phase');
    assert.equal(h.element('galleryImport').disabled, true);
    h.document.hidden = true;
    h.document.dispatchEvent(new Event('visibilitychange'));
    releaseParse();
    await running;
    assert.equal(h.context.EarGallery.busy, false);
    assert.deepEqual(await h.state(), kept);
    h.context.JSZip = JSZip;
    h.document.hidden = false;
    h.document.dispatchEvent(new Event('visibilitychange'));
    assert.equal(await h.context.EarGallery.syncRemote(), true);
    state = await h.state();
    assert.equal(state.items.length, 12);
    assert.deepEqual(state.items.slice(0, 11), kept.items);

    // Disabling rewards stops sync; re-enabling discovers the next pack automatically.
    h.element('galleryEnabled').onchange({ target: { checked: false } });
    await until(async () => !(await h.state()).enabled, 'disable');
    h.f.manifest = feed(packs);
    requests = h.f.requests.length;
    assert.equal(await h.context.EarGallery.syncRemote(), false);
    assert.equal(h.f.requests.length, requests);
    h.element('galleryEnabled').onchange({ target: { checked: true } });
    await until(async () => (await h.state()).remotePacks?.includes(packs[3].id), 'enable auto-import');
    state = await h.state();
    assert.equal(state.items.length, 13);
    assert.equal(state.items[0].ms, 120000);
    assert.equal(h.element('galleryCollectionGrid').children.length, 0);
    console.log('PASS', entry, 'real ZIP + checksum/length/HTTP rejection, incremental sync, retained progress, no spoilers, practice/free cancellation, import precommit abort, enable/disable');
  } finally { h.dispose(); }
}

async function lateImport(files,packs){
 const start=Date.now()-86400000, rows=[{start,end:start+840000},{start:start+60000,end:start+120000}];
 let h=fixture('index.html',files,feed([]),undefined,{rows});
 try{
  await until(()=>h.context.EarGallery.loaded,'initial migration');
  assert.equal((await h.state()).bankMs,840000);
  // Saved practice existed before any pack; 14 min maps to 2 full + 2 min.
  h.f.manifest=feed([packs[0]]);await until(async()=>{await h.context.EarGallery.syncRemote();return (await h.state()).items.length===10;},'late pack');
  let s=await h.state();assert.deepEqual(Array.from(s.items,x=>x.ms),[360000,360000,120000,0,0,0,0,0,0,0]);assert.equal(s.bankMs,0);
  await h.context.EarGallery.credit(start+840000,start+4200000);s=await h.state();assert(s.items.every(x=>x.ms===360000));assert.equal(s.bankMs,600000);
  const disk=h.context.__galleryDisk;h.dispose();h=fixture('index.html',files,feed([packs[0]]),disk,{rows});await until(()=>h.context.EarGallery.loaded,'reload credit');assert.equal((await h.state()).bankMs,600000);
  h.f.manifest=feed(packs.slice(0,3));await until(async()=>{await h.context.EarGallery.syncRemote();return (await h.state()).items.length===12;},'later packs');s=await h.state();assert.equal(s.items[10].ms,360000);assert.equal(s.items[11].ms,240000);assert.equal(s.bankMs,0);
  const backup=await h.context.EarGallery.exportBackup();await h.context.EarGallery.importFile(backup);assert.deepEqual(await h.state(),s);
  console.log('PASS late import: 14 minutes historical, 70 minutes total, retained excess, reload and backup deduplication');
 }finally{h.dispose();}
}
async function githubDiscovery(files,packs){
 const base='https://chochuki.github.io/ear_trainer/', bytes=files[packs[0].file];
 const gitSha=buf=>createHash('sha1').update(Buffer.from('blob '+buf.length+'\0')).update(buf).digest('hex');
 const opts={base,github:[{name:packs[0].file,type:'file',size:bytes.length,sha:gitSha(bytes)}]};
 let h=fixture('index.html',files,feed([]),undefined,opts);
 try{
  await until(async()=>h.context.EarGallery.loaded&&(await h.state()).items.length===10,'GitHub discovery');assert.equal(h.count('github-list'),1);assert.equal(h.count(packs[0].file),1);
  const s=await h.state();assert(s.remotePacks.includes('gh-'+gitSha(bytes)));await h.context.EarGallery.syncRemote();assert.equal(h.count(packs[0].file),1);
  // A new filename appears with no manifest changes; Pages still serving old bytes is rejected.
  const next=files[packs[1].file];opts.github.push({name:packs[1].file,type:'file',size:next.length,sha:gitSha(next)});
  const corrupt=Buffer.from(next);corrupt[corrupt.length-1]^=1;h.f.override[packs[1].file]=corrupt;await h.context.EarGallery.syncRemote();assert.deepEqual(await h.state(),s);
  delete h.f.override[packs[1].file];await h.context.EarGallery.syncRemote();assert.equal((await h.state()).items.length,11);assert.equal(h.count(packs[0].file),1);
  console.log('PASS GitHub directory discovery: no manifest edit, Git blob validation, retry after deployment, dedupe');
 }finally{h.dispose();}
}

if (require.main === module) (async () => {
  const original = fs.readFileSync(PACK), zip = await JSZip.loadAsync(original);
  const imageName = Object.keys(zip.files).find(name => /\.(jpe?g|png|webp)$/i.test(name));
  assert(imageName, 'pack must contain an image');
  const image = await zip.file(imageName).async('nodebuffer');
  const files = { 'pack_001.zip': original };
  for (let i = 2; i <= 4; i++) {
    const additional = new JSZip();
    additional.file('images/extra.jpg', Buffer.concat([image, Buffer.from('\0sync-fixture-' + i)]));
    files['pack_00' + i + '.zip'] = await additional.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
  }
  const packs = Object.entries(files).map(([name, bytes], i) => packEntry('fixture-pack-' + (i + 1), name, bytes));
  await run('index.html', files, packs);
  await run('single-file/index.html', files, packs);
  await lateImport(files,packs);
  await githubDiscovery(files,packs);

})().catch(error => { console.error(error); process.exitCode = 1; });

module.exports = { fixture, until, feed, packEntry, JSZip };
