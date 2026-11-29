/* Per-image reward progress regression tests.
 * Real gallery.js and ZIP parser; minimal DOM and asynchronous IDB test double.
 * These checks do not validate native IndexedDB, browser layout or Safari.
 * Usage: node tests/test_gallery_progress.cjs
 */
'use strict';
const assert = require('node:assert/strict');
const { fixture, until, feed, JSZip } = require('./test_gallery_sync.cjs');
const DURATION = 360000;
const START = 1000000;

// Distinct, tiny PNG-format byte fixtures. This model harness intentionally
// skips Canvas decoding; browser tests use real decoded images separately.
const imageBytes = i => Buffer.from([137,80,78,71,13,10,26,10,1,2,3,i]);
const items = progress => progress.map((ms, i) => ({
  id: 'img-' + i.toString(16).padStart(8, '0') + '-12', mime: 'image/png', ms,
  favorite: i === 0
}));
function seed(progress, bankMs = 0) {
  const list = items(progress);
  return new Map([
    ['meta', new Map([['state', { items: list, bankMs, lastEnd: START, enabled: true }]])],
    ['images', new Map(list.map((item, i) => [item.id, new Blob([imageBytes(i)], { type:'image/png' })]))]
  ]);
}
async function create(progress, opts = {}, disk = seed(progress)) {
  const h = fixture('index.html', {}, feed([]), disk, opts);
  await until(() => h.context.EarGallery.loaded, 'gallery ready');
  h.element('galleryCollectionPanel').hidden = true;
  return h;
}
const snapshot = async h => JSON.stringify(await h.state());
const progressOf = async h => Array.from((await h.state()).items, item => item.ms);
const descendants = element => [element, ...element.children.flatMap(descendants)];
const visibleText = element => descendants(element).map(el => el.textContent || '').join(' ');
function assertActive(h, ms) {
  assert.equal(h.element('galleryPreview').hidden, false, 'active preview visible');
  assert.equal(h.element('galleryTrack').hidden, false, 'active progress track visible');
  const percent = ms === DURATION ? '100' : (ms / DURATION * 100).toFixed(1);
  assert(h.element('galleryProgressTime').textContent.includes(percent + '%'),
    'visible percentage matches current image progress: ' + percent + '%');
}
function assertComplete(h) {
  assert.equal(h.element('galleryPreview').hidden, true, 'completed queue has no active image preview');
  assert.equal(h.element('galleryTrack').hidden, true, 'completed queue has no synthetic progress bar');
  assert(!h.element('galleryProgressTime').textContent.includes('%'), 'completed queue has no active percentage');
  assert(!h.element('galleryImage').src, 'previous preview source is released');
}

async function independentProgress() {
  let h = await create([0, 0, 0]);
  try {
    h.context.EarGallery.setPractice(true, false);
    assertActive(h, 0);
    assert.deepEqual(await progressOf(h), [0, 0, 0]);
    await h.context.EarGallery.credit(START, START + 15000);
    assert.deepEqual(await progressOf(h), [15000, 0, 0]);
    assertActive(h, 15000);
    await h.context.EarGallery.credit(START + 15000, START + DURATION + 7000);
    assert.deepEqual(await progressOf(h), [DURATION, 7000, 0], 'overflow only reaches the next image');
    h.context.EarGallery.setPractice(false, false);
    h.context.EarGallery.setPractice(true, false);
    assertActive(h, 7000);
    // Repeated overlapping reports cannot spend the same second twice.
    await h.context.EarGallery.credit(START, START + DURATION + 7000);
    assert.deepEqual(await progressOf(h), [DURATION, 7000, 0]);
    const before = await snapshot(h), disk = h.context.__galleryDisk;
    h.dispose(); h = await create([], {}, disk);
    assert.equal(await snapshot(h), before, 'reload preserves every image progress');
    h.context.EarGallery.setPractice(true, false);
    assertActive(h, 7000);
    console.log('PASS per-image zero/partial/overflow/overlap/reload progress');
  } finally { h.dispose(); }
}

async function readOnlyGallery() {
  const h = await create([DURATION, 15000, 0]);
  try {
    const before = await snapshot(h);
    h.element('galleryCollection').click();
    await until(() => h.element('galleryCollectionGrid').children.length === 1, 'unlocked Collection');
    const unlockedTile = h.element('galleryCollectionGrid').children[0];
    assert(visibleText(unlockedTile).includes('100%'), 'unlocked tile has its own progress');
    unlockedTile.click();
    await until(() => h.element('galleryDetail').attrs.has('open'), 'unlocked detail');
    h.element('galleryClose').click();
    h.element('galleryShowFav').click();
    await until(() => h.element('galleryCollectionGrid').children.length === 1, 'favorite filter');
    h.element('galleryShowWaiting').click();
    await until(() => h.element('galleryCollectionGrid').children.length === 2, 'waiting filter');
    const waitingTiles = h.element('galleryCollectionGrid').children;
    assert(visibleText(waitingTiles[0]).includes('4.2%'), 'partial tile has its own percentage');
    assert(/\b0(?:\.0)?%/.test(visibleText(waitingTiles[1])), 'unstarted tile remains zero');
    for (const tile of waitingTiles) {
      tile.click();
      assert(!h.element('galleryDetail').attrs.has('open'), 'waiting image cannot open an unlocked detail');
      for (const img of descendants(tile).filter(el => el.tagName === 'IMG' && el.src)) {
        assert(img.hidden || /^blur\((?!0(?:px)?\))/.test(img.style.filter || ''), 'waiting artwork stays concealed');
      }
    }
    h.element('galleryShowAll').click();
    await until(() => h.element('galleryCollectionGrid').children.length === 1, 'all unlocked filter');
    h.element('galleryCollection').click();
    h.context.EarGallery.render();
    h.context.EarGallery.setPractice(true, false);
    assertActive(h, 15000);
    assert.equal(await snapshot(h), before, 'opening/filtering/viewing/closing Gallery cannot change progress');
    console.log('PASS Gallery/detail/filters read-only; individual waiting progress stays concealed');
  } finally { h.dispose(); }
}

async function completionSessionScope() {
  for (const nextMode of ['stop-restart', 'free-play']) {
    const h = await create([DURATION - 1000, 0, 0]);
    try {
      h.context.EarGallery.setPractice(true, false);
      await h.context.EarGallery.credit(START, START + 1000);
      // No three-second wait: exercise the formerly stale completion hold.
      assertActive(h, DURATION);
      if (nextMode === 'stop-restart') {
        h.context.EarGallery.setPractice(false, false);
        h.element('galleryCollection').click();
        h.context.EarGallery.setPractice(true, false);
      } else {
        h.context.EarGallery.setPractice(false, true);
      }
      assertActive(h, 0);
      assert.deepEqual(await progressOf(h), [DURATION, 0, 0]);
      console.log('PASS completion hold clears immediately across', nextMode);
    } finally { h.dispose(); }
  }
  // The storage update may finish after Stop and the next Start. It must
  // retain the earned progress without carrying a celebration into that run.
  let h = await create([DURATION - 1000, 0, 0]);
  try {
    h.context.EarGallery.setPractice(true, false);
    const pending = h.context.EarGallery.credit(START, START + 1000);
    h.context.EarGallery.setPractice(false, false);
    h.context.EarGallery.setPractice(true, false);
    await pending;
    assert.deepEqual(await progressOf(h), [DURATION, 0, 0]);
    assertActive(h, 0);
    console.log('PASS delayed credit cannot restore a previous session completion hold');
  } finally { h.dispose(); }
  h = await create([DURATION - 1000, 0, 0]);
  try {
    await h.context.EarGallery.credit(START, START + 1000);
    h.context.EarGallery.setPractice(true, false);
    assertActive(h, 0);
    assert.deepEqual(await progressOf(h), [DURATION, 0, 0]);
    console.log('PASS idle credit is retained without a stale100%celebration on Start');
  } finally { h.dispose(); }
}

async function completeQueue() {
  let h = await create([DURATION, DURATION, DURATION]);
  try {
    h.context.EarGallery.setPractice(true, false);
    assertComplete(h);
    const before = await snapshot(h);
    h.context.EarGallery.setPractice(false, false);
    h.element('galleryCollection').click();
    await until(() => h.element('galleryCollectionGrid').children.length === 3, 'completed Collection');
    h.context.EarGallery.setPractice(true, false);
    assertComplete(h);
    assert.equal(await snapshot(h), before);
    await h.context.EarGallery.credit(START, START + 60000);
    assert.equal((await h.state()).bankMs, 60000, 'training after queue completion remains saved');
    assertComplete(h);
    console.log('PASS exhausted queue has no active100%image; subsequent training stays banked');
  } finally { h.dispose(); }
}

async function lateImport() {
  const rows = [{ start: START, end: START + 375000 }, { start: START + 30000, end: START + 50000 }];
  let h = fixture('index.html', {}, feed([]), undefined, { rows });
  try {
    await until(() => h.context.EarGallery.loaded, 'history migration');
    assert.equal((await h.state()).bankMs, 375000, 'overlapping historical time counted once');
    const zip = new JSZip();
    for (let i = 0; i < 3; i++) zip.file(i + '.png', imageBytes(i));
    const pack = new Blob([await zip.generateAsync({ type:'nodebuffer' })], { type:'application/zip' });
    await h.context.EarGallery.importFile(pack);
    assert.deepEqual(await progressOf(h), [DURATION, 15000, 0]);
    let before = await snapshot(h);
    await h.context.EarGallery.importFile(pack);
    assert.equal(await snapshot(h), before, 'reimport does not duplicate banked time or progress');
    rows.push({ start: START + 375000, end: START + 376000 });
    h.context.dispatchEvent(new Event('pageshow'));
    await until(async () => (await h.state()).lastEnd === START + 376000, 'page reconciliation');
    assert.deepEqual(await progressOf(h), [DURATION, 16000, 0], 'pageshow applies only the newly recorded second');
    before = await snapshot(h);
    const disk = h.context.__galleryDisk;
    h.dispose(); h = fixture('index.html', {}, feed([]), disk, { rows });
    await until(() => h.context.EarGallery.loaded, 'reloaded history');
    assert.equal(await snapshot(h), before, 'startup does not reapply historical credit');
    h.context.EarGallery.setPractice(true, false);
    assertActive(h, 16000);
    console.log('PASS late import honors historical training once, including reimport/pageshow/reload');
  } finally { h.dispose(); }
}

(async () => {
  await independentProgress();
  await readOnlyGallery();
  await completionSessionScope();
  await completeQueue();
  await lateImport();
})().catch(error => { console.error(error); process.exitCode = 1; });
