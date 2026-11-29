/* Per-image deletion and credit conservation. Uses the shared asynchronous IDB
 * test double and minimal DOM; this is not a native-browser persistence test.
 * Optional first argument supplies a private gallery.js candidate for review.
 */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {fixture,until,feed,JSZip}=require('./test_gallery_sync.cjs');
const source=process.argv[2]?fs.readFileSync(process.argv[2],'utf8'):undefined;
const copy=x=>JSON.parse(JSON.stringify(x));
const total=s=>[...s.items,...(s.deletedImages||[])].reduce((n,x)=>n+x.ms,0)+(s.bankMs||0);
async function imagePack(n,tag=0){const zip=new JSZip();for(let i=0;i<n;i++)zip.file(`image-${tag}-${i}.png`,Buffer.from([137,80,78,71,13,10,26,10,1,2,3,4,tag,i]));return new Blob([await zip.generateAsync({type:'uint8array'})]);}
async function setup(rows=[],persisted){const h=fixture('index.html',{},feed([]),persisted,{base:'file:///ear_trainer/',rows,source});h.context.confirm=()=>true;await until(()=>h.context.EarGallery.loaded,'gallery setup');return h;}
async function deleteFirstUnlocked(h){const count=(await h.state()).items.length;h.element('galleryCollectionPanel').hidden=true;h.element('galleryCollection').click();await until(()=>h.element('galleryCollectionGrid').children.length>0,'collection image');h.element('galleryCollectionGrid').children[0].click();await until(()=>h.element('galleryDetail').attrs.has('open'),'image detail');h.element('galleryDeleteImage').click();await until(async()=>(await h.state()).items.length===count-1,'delete image');}
async function manifest(blob){const zip=await JSZip.loadAsync(await blob.arrayBuffer());return JSON.parse(await zip.file('manifest.json').async('text'));}
async function withManifest(blob,edit){const zip=await JSZip.loadAsync(await blob.arrayBuffer());const m=JSON.parse(await zip.file('manifest.json').async('text'));edit(m);zip.file('manifest.json',JSON.stringify(m));return new Blob([await zip.generateAsync({type:'uint8array'})]);}

(async()=>{
 const pack=await imagePack(3);
 let h=await setup([{start:1000,end:481000}]);
 let removedId,oldBankBackup,newBackup,beforeDeletionBackup;
 try{
  oldBankBackup=await h.context.EarGallery.exportBackup();
  await h.context.EarGallery.importFile(pack);
  let s=await h.state();assert.deepEqual(copy(s.items.map(x=>x.ms)),[360000,120000,0]);removedId=s.items[0].id;
  beforeDeletionBackup=await h.context.EarGallery.exportBackup();
  await deleteFirstUnlocked(h);
  s=await h.state();assert.deepEqual(copy(s.items.map(x=>x.ms)),[120000,0]);assert.equal(total(s),480000,'deleting bytes must not erase consumed credit');assert.deepEqual(copy(s.deletedImages),[{id:removedId,ms:360000}]);
  assert.equal(h.context.__galleryDisk.get('images').has(removedId),false,'image bytes are removed, receipt remains');
  const afterDelete=copy(s);
  await h.context.EarGallery.importFile(oldBankBackup);
  assert.deepEqual(copy(await h.state()),afterDelete,'old bank backup must not award the deleted image’s time again');
  const duplicate=await h.context.EarGallery.importFile(pack);assert.equal(duplicate.n,0);assert.equal(duplicate.d,3);assert.deepEqual(copy(await h.state()),afterDelete,'ordinary reimport must not resurrect deleted image');
  await h.context.EarGallery.importFile(beforeDeletionBackup);assert.deepEqual(copy(await h.state()),afterDelete,'older backup must not resurrect deleted image or refund its credit');
  await h.context.EarGallery.credit(481000,541000);s=await h.state();assert.deepEqual(copy(s.items.map(x=>x.ms)),[180000,0]);assert.equal(total(s),540000);
  await h.context.EarGallery.importFile(oldBankBackup);assert.equal(total(await h.state()),540000);
  newBackup=await h.context.EarGallery.exportBackup();const m=await manifest(newBackup);assert.equal(m.version,2);assert.equal(m.totalCreditMs,540000);assert.deepEqual(m.deletedImages,[{id:removedId,ms:360000}]);
  console.log('PASS deleted unlocked images retain consumed time; ordinary packs and old backups do not resurrect or refund them.');
 }finally{h.dispose();}

 h=await setup();
 try{
  await h.context.EarGallery.importFile(newBackup);let s=await h.state();assert.equal(total(s),540000);assert.equal(s.items.length,2);assert.equal(s.items.some(x=>x.id===removedId),false);assert.equal(s.deletedImages[0].id,removedId);
  const restored=copy(s);await h.context.EarGallery.importFile(newBackup);await h.context.EarGallery.importFile(oldBankBackup);await h.context.EarGallery.importFile(pack);assert.deepEqual(copy(await h.state()),restored,'receipts survive restore and repeated backup/pack merge');
  const disk=h.context.__galleryDisk;h.dispose();h=await setup([],disk);assert.deepEqual(copy(await h.state()),restored,'receipts and independent progress survive module recreation');
  const bad=await withManifest(newBackup,m=>{m.deletedImages[0].ms=360001;});await assert.rejects(h.context.EarGallery.importFile(bad));assert.deepEqual(copy(await h.state()),restored,'bad receipt cannot partially mutate state');
  console.log('PASS receipt backup/export/restore/reload is idempotent and validates imported credit.');
 }finally{h.dispose();}

 // A newer deletion backup also wins over matching live images on another
 // local installation. It preserves the time already spent there.
 h=await setup();
 try{
  await h.context.EarGallery.importFile(beforeDeletionBackup);assert.equal((await h.state()).items.length,3);
  await h.context.EarGallery.importFile(newBackup);let s=await h.state();assert.equal(s.items.length,2);assert.equal(s.items.some(x=>x.id===removedId),false);assert.equal(total(s),540000);
  const once=copy(s);await h.context.EarGallery.importFile(newBackup);assert.deepEqual(copy(await h.state()),once);
  console.log('PASS deletion receipts merge by image ID and consume credit once.');
 }finally{h.dispose();}

 h=await setup([{start:1000,end:481000}]);
 try{
  await h.context.EarGallery.importFile(pack);const waiting=(await h.state()).items.slice(1).map(x=>x.id);
  h.element('galleryClearWaiting').click();await until(async()=>(await h.state()).items.length===1,'clear waiting images');let s=await h.state();assert.equal(s.bankMs,120000);assert.equal(total(s),480000);assert.equal(s.deletedImages.length,2);assert(s.deletedImages.every(x=>x.ms===0));assert(waiting.every(id=>!h.context.__galleryDisk.get('images').has(id)));
  const cleared=copy(s);await h.context.EarGallery.importFile(pack);assert.deepEqual(copy(await h.state()),cleared,'cleared pack must not immediately reappear');
  await h.context.EarGallery.importFile(await imagePack(1,9));s=await h.state();assert.deepEqual(copy(s.items.map(x=>x.ms)),[360000,120000]);assert.equal(s.bankMs,0);assert.equal(total(s),480000);
  await h.context.EarGallery.importFile(await h.context.EarGallery.exportBackup());assert.equal(total(await h.state()),480000,'refunded partial time cannot be counted twice');
  console.log('PASS clearing waiting images refunds partial progress once for genuinely new images.');
 }finally{h.dispose();}

 // A waiting-image deletion on a second installation cannot refund a picture
 // that this installation already finished.
 h=await setup([{start:1000,end:361000}]);
 try{
  const one=await imagePack(1,11);await h.context.EarGallery.importFile(one);const earlier=await h.context.EarGallery.exportBackup();
  const other=await setup();let waitingDeletion;try{await other.context.EarGallery.importFile(one);other.element('galleryClearWaiting').click();await until(async()=>(await other.state()).items.length===0,'other waiting deletion');waitingDeletion=await other.context.EarGallery.exportBackup();}finally{other.dispose();}
  await h.context.EarGallery.importFile(waitingDeletion);let s=await h.state();assert.equal(s.items.length,0);assert.equal(s.deletedImages[0].ms,360000);assert.equal(s.bankMs,0);assert.equal(total(s),360000);
  await h.context.EarGallery.importFile(earlier);s=await h.state();assert.equal(s.items.length,0);assert.equal(s.bankMs,0);assert.equal(total(s),360000);
  console.log('PASS merging waiting-deletion receipts never refunds already completed local pictures.');
 }finally{h.dispose();}

 h=await setup([{start:1000,end:361000}]);
 try{
  const one=await imagePack(1,10);await h.context.EarGallery.importFile(one);await deleteFirstUnlocked(h);const s=await h.state();assert.equal(s.items.length,0);assert.equal(s.bankMs,0);assert.equal(total(s),360000);assert.equal(h.element('galleryBackup').disabled,false,'receipt-only ledger can be backed up');
  const receiptOnly=await h.context.EarGallery.exportBackup();const m=await manifest(receiptOnly);assert.equal(m.images.length,0);assert.equal(m.deletedImages.length,1);assert.equal(m.totalCreditMs,360000);
  const fresh=await setup();try{await fresh.context.EarGallery.importFile(receiptOnly);await fresh.context.EarGallery.importFile(one);assert.equal((await fresh.state()).items.length,0);assert.equal(total(await fresh.state()),360000);}finally{fresh.dispose();}
  console.log('PASS receipt-only ledgers remain exportable and retain consumed credit after restore.');
 }finally{h.dispose();}

 const hugeState={items:[],bankMs:0,enabled:true,lastEnd:1,deletedImages:Array.from({length:10000},(_,i)=>({id:`img-00000000-${i+1000}`,ms:360000}))};
 const hugeDisk=new Map([['meta',new Map([['state',hugeState]])],['images',new Map()]]);
 h=await setup([],hugeDisk);
 try{await assert.rejects(h.context.EarGallery.exportBackup(),/backup metadata size/);assert.equal((await h.state()).deletedImages.length,10000);console.log('PASS export refuses metadata beyond the import limit without changing the ledger.');}finally{h.dispose();}

 // Version-1 backups produced before deletion receipts remain importable.
 h=await setup();
 try{
  const legacy=await withManifest(beforeDeletionBackup,m=>{m.version=1;delete m.deletedImages;});await h.context.EarGallery.importFile(legacy);const s=await h.state();assert.deepEqual(copy(s.items.map(x=>x.ms)),[360000,120000,0]);assert.equal(total(s),480000);
  console.log('PASS old version-1 gallery backups remain compatible.');
 }finally{h.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
