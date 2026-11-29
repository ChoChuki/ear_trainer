/* Image rewards stay local. Hosted image packs can be downloaded while idle.
 * The shared training tracker supplies time, never scores. */
(function(root){
'use strict';
const DURATION=360000, MAX_ZIP=256*1024*1024, MAX_IMAGE=12*1024*1024, MAX_IMAGES=250;
const DB='ear-trainer-gallery-v1', $=id=>document.getElementById(id);
const blank=()=>({items:[],enabled:true,lastEnd:0});
let syncController=null, syncAgain=false, lastSync=0;
let dbPromise, state=blank(), loaded=false, busy=false, practice=false, free=false, queue=Promise.resolve(), status='', shownId=null, shownURL=null, imageToken=0, hold=null, holdTimer=null, collectionURLs=[], collectionPage=0, collectionToken=0, detailURL=null;
const copy={
 en:['Gallery','Import images (ZIP)','Collection','Image rewards','Unlocked','Waiting','Image','All images unlocked','Importing…','Added {n} images; {d} already present.','Cannot import this ZIP (invalid, too large, or storage unavailable).','Gallery storage unavailable.','Export gallery backup','Exporting…','Backup exported.','Cannot export gallery backup.','No unlocked images yet.','Close','Previous','Next','New image unlocked','Local images and progress · no cloud sync','6 minutes per image · no score requirement'],
 'zh-TW':['圖冊','匯入圖片（ZIP）','收藏','圖片獎勵','已解鎖','待解鎖','圖片','所有圖片已解鎖','正在匯入…','已新增 {n} 張；{d} 張已存在。','無法匯入 ZIP（格式錯誤、過大或儲存空間不足）。','圖冊儲存無法使用。','匯出圖冊備份','正在匯出…','已匯出備份。','無法匯出圖冊備份。','尚無已解鎖圖片。','關閉','上一頁','下一頁','新圖片已解鎖','圖片和進度僅存於本機，無雲端同步','每張 6 分鐘，與正確率無關'],
 ja:['ギャラリー','画像を読み込む（ZIP）','コレクション','画像報酬','解放済み','未解放','画像','全画像を解放しました','読み込み中…','{n} 枚追加、{d} 枚は登録済み。','ZIP を読み込めません（形式・容量・保存領域）。','ギャラリーの保存領域を利用できません。','ギャラリーをバックアップ','書き出し中…','バックアップ完了。','バックアップできません。','解放済みの画像はありません。','閉じる','前へ','次へ','新しい画像を解放','画像と進捗は端末内のみ','1 枚につき 6 分・正答率は不問'],
 de:['Galerie','Bilder importieren (ZIP)','Sammlung','Bildbelohnungen','Freigeschaltet','Wartend','Bild','Alle Bilder freigeschaltet','Importiere…','{n} hinzugefügt; {d} bereits vorhanden.','ZIP nicht lesbar, zu groß oder Speicher nicht verfügbar.','Galeriespeicher nicht verfügbar.','Galerie sichern','Exportiere…','Sicherung exportiert.','Galeriesicherung fehlgeschlagen.','Noch keine freigeschalteten Bilder.','Schließen','Zurück','Weiter','Neues Bild freigeschaltet','Bilder und Fortschritt nur lokal','6 Minuten pro Bild · unabhängig von der Punktzahl'],
 it:['Galleria','Importa immagini (ZIP)','Raccolta','Premi immagini','Sbloccate','In attesa','Immagine','Tutte le immagini sbloccate','Importazione…','{n} aggiunte; {d} già presenti.','ZIP non valido, troppo grande o memoria non disponibile.','Memoria della galleria non disponibile.','Esporta backup galleria','Esportazione…','Backup esportato.','Impossibile esportare il backup.','Nessuna immagine sbloccata.','Chiudi','Precedente','Successiva','Nuova immagine sbloccata','Immagini e progressi solo locali','6 minuti per immagine · nessun requisito di punteggio'],
 el:['Συλλογή','Εισαγωγή εικόνων (ZIP)','Άλμπουμ','Ανταμοιβές εικόνων','Ξεκλειδωμένες','Σε αναμονή','Εικόνα','Όλες οι εικόνες ξεκλειδώθηκαν','Εισαγωγή…','Προστέθηκαν {n}, υπήρχαν {d}.','Μη έγκυρο ή πολύ μεγάλο ZIP, ή ανεπαρκής αποθήκευση.','Μη διαθέσιμη αποθήκευση συλλογής.','Εξαγωγή αντιγράφου συλλογής','Εξαγωγή…','Το αντίγραφο εξήχθη.','Αποτυχία εξαγωγής.','Δεν υπάρχουν ξεκλειδωμένες εικόνες.','Κλείσιμο','Προηγούμενη','Επόμενη','Νέα εικόνα ξεκλειδώθηκε','Εικόνες και πρόοδος μόνο τοπικά','6 λεπτά ανά εικόνα · χωρίς απαίτηση βαθμολογίας']
};
const tr=(i,vars={})=>Object.entries(vars).reduce((s,[k,v])=>s.replaceAll('{'+k+'}',String(v)),(copy[document.documentElement.lang]||copy.en)[i]);
const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error||Error('storage'));});
function open(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{try{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{r.result.createObjectStore('meta');r.result.createObjectStore('images');};r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();dbPromise=null;};resolve(db);};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('blocked'));}catch(e){reject(e);}});return dbPromise;}
async function readState(){const db=await open();return (await request(db.transaction('meta').objectStore('meta').get('state')))||blank();}
async function readImage(id){const db=await open();return request(db.transaction('images').objectStore('images').get(id));}
// Transactions serialize updates across tabs; image bytes are separate from small metadata.
async function mutate(fn){const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction(['meta','images'],'readwrite'), meta=tx.objectStore('meta'), images=tx.objectStore('images');let next,result;const r=meta.get('state');r.onsuccess=()=>{try{next=r.result||blank();result=fn(next,images);meta.put(next,'state');}catch(e){tx.abort();reject(e);}};tx.oncomplete=()=>{state=next;resolve(result);};tx.onabort=()=>reject(tx.error||Error('storage'));tx.onerror=()=>reject(tx.error||Error('storage'));});}
function serial(fn){const p=queue.then(fn);queue=p.catch(()=>{});return p;}
const current=s=>s.items.find(x=>x.ms<DURATION)||null;
const unlocked=s=>s.items.filter(x=>x.ms>=DURATION);
function allocate(s,start,end){if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return 0;const delta=Math.max(0,end-Math.max(start,s.lastEnd||0));s.lastEnd=Math.max(s.lastEnd||0,end);if(!s.enabled)return 0;let left=delta;for(const item of s.items){if(!left)break;const add=Math.min(left,Math.max(0,DURATION-item.ms));item.ms+=add;left-=add;}return delta-left;}
function storageFail(){status=11;render();}
function credit(start,end){if(!loaded||end<=start||!state.enabled||!current(state))return Promise.resolve();return serial(async()=>{const before=current(state)?.id;await mutate(s=>allocate(s,start,end));const completed=before&&state.items.find(x=>x.id===before)?.ms>=DURATION;if(completed){hold=before;clearTimeout(holdTimer);holdTimer=setTimeout(()=>{hold=null;render();},3000);}render();}).catch(storageFail);}
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i&1)?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
function crc(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function mime(bytes){if(bytes.length>4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';if(bytes.length>8&&[137,80,78,71,13,10,26,10].every((x,i)=>bytes[i]===x))return 'image/png';if(bytes.length>12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';throw Error('image format');}
async function bytesOf(entry,limit){if(!entry||entry.dir||!Number.isFinite(entry._data?.uncompressedSize)||entry._data.uncompressedSize>limit)throw Error('entry limit');const bytes=await entry.async('uint8array');if(bytes.length>limit||bytes.length!==entry._data.uncompressedSize||crc(bytes)!==(entry._data.crc32>>>0))throw Error('entry CRC');return bytes;}
function shuffle(items){for(let i=items.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[items[i],items[j]]=[items[j],items[i]];}return items;}
async function parse(file){if(!file||file.size>MAX_ZIP)throw Error('archive size');const zip=await JSZip.loadAsync(await file.arrayBuffer());const entries=Object.values(zip.files);if(entries.length>MAX_IMAGES*3+10)throw Error('entry count');let list,backup=false;const mf=zip.file('manifest.json');if(mf){const m=JSON.parse(new TextDecoder().decode(await bytesOf(mf,256*1024)));backup=m.format==='ear-trainer-gallery-backup';if(m.version!==1||(!backup&&m.format!=='ear-trainer-gallery-pack')||!Array.isArray(m.images)||(!backup&&m.imageCount!==m.images.length))throw Error('manifest');list=m.images.map(x=>backup?{path:x.path,ms:x.ms}:{path:x,ms:0});}else list=entries.filter(x=>!x.dir&&/\.(jpe?g|png|webp)$/i.test(x.name)&&!x.name.startsWith('__MACOSX/')).map(x=>({path:x.name,ms:0}));
 if(!list.length||list.length>MAX_IMAGES||new Set(list.map(x=>x.path)).size!==list.length)throw Error('image count');let total=0;for(const x of list){if(typeof x.path!=='string'||!Number.isFinite(x.ms)||x.ms<0||x.ms>DURATION)throw Error('manifest entry');const e=zip.file(x.path);if(!e||e.dir||!Number.isFinite(e._data?.uncompressedSize)||e._data.uncompressedSize>MAX_IMAGE)throw Error('image size');total+=e._data.uncompressedSize;}if(total>MAX_ZIP)throw Error('expanded size');const records=[];for(const x of list){const bytes=await bytesOf(zip.file(x.path),MAX_IMAGE),type=mime(bytes),id='img-'+crc(bytes).toString(16).padStart(8,'0')+'-'+bytes.length;records.push({id,ms:Math.floor(x.ms),mime:type,blob:new Blob([bytes],{type})});}return backup?records:shuffle(records);}
async function importFile(file,remotePackId=null,canCommit=null){const records=await parse(file);return serial(async()=>{const result=await mutate((s,images)=>{if(canCommit&&!canCommit())throw new DOMException('Import cancelled','AbortError');let n=0,d=0;const map=new Map(s.items.map(x=>[x.id,x]));for(const r of records){const old=map.get(r.id);if(old){old.ms=Math.max(old.ms,r.ms);d++;}else{const item={id:r.id,mime:r.mime,ms:r.ms};images.put(r.blob,r.id);s.items.push(item);map.set(r.id,item);n++;}}if(remotePackId)s.remotePacks=[...new Set([...(s.remotePacks||[]),remotePackId])];return {n,d};});render();return result;});}
function format(ms){const n=Math.max(0,Math.floor(ms/1000));return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}
function text(id,value){const e=$(id);if(e&&e.textContent!==value)e.textContent=value;}
function releasePreview(){imageToken++;if(shownURL)URL.revokeObjectURL(shownURL);shownURL=null;shownId=null;$('galleryImage')?.removeAttribute('src');}
async function showPreview(item){if(!item){releasePreview();return;}if(item.id===shownId)return;releasePreview();shownId=item.id;const token=imageToken;try{const blob=await readImage(item.id);if(token!==imageToken)return;if(!blob)throw Error('missing image');shownURL=URL.createObjectURL(blob);$('galleryImage').src=shownURL;}catch(_){if(token===imageToken){storageFail();}}}
function render(){if(!$('galleryManage'))return;const done=unlocked(state).length, waiting=state.items.length-done;const visible=loaded&&state.enabled&&state.items.length>0&&(practice||free);$('galleryProgress').hidden=!visible;$('galleryEnabled').checked=state.enabled;$('galleryEnabled').disabled=!loaded||busy;$('galleryImport').disabled=!loaded||busy;$('galleryBackup').disabled=!loaded||busy||!state.items.length;$('galleryCollection').disabled=!loaded||busy;$('galleryManage').hidden=practice;
 for(const [id,i] of [['galleryTitle',0],['galleryImport',1],['galleryCollection',2],['galleryEnabledLabel',3],['galleryBackup',12],['galleryClose',17],['galleryPrev',18],['galleryNext',19],['galleryLocal',21],['galleryRule',22]])text(id,tr(i));
 text('galleryCounts',`${tr(4)} ${done} · ${tr(5)} ${waiting}`);text('galleryNotice',typeof status==='number'?tr(status):status);
 if(!visible){if(shownId)releasePreview();return;}const item=(hold&&state.items.find(x=>x.id===hold))||current(state)||state.items.at(-1),p=Math.min(1,item.ms/DURATION);const index=state.items.indexOf(item)+1;showPreview(item);$('galleryImage').style.filter=p===1?'none':`blur(${24*Math.pow(1-p,1.2)}px)`;$('galleryVeil').style.opacity=String(1-p);$('galleryBar').style.width=(p*100)+'%';text('galleryProgressTitle',hold?tr(20):waiting?`${tr(6)} ${index}/${state.items.length}`:tr(7));text('galleryProgressTime',`${format(item.ms)} / 06:00 · ${p===1?'100':(p*100).toFixed(1)}%`);}
function setPractice(active,isFree){if(practice!==active||free!==isFree){practice=active;free=isFree;if(active||isFree)syncController?.abort();if(active){$('galleryCollectionPanel').hidden=true;clearCollection();}render();if(!active&&!isFree)requestSync(true);}}
function clearCollection(){collectionToken++;for(const url of collectionURLs)URL.revokeObjectURL(url);collectionURLs=[];$('galleryCollectionGrid').replaceChildren();}
async function showCollection(){clearCollection();const token=collectionToken;const items=unlocked(state),max=Math.max(0,Math.ceil(items.length/12)-1);collectionPage=Math.min(max,Math.max(0,collectionPage));$('galleryCollectionPanel').hidden=false;const grid=$('galleryCollectionGrid');$('galleryPrev').disabled=collectionPage===0;$('galleryNext').disabled=collectionPage>=max;text('galleryPage',items.length?`${collectionPage+1}/${max+1}`:tr(16));for(const item of items.slice(collectionPage*12,collectionPage*12+12)){try{const blob=await readImage(item.id);if(token!==collectionToken)return;if(!blob)continue;const url=URL.createObjectURL(blob);collectionURLs.push(url);const b=document.createElement('button'),img=document.createElement('img');b.type='button';b.className='gallery-tile';img.src=url;img.alt=`${tr(6)} ${state.items.indexOf(item)+1}`;b.append(img);b.onclick=()=>openDetail(item);grid.append(b);}catch(_){storageFail();}}}
async function openDetail(item){if(practice||item.ms<DURATION)return;try{const blob=await readImage(item.id);if(!blob||practice)return;if(detailURL)URL.revokeObjectURL(detailURL);detailURL=URL.createObjectURL(blob);$('galleryDetailImage').src=detailURL;const dialog=$('galleryDetail');if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');}catch(_){storageFail();}}
function closeDetail(){if(detailURL)URL.revokeObjectURL(detailURL);detailURL=null;$('galleryDetailImage').removeAttribute('src');}
async function exportBackup(){const s=await readState();if(!s.items.length||s.items.length>MAX_IMAGES)throw Error('backup size');const zip=new JSZip(),list=[];let size=0;for(let i=0;i<s.items.length;i++){const item=s.items[i],blob=await readImage(item.id);if(!blob)throw Error('missing');size+=blob.size;if(size>MAX_ZIP-1024*1024)throw Error('backup size');const path=`images/${String(i+1).padStart(3,'0')}.${item.mime==='image/jpeg'?'jpg':item.mime==='image/png'?'png':'webp'}`;zip.file(path,blob);list.push({path,ms:item.ms});}zip.file('manifest.json',JSON.stringify({format:'ear-trainer-gallery-backup',version:1,secondsPerImage:360,images:list}));return zip.generateAsync({type:'blob',compression:'STORE'});}
function setBusy(v){busy=v;render();root.dispatchEvent(new Event('gallery-busy'));}

const SYNC_INTERVAL=300000;
function syncAllowed(){
 return loaded&&state.enabled&&!practice&&!free&&!document.hidden&&
  ['http:','https:'].includes(location.protocol);
}
function feedURL(){
 return new URL(document.documentElement.dataset.single?'../gallery/manifest.json':'./gallery/manifest.json',location.href);
}
function requestSync(force=false){
 if(!syncAllowed()||busy)return;
 if(syncController){syncAgain=syncAgain||force;return;}
 if(!force&&Date.now()-lastSync<SYNC_INTERVAL)return;
 void syncRemote();
}
async function limitedBytes(response,limit,exact=false){
 const chunks=[];let size=0;
 if(response.body?.getReader){
  const reader=response.body.getReader();
  try{
   for(;;){
    const {value,done}=await reader.read();if(done)break;
    size+=value.byteLength;
    if(size>limit){await reader.cancel();throw Error('download size');}
    chunks.push(value);
   }
  }finally{reader.releaseLock();}
 }else{
  const bytes=new Uint8Array(await response.arrayBuffer());size=bytes.length;
  if(size>limit)throw Error('download size');chunks.push(bytes);
 }
 if(exact&&size!==limit)throw Error('incomplete download');
 const bytes=new Uint8Array(size);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 return bytes;
}
async function syncRemote(){
 if(!syncAllowed()||busy||syncController)return false;
 const controller=new AbortController();syncController=controller;lastSync=Date.now();
 const timeout=setTimeout(()=>controller.abort(),60000);
 let added=false;
 const mayContinue=()=>!controller.signal.aborted&&syncAllowed();
 const options={cache:'no-store',credentials:'same-origin',signal:controller.signal};
 try{
  const url=feedURL(), response=await fetch(url,options);
  if(!response.ok)return false;
  const manifest=JSON.parse(new TextDecoder().decode(await limitedBytes(response,256*1024)));
  if(manifest.format!=='ear-trainer-gallery-feed'||manifest.version!==1||!Array.isArray(manifest.packs)||manifest.packs.length>1000)throw Error('feed');
  const ids=new Set();
  for(const pack of manifest.packs){
   if(!pack||typeof pack.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(pack.id)||ids.has(pack.id)||
    typeof pack.file!=='string'||!/^[-a-zA-Z0-9_]+\.zip$/.test(pack.file)||
    !Number.isInteger(pack.bytes)||pack.bytes<=0||pack.bytes>MAX_ZIP||
    typeof pack.sha256!=='string'||!/[a-f0-9]{64}/.test(pack.sha256)||pack.sha256.length!==64)throw Error('feed entry');
   ids.add(pack.id);
  }
  for(const pack of manifest.packs){
   if(!mayContinue()||busy)break;
   state=await readState();
   if(!mayContinue()||busy)break;
   if((state.remotePacks||[]).includes(pack.id))continue;
   const download=await fetch(new URL(pack.file,url),options);
   if(!download.ok)throw Error('pack download');
   const bytes=await limitedBytes(download,pack.bytes,true);
   if(!mayContinue()||busy)break;
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
   if(hash!==pack.sha256)throw Error('pack checksum');
   if(!mayContinue()||busy)break;
   // Only the short validated import locks Start; a network download never does.
   root.TrainingTracker?.pause();status=8;setBusy(true);
   try{
    const result=await importFile(new Blob([bytes],{type:'application/zip'}),pack.id,mayContinue);
    status=tr(9,result);added=true;
   }catch(error){
    if(error.name==='AbortError')status='';else status=10;
    throw error;
   }finally{setBusy(false);}
  }
 }catch(_){
  // Offline, missing feed and damaged downloads must not interrupt training.
 }finally{
  clearTimeout(timeout);syncController=null;
  const again=syncAgain;syncAgain=false;
  if(again)requestSync(true);
 }
 return added;
}
async function setup(){try{state=await readState();loaded=true;render();}catch(_){storageFail();} $('galleryImport').onclick=()=>$('galleryFile').click();$('galleryFile').onchange=async e=>{const files=[...e.target.files];if(!files.length||practice||busy)return;root.TrainingTracker?.pause();status=8;setBusy(true);let n=0,d=0,failed=false;for(const file of files){try{const result=await importFile(file);n+=result.n;d+=result.d;}catch(_){failed=true;}}status=failed?(n||d?tr(9,{n,d})+' '+tr(10):10):tr(9,{n,d});e.target.value='';setBusy(false);if(!$('galleryCollectionPanel').hidden)showCollection();};$('galleryEnabled').onchange=e=>{const value=e.target.checked;root.TrainingTracker?.pause();serial(async()=>{await mutate(s=>{s.enabled=value;});render();if(value)requestSync(true);else syncController?.abort();}).catch(storageFail);};$('galleryCollection').onclick=()=>{root.TrainingTracker?.pause();if($('galleryCollectionPanel').hidden){collectionPage=0;showCollection();}else{$('galleryCollectionPanel').hidden=true;clearCollection();}};$('galleryPrev').onclick=()=>{collectionPage--;showCollection();};$('galleryNext').onclick=()=>{collectionPage++;showCollection();};$('galleryClose').onclick=()=>{const dialog=$('galleryDetail');if(typeof dialog.close==='function')dialog.close();else{dialog.removeAttribute('open');closeDetail();}};$('galleryDetail').addEventListener('close',closeDetail);$('galleryBackup').onclick=async()=>{if(busy||practice)return;root.TrainingTracker?.pause();status=13;setBusy(true);try{const blob=await exportBackup(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Ear-Trainer-Gallery-Backup.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);status=14;}catch(_){status=15;}finally{setBusy(false);}};root.addEventListener('pageshow',()=>{serial(async()=>{state=await readState();render();requestSync();}).catch(storageFail);});root.addEventListener('online',()=>requestSync(true));root.addEventListener('focus',()=>requestSync());document.addEventListener('visibilitychange',()=>{if(document.hidden)syncController?.abort();else requestSync();});root.addEventListener('pagehide',()=>syncController?.abort());setInterval(()=>requestSync(),SYNC_INTERVAL);requestSync(true);}
root.EarGallery={credit,render,setPractice,importFile,exportBackup,readState,syncRemote,get busy(){return busy;},get loaded(){return loaded;}};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup);else setup();
})(window);
