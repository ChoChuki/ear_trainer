/* Image rewards stay local. Hosted image packs can be downloaded while idle.
 * The shared training tracker supplies time, never scores. */
(function(root){
'use strict';
const DURATION=360000, MAX_ZIP=256*1024*1024, MAX_IMAGE=12*1024*1024, MAX_IMAGES=250;
const DB='ear-trainer-gallery-v1', $=id=>document.getElementById(id);
const blank=()=>({items:[],enabled:true,lastEnd:0});
let syncController=null, syncAgain=false, lastSync=0;
let dbPromise, state=blank(), loaded=false, busy=false, practice=false, free=false, practiceEpoch=0, queue=Promise.resolve(), status='', shownId=null, shownURL=null, imageToken=0, hold=null, holdTimer=null, holdUntil=0, collectionURLs=[], collectionPage=0, collectionToken=0, collectionMode='all', collectionSignature=null, detailURL=null, detailId=null;
const copy={
 en:['Gallery','Import images (ZIP)','Collection','Image rewards','Unlocked','Waiting','Image','All images unlocked','Importing…','Added {n} images; {d} already present.','Cannot import this ZIP (invalid, too large, or storage unavailable).','Gallery storage unavailable.','Export gallery backup','Exporting…','Backup exported.','Cannot export gallery backup.','No unlocked images yet.','Close','Previous','Next','New image unlocked','Local images and progress · no cloud sync','6 minutes per image · no score requirement','Favorites','All unlocked','Remove waiting images','Removed {n} waiting images.','Favorite','Unfavorite','Remove image','Image removed.','Delete all waiting images? Partial progress will be kept for future packs.','Delete this unlocked image? This does not refund training time.','No favorite images yet.','{f} favorites'],
 'zh-TW':['圖冊','匯入圖片（ZIP）','收藏','圖片獎勵','已解鎖','待解鎖','圖片','所有圖片已解鎖','正在匯入…','已新增 {n} 張；{d} 張已存在。','無法匯入 ZIP（格式錯誤、過大或儲存空間不足）。','圖冊儲存無法使用。','匯出圖冊備份','正在匯出…','已匯出備份。','無法匯出圖冊備份。','尚無已解鎖圖片。','關閉','上一頁','下一頁','新圖片已解鎖','圖片和進度僅存於本機，無雲端同步','每張 6 分鐘，與正確率無關','最愛','全部已解鎖','刪除待解鎖圖片','已刪除 {n} 張待解鎖圖片。','加入最愛','取消最愛','刪除圖片','已刪除圖片。','要刪除所有待解鎖圖片嗎？目前進度會保留給之後的圖包。','要刪除這張已解鎖圖片嗎？不會退還訓練時間。','尚無最愛圖片。','最愛 {f} 張'],
 ja:['ギャラリー','画像を読み込む（ZIP）','コレクション','画像報酬','解放済み','未解放','画像','全画像を解放しました','読み込み中…','{n} 枚追加、{d} 枚は登録済み。','ZIP を読み込めません（形式・容量・保存領域）。','ギャラリーの保存領域を利用できません。','ギャラリーをバックアップ','書き出し中…','バックアップ完了。','バックアップできません。','解放済みの画像はありません。','閉じる','前へ','次へ','新しい画像を解放','画像と進捗は端末内のみ','1 枚につき 6 分・正答率は不問','お気に入り','解放済みすべて','未解放画像を削除','未解放画像を {n} 枚削除しました。','お気に入りにする','お気に入り解除','画像を削除','画像を削除しました。','未解放画像をすべて削除しますか？途中までの進捗は今後の画像に繰り越されます。','この解放済み画像を削除しますか？練習時間は返還されません。','お気に入り画像はまだありません。','お気に入り {f} 枚'],
 de:['Galerie','Bilder importieren (ZIP)','Sammlung','Bildbelohnungen','Freigeschaltet','Wartend','Bild','Alle Bilder freigeschaltet','Importiere…','{n} hinzugefügt; {d} bereits vorhanden.','ZIP nicht lesbar, zu groß oder Speicher nicht verfügbar.','Galeriespeicher nicht verfügbar.','Galerie sichern','Exportiere…','Sicherung exportiert.','Galeriesicherung fehlgeschlagen.','Noch keine freigeschalteten Bilder.','Schließen','Zurück','Weiter','Neues Bild freigeschaltet','Bilder und Fortschritt nur lokal','6 Minuten pro Bild · unabhängig von der Punktzahl','Favoriten','Alle freigeschalteten','Wartende Bilder entfernen','{n} wartende Bilder entfernt.','Favorit','Favorit entfernen','Bild entfernen','Bild entfernt.','Alle wartenden Bilder entfernen? Teilfortschritt bleibt für spätere Pakete erhalten.','Dieses freigeschaltete Bild entfernen? Trainingszeit wird nicht erstattet.','Noch keine Favoriten.','{f} Favoriten'],
 it:['Galleria','Importa immagini (ZIP)','Raccolta','Premi immagini','Sbloccate','In attesa','Immagine','Tutte le immagini sbloccate','Importazione…','{n} aggiunte; {d} già presenti.','ZIP non valido, troppo grande o memoria non disponibile.','Memoria della galleria non disponibile.','Esporta backup galleria','Esportazione…','Backup esportato.','Impossibile esportare il backup.','Nessuna immagine sbloccata.','Chiudi','Precedente','Successiva','Nuova immagine sbloccata','Immagini e progressi solo locali','6 minuti per immagine · nessun requisito di punteggio','Preferite','Tutte le sbloccate','Rimuovi immagini in attesa','Rimosse {n} immagini in attesa.','Aggiungi ai preferiti','Rimuovi dai preferiti','Rimuovi immagine','Immagine rimossa.','Rimuovere tutte le immagini in attesa? Il progresso parziale verrà conservato per futuri pacchetti.','Rimuovere questa immagine sbloccata? Il tempo di allenamento non verrà rimborsato.','Nessuna preferita.','{f} preferite'],
 el:['Συλλογή','Εισαγωγή εικόνων (ZIP)','Άλμπουμ','Ανταμοιβές εικόνων','Ξεκλειδωμένες','Σε αναμονή','Εικόνα','Όλες οι εικόνες ξεκλειδώθηκαν','Εισαγωγή…','Προστέθηκαν {n}, υπήρχαν {d}.','Μη έγκυρο ή πολύ μεγάλο ZIP, ή ανεπαρκής αποθήκευση.','Μη διαθέσιμη αποθήκευση συλλογής.','Εξαγωγή αντιγράφου συλλογής','Εξαγωγή…','Το αντίγραφο εξήχθη.','Αποτυχία εξαγωγής.','Δεν υπάρχουν ξεκλειδωμένες εικόνες.','Κλείσιμο','Προηγούμενη','Επόμενη','Νέα εικόνα ξεκλειδώθηκε','Εικόνες και πρόοδος μόνο τοπικά','6 λεπτά ανά εικόνα · χωρίς απαίτηση βαθμολογίας','Αγαπημένα','Όλες οι ξεκλειδωμένες','Αφαίρεση εικόνων σε αναμονή','Αφαιρέθηκαν {n} εικόνες σε αναμονή.','Αγαπημένο','Κατάργηση αγαπημένου','Αφαίρεση εικόνας','Η εικόνα αφαιρέθηκε.','Να αφαιρεθούν όλες οι εικόνες σε αναμονή; Η μερική πρόοδος θα διατηρηθεί για επόμενα πακέτα.','Να αφαιρεθεί αυτή η ξεκλειδωμένη εικόνα; Ο χρόνος εξάσκησης δεν επιστρέφεται.','Δεν υπάρχουν ακόμη αγαπημένα.','{f} αγαπημένα']
};
for(const [locale,strings] of Object.entries({
 en:['No waiting images.','Import another image pack to keep unlocking.'],
 'zh-TW':['沒有待解鎖圖片。','匯入新圖包即可繼續解鎖。'],
 ja:['未解放の画像はありません。','新しい画像パックを読み込むと続けられます。'],
 de:['Keine wartenden Bilder.','Importiere ein weiteres Bildpaket, um weiter freizuschalten.'],
 it:['Nessuna immagine in attesa.','Importa un altro pacchetto per continuare a sbloccare immagini.'],
 el:['Δεν υπάρχουν εικόνες σε αναμονή.','Εισαγάγετε νέο πακέτο εικόνων για να συνεχίσετε.']
}))copy[locale].push(...strings);
const conflictCopy={en:'Backup not merged: image progress conflicts with time already spent here. Existing images and time are unchanged.', 'zh-TW':'未合併備份：圖片進度與本機已使用的時間衝突。原有圖片與時間未改變。',ja:'バックアップの解放進捗が使用済み時間と競合しています。既存の画像と時間は変更されていません。',de:'Sicherung nicht zusammengeführt: Konflikt mit bereits verbrauchter Zeit. Lokale Daten bleiben unverändert.',it:'Backup non unito: il progresso è in conflitto con il tempo già usato. Dati locali invariati.',el:'Το αντίγραφο δεν συγχωνεύτηκε: σύγκρουση με ήδη χρησιμοποιημένο χρόνο. Τα τοπικά δεδομένα δεν άλλαξαν.'};
const conflictMessage=()=>conflictCopy[document.documentElement.lang]||conflictCopy.en;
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
const waitingItems=s=>s.items.filter(x=>x.ms<DURATION);
// Durable unspent time. Keep it even when the queue is empty or rewards hidden.
const deletedImages=s=>Array.isArray(s.deletedImages)?s.deletedImages:[];
// Keep a small receipt after deleting the bytes. Completed pictures have already
// consumed their time; cleared waiting pictures refund their partial time once.
function rememberDeleted(s,id,ms){if(!Array.isArray(s.deletedImages))s.deletedImages=[];const old=s.deletedImages.find(x=>x.id===id);if(old)old.ms=Math.max(old.ms,ms);else s.deletedImages.push({id,ms});}
const spent=s=>[...s.items,...deletedImages(s)].reduce((n,x)=>n+Math.max(0,Math.min(DURATION,x.ms||0)),0);
function distribute(s){if(!s.enabled)return;let left=Math.max(0,s.bankMs||0);for(const item of s.items){if(left<=0)break;const add=Math.min(left,Math.max(0,DURATION-item.ms));item.ms+=add;left-=add;}s.bankMs=left;}
function intervals(){return root.TrainingTracker?.galleryIntervals?.()||[];}
// Persist credited interval union; late and overlapping reports are safe.
function mergeIntervals(rows,floor=0){
 const merged=[];
 for(const r of rows.filter(r=>Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.end>Math.max(r.start,floor)).map(r=>({start:Math.max(r.start,floor),end:r.end})).sort((a,b)=>a.start-b.start||a.end-b.end)){
  const last=merged.at(-1);if(last&&r.start<=last.end)last.end=Math.max(last.end,r.end);else merged.push(r);
 }
 return merged;
}
const intervalMs=rows=>rows.reduce((n,r)=>n+r.end-r.start,0);
function recordIntervals(s,rows){
 const old=s.creditedIntervals||[],next=mergeIntervals(old.concat(rows),s.creditFloor||0);
 s.bankMs=Math.max(0,s.bankMs||0)+intervalMs(next)-intervalMs(old);
 s.creditedIntervals=next;s.lastEnd=Math.max(s.lastEnd||0,next.at(-1)?.end||0);
}
function reconcile(s,rows){
 if(!Number.isFinite(s.bankMs)){
  const all=mergeIntervals(rows);s.bankMs=Math.max(0,intervalMs(all)-spent(s));
  s.creditFloor=0;s.creditedIntervals=all;s.lastEnd=Math.max(s.lastEnd||0,all.at(-1)?.end||0);
 }else{
  // Old releases retained only the watermark; keep already awarded time.
  if(!Array.isArray(s.creditedIntervals)){s.creditFloor=Math.max(0,s.lastEnd||0);s.creditedIntervals=[];}
  recordIntervals(s,rows);
 }
 distribute(s);
}
function allocate(s,start,end){
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return;
 if(!Array.isArray(s.creditedIntervals)){s.creditFloor=Math.max(0,s.lastEnd||0);s.creditedIntervals=[];}
 recordIntervals(s,[{start,end}]);distribute(s);
}
function storageFail(){status=11;render();}
function clearCompletion(){hold=null;holdUntil=0;clearTimeout(holdTimer);holdTimer=null;}
function credit(start,end){
 if(!loaded||end<=start)return Promise.resolve();
 // A queued write from the previous round must never bring its celebration
 // into a new round. The durable progress remains on each individual image.
 const epoch=practiceEpoch, training=practice||free;
 return serial(async()=>{
  const completed=await mutate(s=>{
   const before=current(s)?.id;
   if(!Number.isFinite(s.bankMs))reconcile(s,intervals());
   allocate(s,start,end);
   return before&&s.items.find(x=>x.id===before)?.ms>=DURATION?before:null;
  });
  if(completed&&training&&epoch===practiceEpoch&&(practice||free)){
   clearCompletion();hold=completed;holdUntil=Date.now()+3000;
   holdTimer=setTimeout(()=>{clearCompletion();render();},3000);
  }
  render();
 }).catch(storageFail);
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i&1)?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
function crc(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function mime(bytes){if(bytes.length>4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';if(bytes.length>8&&[137,80,78,71,13,10,26,10].every((x,i)=>bytes[i]===x))return 'image/png';if(bytes.length>12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';throw Error('image format');}
async function bytesOf(entry,limit){if(!entry||entry.dir||!Number.isFinite(entry._data?.uncompressedSize)||entry._data.uncompressedSize>limit)throw Error('entry limit');const bytes=await entry.async('uint8array');if(bytes.length>limit||bytes.length!==entry._data.uncompressedSize||crc(bytes)!==(entry._data.crc32>>>0))throw Error('entry CRC');return bytes;}
function shuffle(items){for(let i=items.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[items[i],items[j]]=[items[j],items[i]];}return items;}
// Normalize large artwork without changing its aspect ratio. Preserve original
// byte identity for deduplication (including across encoder versions/devices).
async function normalizeImage(bytes,type){
 const original=new Blob([bytes],{type});
 const canvas=document.createElement('canvas');
 // Non-browser model tests do not provide a Canvas decoder.
 if(typeof canvas.getContext!=='function')return original;
 let image,url;
 try{
  if(typeof createImageBitmap==='function'){
   try{image=await createImageBitmap(original);}catch(_){/* Safari/codec fallback */}
  }
  if(!image){url=URL.createObjectURL(original);image=await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('image decode'));im.src=url;});}
  const w=image.width||image.naturalWidth,h=image.height||image.naturalHeight;
  if(!w||!h||w*h>40000000)throw Error('image dimensions');
  const scale=Math.min(1,1536/Math.max(w,h));
  if(scale===1&&original.size<=400*1024)return original;
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('canvas');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const compressed=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.90));
  if(!compressed)throw Error('image encoding');return scale<1||compressed.size<original.size?compressed:original;
 }finally{image?.close?.();if(url)URL.revokeObjectURL(url);canvas.width=canvas.height=1;}
}
async function parse(file){
 if(!file||file.size>MAX_ZIP)throw Error('archive size');const zip=await JSZip.loadAsync(await file.arrayBuffer());const entries=Object.values(zip.files);if(entries.length>MAX_IMAGES*3+10)throw Error('entry count');
 let list,backup=false,backupTotal=null,removed=[];const mf=zip.file('manifest.json');
 if(mf){const m=JSON.parse(new TextDecoder().decode(await bytesOf(mf,256*1024)));backup=m.format==='ear-trainer-gallery-backup';if((backup?![1,2].includes(m.version):m.version!==1)||(!backup&&m.format!=='ear-trainer-gallery-pack')||!Array.isArray(m.images)||(!backup&&m.imageCount!==m.images.length))throw Error('manifest');
  list=m.images.map(x=>backup?{path:x.path,ms:x.ms,id:x.id,favorite:!!x.favorite}:{path:x,ms:0,id:m.originalIds?.[x],favorite:false});if(backup&&m.totalCreditMs!==undefined){if(!Number.isSafeInteger(m.totalCreditMs)||m.totalCreditMs<0)throw Error('backup entitlement');backupTotal=m.totalCreditMs;}
  if(backup&&m.version===2&&!Array.isArray(m.deletedImages))throw Error('deleted images');
  if(backup&&m.deletedImages!==undefined){if(!Array.isArray(m.deletedImages))throw Error('deleted images');const byId=new Map();for(const r of m.deletedImages){if(!r||typeof r.id!=='string'||!/^img-[a-f0-9]{8}-[0-9]+$/.test(r.id)||!Number.isSafeInteger(r.ms)||r.ms<0||r.ms>DURATION)throw Error('deleted image');const old=byId.get(r.id);byId.set(r.id,{id:r.id,ms:Math.max(old?.ms||0,r.ms)});}removed=[...byId.values()];}
 }else list=entries.filter(x=>!x.dir&&/\.(jpe?g|png|webp)$/i.test(x.name)&&!x.name.startsWith('__MACOSX/')).map(x=>({path:x.name,ms:0}));
 if((!list.length&&!backup)||list.length>MAX_IMAGES||new Set(list.map(x=>x.path)).size!==list.length)throw Error('image count');let total=0;
 for(const x of list){if(typeof x.path!=='string'||!Number.isFinite(x.ms)||x.ms<0||x.ms>DURATION)throw Error('manifest entry');const e=zip.file(x.path);if(!e||e.dir||!Number.isFinite(e._data?.uncompressedSize)||e._data.uncompressedSize>MAX_IMAGE)throw Error('image size');total+=e._data.uncompressedSize;}if(total>MAX_ZIP)throw Error('expanded size');
 const records=[];for(const x of list){const bytes=await bytesOf(zip.file(x.path),MAX_IMAGE),type=mime(bytes),originalId='img-'+crc(bytes).toString(16).padStart(8,'0')+'-'+bytes.length;
  const id=typeof x.id==='string'&&/^img-[a-f0-9]{8}-[0-9]+$/.test(x.id)?x.id:originalId;
  // Backups contain previously normalized bytes; do not repeatedly re-encode.
  const blob=backup?new Blob([bytes],{type}):await normalizeImage(bytes,type);records.push({id,ms:Math.floor(x.ms),mime:blob.type,blob,favorite:!!x.favorite});
 }
 if(backup){
  const claimed=new Map();for(const r of [...records,...removed])claimed.set(r.id,Math.max(claimed.get(r.id)||0,r.ms));
  const minimum=[...claimed.values()].reduce((n,ms)=>n+ms,0);
  if(backupTotal===null)backupTotal=minimum;
  if(backupTotal<minimum)throw Error('invalid backup entitlement');
 }
 return {records:backup?records:shuffle(records),backupTotal,removed};
}
async function importFile(file,remotePackId=null,canCommit=null){const {records,backupTotal,removed}=await parse(file);return serial(async()=>{const result=await mutate((s,images)=>{
 if(canCommit&&!canCommit())throw new DOMException('Import cancelled','AbortError');reconcile(s,intervals());const entitled=spent(s)+s.bankMs;let n=0,d=0;const deleteIds=[],writeRecords=[];
 for(const receipt of removed)rememberDeleted(s,receipt.id,receipt.ms);
 const deleted=new Map(deletedImages(s).map(x=>[x.id,x]));
 // Deletion is durable across ordinary packs and backup merges. If a backup
 // deletes a locally completed picture, its consumed time must stay consumed.
 s.items=s.items.filter(item=>{const receipt=deleted.get(item.id);if(!receipt)return true;if(item.ms>=DURATION)receipt.ms=Math.max(receipt.ms,DURATION);deleteIds.push(item.id);return false;});
 const map=new Map(s.items.map(x=>[x.id,x]));
 for(const r of records){if(deleted.has(r.id)){if(r.ms>=DURATION)deleted.get(r.id).ms=Math.max(deleted.get(r.id).ms,DURATION);d++;continue;}const old=map.get(r.id);if(old){old.ms=Math.max(old.ms,r.ms);old.favorite=!!(old.favorite||r.favorite);d++;}else{const item={id:r.id,mime:r.mime,ms:r.ms,favorite:!!r.favorite};writeRecords.push(r);s.items.push(item);map.set(r.id,item);n++;}}
 // A backup is a cumulative entitlement, not an additional time award.
 // Reimporting an older backup must not replenish already spent credit.
 const budget=Math.max(entitled,backupTotal??0),used=spent(s);
 // With legacy scalar balances, independent earning cannot be proved.
 // Reject conflicting spends atomically, never mint time or relock images.
 if(used>budget)throw Error('gallery-credit-conflict');
 s.bankMs=budget-used;distribute(s);
 for(const id of deleteIds)images.delete(id);
 for(const r of writeRecords)images.put(r.blob,r.id);
 if(remotePackId)s.remotePacks=[...new Set([...(s.remotePacks||[]),remotePackId])];return {n,d};});render();return result;});}
function bankLabel(){return ({en:'saved time','zh-TW':'已累積待兌換',ja:'繰越時間',de:'Zeitguthaben',it:'tempo accumulato',el:'αποθηκευμένος χρόνος'})[document.documentElement.lang]||'saved time';}
function format(ms){const n=Math.max(0,Math.floor(ms/1000));return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}
function text(id,value){const e=$(id);if(e&&e.textContent!==value)e.textContent=value;}
function releasePreview(){imageToken++;if(shownURL)URL.revokeObjectURL(shownURL);shownURL=null;shownId=null;$("galleryImage")?.removeAttribute("src");}
async function showPreview(item){if(!item){releasePreview();return;}if(item.id===shownId)return;releasePreview();shownId=item.id;const token=imageToken;try{const blob=await readImage(item.id);if(token!==imageToken)return;if(!blob)throw Error('missing image');shownURL=URL.createObjectURL(blob);$('galleryImage').src=shownURL;}catch(_){if(token===imageToken){storageFail();}}}
function favoriteCount(items=state.items){return items.reduce((n,x)=>n+(x.favorite?1:0),0);}
function collectionItems(s=state){if(collectionMode==='waiting')return waitingItems(s);const items=unlocked(s);return collectionMode==='favorites'?items.filter(x=>x.favorite):items;}
function updateCollectionControls(){
 for(const [id,mode] of [['galleryShowAll','all'],['galleryShowFav','favorites'],['galleryShowWaiting','waiting']]){
  const button=$(id);if(!button)continue;
  button.classList.toggle('gallery-filter-active',collectionMode===mode);
  button.setAttribute('aria-pressed',String(collectionMode===mode));
 }
 const clear=$('galleryClearWaiting');if(clear)clear.disabled=!loaded||busy||!waitingItems(state).length;
}
function collectionHint(){const u=unlocked(state).length,w=waitingItems(state).length,f=favoriteCount();const base=`${tr(4)} ${u} · ${tr(5)} ${w}`;return `${base}${f?` · ${tr(34,{f})}`:''}${state.bankMs?` · ${format(state.bankMs)} ${bankLabel()}`:''}`;}
function progressText(item){const p=Math.max(0,Math.min(1,item.ms/DURATION));return `${format(item.ms)} / 06:00 · ${p===1?'100':Math.min(99.9,p*100).toFixed(1)}%`;}
function render(){
 if(!$('galleryManage'))return;
 const done=unlocked(state).length, waiting=state.items.length-done;
 const visible=loaded&&state.enabled&&state.items.length>0&&(practice||free);
 if(hold&&(!visible||Date.now()>=holdUntil))clearCompletion();
 const completed=hold&&state.items.find(x=>x.id===hold&&x.ms>=DURATION);
 const item=completed||current(state);
 $('galleryProgress').hidden=!visible;
 document.querySelector?.('.app-shell')?.classList.toggle('has-gallery',visible&&!!item);
 $('galleryEnabled').checked=state.enabled;$('galleryEnabled').disabled=!loaded||busy;
 $('galleryImport').disabled=!loaded||busy;$('galleryBackup').disabled=!loaded||busy||!state.items.length&&!state.bankMs&&!deletedImages(state).length;
 $('galleryCollection').disabled=!loaded||busy;$('galleryManage').hidden=practice;
 for(const [id,i] of [['galleryTitle',0],['galleryImport',1],['galleryCollection',2],['galleryEnabledLabel',3],['galleryBackup',12],['galleryClose',17],['galleryPrev',18],['galleryNext',19],['galleryLocal',21],['galleryRule',22],['galleryShowFav',23],['galleryShowAll',24],['galleryShowWaiting',5],['galleryClearWaiting',25]])text(id,tr(i));
 text('galleryCounts',`${tr(4)} ${done} · ${tr(5)} ${waiting}${state.bankMs?` · ${format(state.bankMs)} ${bankLabel()}`:''}`);
 text('galleryNotice',typeof status==='number'?tr(status):status);text('galleryCollectionHint',collectionHint());updateCollectionControls();refreshCollection();
 $('galleryPreview').hidden=!visible||!item;$('galleryTrack').hidden=!visible||!item;
 if(!visible){if(shownId)releasePreview();return;}
 // An exhausted queue has no current picture or current percentage. Never
 // reuse a collection image as a supposedly new picture at 100%.
 if(!item){
  releasePreview();$('galleryBar').style.width='0%';
  text('galleryProgressTitle',tr(7));
  text('galleryProgressTime',state.bankMs?`${format(state.bankMs)} ${bankLabel()}`:tr(36));
  return;
 }
 const p=Math.max(0,Math.min(1,item.ms/DURATION)), index=state.items.indexOf(item)+1;
 showPreview(item);$('galleryImage').style.filter=p===1?'none':`blur(${24*Math.pow(1-p,1.2)}px)`;
 $('galleryVeil').style.opacity=String(1-p);$('galleryBar').style.width=(p*100)+'%';
 text('galleryProgressTitle',completed?tr(20):`${tr(6)} ${index}/${state.items.length}`);
 text('galleryProgressTime',progressText(item));
}
function setPractice(active,isFree){
 if(practice===active&&free===isFree)return;
 practiceEpoch++;clearCompletion();practice=active;free=isFree;
 if(active||isFree)syncController?.abort();
 if(active){
  $('galleryCollectionPanel').hidden=true;clearCollection();
  const dialog=$('galleryDetail');
  if(dialog.open&&typeof dialog.close==='function')dialog.close();
  else{dialog.removeAttribute('open');closeDetail();}
 }
 render();if(!active&&!isFree)requestSync(true);
}
function clearCollection(){collectionSignature=null;collectionToken++;for(const url of collectionURLs)URL.revokeObjectURL(url);collectionURLs=[];$('galleryCollectionGrid').replaceChildren();}
function pageSignature(items,page){return JSON.stringify([collectionMode,items.length,page,...items.slice(page*12,page*12+12).map(x=>[x.id,x.ms>=DURATION,!!x.favorite])]);}
function refreshCollection(){
 if(collectionSignature===null||$('galleryCollectionPanel').hidden)return;
 const items=collectionItems(),page=Math.min(Math.max(0,Math.ceil(items.length/12)-1),collectionPage);
 if(pageSignature(items,page)!==collectionSignature){void showCollection();return;}
 const byId=new Map(items.map(x=>[x.id,x]));
 for(const tile of $('galleryCollectionGrid').children){
  const item=byId.get(tile.dataset.imageId);if(!item)continue;
  const ms=String(item.ms);if(tile.dataset.progressMs===ms)continue;
  tile.dataset.progressMs=ms;
  const progress=[...tile.children].find(x=>x.className==='gallery-tile-progress');if(progress)progress.textContent=progressText(item);
  tile.setAttribute('aria-label',`${tr(6)} ${state.items.findIndex(x=>x.id===item.id)+1} · ${progressText(item)}`);
 }
}
async function showCollection(mode=collectionMode){
 collectionMode=mode;clearCollection();const token=collectionToken;
 const items=collectionItems(),max=Math.max(0,Math.ceil(items.length/12)-1);
 collectionPage=Math.min(max,Math.max(0,collectionPage));collectionSignature=pageSignature(items,collectionPage);$('galleryCollectionPanel').hidden=false;
 const grid=$('galleryCollectionGrid');$('galleryPrev').disabled=collectionPage===0;$('galleryNext').disabled=collectionPage>=max;
 updateCollectionControls();text('galleryCollectionHint',collectionHint());
 text('galleryPage',items.length?`${collectionPage+1}/${max+1}`:(collectionMode==='waiting'?tr(35):collectionMode==='favorites'?tr(33):tr(16)));
 for(const item of items.slice(collectionPage*12,collectionPage*12+12)){
  try{
   if(token!==collectionToken)return;
   const b=document.createElement('button'),index=document.createElement('span'),progress=document.createElement('span');
   const number=state.items.indexOf(item)+1,done=item.ms>=DURATION;
   b.type='button';b.className='gallery-tile';b.dataset.imageId=item.id;b.dataset.progressMs=String(item.ms);
   b.setAttribute('aria-label',`${tr(6)} ${number} · ${progressText(item)}`);
   index.className='gallery-tile-index';index.textContent=String(number);
   progress.className='gallery-tile-progress';progress.textContent=progressText(item);
   if(done){
    const blob=await readImage(item.id);if(token!==collectionToken)return;if(!blob)continue;
    const url=URL.createObjectURL(blob),img=document.createElement('img');collectionURLs.push(url);
    img.src=url;img.alt=`${tr(6)} ${number}`;b.append(img);b.onclick=()=>openDetail(item.id);
   }else{
    // Waiting images expose only their own saved progress, never the artwork.
    b.className+=' gallery-tile-waiting';b.disabled=true;
    const label=document.createElement('span');label.className='gallery-tile-waiting-label';label.textContent=tr(5);b.append(label);
   }
   b.append(index,progress);
   if(item.favorite){const badge=document.createElement('span');badge.className='gallery-tile-badge';badge.textContent='★';b.append(badge);}
   grid.append(b);
  }catch(_){storageFail();}
 }
 if(token===collectionToken)refreshCollection();
}
function refreshDetailMeta(){const item=state.items.find(x=>x.id===detailId);if(!item)return;const fav=$('galleryFavoriteToggle'),del=$('galleryDeleteImage');if(fav)fav.textContent=tr(item.favorite?28:27);if(del)del.textContent=tr(29);}
async function openDetail(id){const item=state.items.find(x=>x.id===id);if(practice||!item||item.ms<DURATION)return;try{const blob=await readImage(item.id);if(!blob||practice)return;detailId=id;if(detailURL)URL.revokeObjectURL(detailURL);detailURL=URL.createObjectURL(blob);$('galleryDetailImage').src=detailURL;refreshDetailMeta();const dialog=$('galleryDetail');if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');}catch(_){storageFail();}}
function closeDetail(){detailId=null;if(detailURL)URL.revokeObjectURL(detailURL);detailURL=null;$('galleryDetailImage').removeAttribute('src');}
async function toggleFavorite(){if(!detailId||busy)return;await serial(async()=>{await mutate(s=>{const item=s.items.find(x=>x.id===detailId);if(item)item.favorite=!item.favorite;});render();refreshDetailMeta();if(!$('galleryCollectionPanel').hidden)showCollection(collectionMode);}).catch(storageFail);}
async function removeUnlockedImage(){const id=detailId;if(!id||busy||!confirm(tr(32)))return;await serial(async()=>{await mutate((s,images)=>{const i=s.items.findIndex(x=>x.id===id&&x.ms>=DURATION);if(i<0)return 0;rememberDeleted(s,id,DURATION);images.delete(id);s.items.splice(i,1);if(hold===id)hold=null;return 1;});status=30;render();const dialog=$('galleryDetail');if(typeof dialog.close==='function')dialog.close();else{dialog.removeAttribute('open');closeDetail();}if(!$('galleryCollectionPanel').hidden)showCollection(collectionMode);}).catch(storageFail);}
async function clearWaitingQueue(){if(busy||!waitingItems(state).length||!confirm(tr(31)))return;await serial(async()=>{const removed=await mutate((s,images)=>{let n=0,refund=0;const keep=[];for(const item of s.items){if(item.ms>=DURATION)keep.push(item);else{refund+=Math.max(0,Math.min(DURATION,item.ms||0));rememberDeleted(s,item.id,0);images.delete(item.id);n++;}}s.items=keep;s.bankMs=Math.max(0,s.bankMs||0)+refund;return n;});status=tr(26,{n:removed});render();if(!$('galleryCollectionPanel').hidden)showCollection(collectionMode);}).catch(storageFail);}
async function exportBackup(){const s=await readState();if(s.items.length>MAX_IMAGES)throw Error('backup size');const zip=new JSZip(),list=[];let size=0;for(let i=0;i<s.items.length;i++){const item=s.items[i],blob=await readImage(item.id);if(!blob)throw Error('missing');size+=blob.size;if(size>MAX_ZIP-1024*1024)throw Error('backup size');const path=`images/${String(i+1).padStart(3,'0')}.${item.mime==='image/jpeg'?'jpg':item.mime==='image/png'?'png':'webp'}`;zip.file(path,await blob.arrayBuffer());list.push({path,id:item.id,ms:item.ms,favorite:!!item.favorite});}const metadata=JSON.stringify({format:'ear-trainer-gallery-backup',version:2,secondsPerImage:360,totalCreditMs:spent(s)+(s.bankMs||0),deletedImages:deletedImages(s).map(x=>({id:x.id,ms:x.ms})),images:list});if(new TextEncoder().encode(metadata).byteLength>256*1024)throw Error('backup metadata size');zip.file('manifest.json',metadata);return new Blob([await zip.generateAsync({type:'uint8array',compression:'STORE'})],{type:'application/zip'});}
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
function safePackName(file){return typeof file==='string'&&file.length<=255&&/\.zip$/i.test(file)&&!/[\\/\x00-\x1f\x7f]/.test(file)&&file!=='.zip';}
async function getPacks(url,options){
 const packs=new Map();
 try{
  const response=await fetch(url,options);
  if(response.ok){const m=JSON.parse(new TextDecoder().decode(await limitedBytes(response,256*1024)));
   if(m.format!=='ear-trainer-gallery-feed'||m.version!==1||!Array.isArray(m.packs)||m.packs.length>1000)throw Error('feed');
   const ids=new Set();for(const pack of m.packs){if(!pack||typeof pack.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(pack.id)||ids.has(pack.id)||!safePackName(pack.file)||!Number.isInteger(pack.bytes)||pack.bytes<=0||pack.bytes>MAX_ZIP||typeof pack.sha256!=='string'||! /^[a-f0-9]{64}$/.test(pack.sha256))throw Error('feed entry');ids.add(pack.id);}
   for(const pack of m.packs)packs.set(pack.file,pack);
  }
 }catch(error){if(options.signal.aborted)throw error;}
 // Static GitHub Pages has no directory listing. Its public repository API
 // supplies the filenames and Git blob digests, without a token or paid API.
 if(url.hostname==='chochuki.github.io'&&url.pathname.toLowerCase().startsWith('/ear_trainer/gallery/')){
  try{
   const response=await fetch('https://api.github.com/repos/ChoChuki/ear_trainer/contents/gallery?ref=main',{...options,credentials:'omit'});
   if(response.ok){const list=JSON.parse(new TextDecoder().decode(await limitedBytes(response,2*1024*1024)));
    if(Array.isArray(list))for(const item of list){const file=item.name;
     if(item.type!=='file'||!safePackName(file)||!Number.isInteger(item.size)||item.size<=0||item.size>MAX_ZIP||! /^[a-f0-9]{40}$/.test(item.sha))continue;
     // Existing explicit feed entries retain their identity. Upload new packs
     // under unique names; a Git blob id uniquely identifies unlisted packs.
     if(!packs.has(file))packs.set(file,{id:'gh-'+item.sha,file,bytes:item.size,gitSha:item.sha});
    }
   }
  }catch(error){if(options.signal.aborted)throw error;}
 }
 return [...packs.values()].sort((a,b)=>a.file.localeCompare(b.file));
}
async function verifyPack(bytes,pack){
 let algorithm='SHA-256',data=bytes,expected=pack.sha256;
 if(pack.gitSha){const prefix=new TextEncoder().encode('blob '+bytes.length+'\0');data=new Uint8Array(prefix.length+bytes.length);data.set(prefix);data.set(bytes,prefix.length);algorithm='SHA-1';expected=pack.gitSha;}
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest(algorithm,data)),x=>x.toString(16).padStart(2,'0')).join('');if(hash!==expected)throw Error('pack checksum');
}
async function syncRemote(){
 if(!syncAllowed()||busy||syncController)return false;
 const controller=new AbortController();syncController=controller;lastSync=Date.now();
 const timeout=setTimeout(()=>controller.abort(),120000);let added=false;
 const mayContinue=()=>!controller.signal.aborted&&syncAllowed();
 const options={cache:'no-store',credentials:'same-origin',signal:controller.signal};
 try{
  const url=feedURL(),packs=await getPacks(url,options);
  for(const pack of packs){
   if(!mayContinue()||busy)break;
   state=await readState();if(!mayContinue()||busy)break;if((state.remotePacks||[]).includes(pack.id))continue;
   try{
    const download=await fetch(new URL(encodeURIComponent(pack.file),url),options);if(!download.ok)throw Error('pack download');
    const bytes=await limitedBytes(download,pack.bytes,true);if(!mayContinue()||busy)break;
    await verifyPack(bytes,pack);if(!mayContinue()||busy)break;
    // Only the validated local import locks Start, not the download.
    root.TrainingTracker?.pause();status=8;setBusy(true);
    try{const result=await importFile(new Blob([bytes],{type:'application/zip'}),pack.id,mayContinue);status=tr(9,result);added=true;}
    finally{setBusy(false);}
   }catch(error){if(controller.signal.aborted)break;status=10;render();/* A later pack can still succeed. */}
  }
 }catch(_){/* Missing/invalid feed and offline never interrupt practice. */}
 finally{clearTimeout(timeout);syncController=null;const again=syncAgain;syncAgain=false;if(again)requestSync(true);}
 return added;
}
async function setup(){$('galleryManage').addEventListener('toggle',()=>{if($('galleryManage').open)root.TrainingTracker?.pause();});try{await mutate(s=>reconcile(s,intervals()));loaded=true;render();}catch(_){storageFail();} $('galleryImport').onclick=()=>$('galleryFile').click();$('galleryFile').onchange=async e=>{const files=[...e.target.files];if(!files.length||practice||busy)return;root.TrainingTracker?.pause();status=8;setBusy(true);let n=0,d=0,failed=false,conflict=false;for(const file of files){try{const result=await importFile(file);n+=result.n;d+=result.d;}catch(error){failed=true;conflict=conflict||error?.message==='gallery-credit-conflict';}}status=failed?(conflict?((n||d?tr(9,{n,d})+' ':'')+conflictMessage()):(n||d?tr(9,{n,d})+' '+tr(10):10)):tr(9,{n,d});e.target.value='';setBusy(false);if(!$('galleryCollectionPanel').hidden)showCollection(collectionMode);};$('galleryEnabled').onchange=e=>{const value=e.target.checked;root.TrainingTracker?.pause();serial(async()=>{await mutate(s=>{s.enabled=value;distribute(s);});render();if(value)requestSync(true);else syncController?.abort();}).catch(storageFail);};$('galleryCollection').onclick=()=>{root.TrainingTracker?.pause();if($('galleryCollectionPanel').hidden){collectionPage=0;showCollection(collectionMode);}else{$('galleryCollectionPanel').hidden=true;clearCollection();}};$('galleryShowAll').onclick=()=>{collectionPage=0;showCollection('all');};$('galleryShowFav').onclick=()=>{collectionPage=0;showCollection('favorites');};$('galleryShowWaiting').onclick=()=>{collectionPage=0;showCollection('waiting');};$('galleryClearWaiting').onclick=()=>{root.TrainingTracker?.pause();clearWaitingQueue();};$('galleryPrev').onclick=()=>{collectionPage--;showCollection(collectionMode);};$('galleryNext').onclick=()=>{collectionPage++;showCollection(collectionMode);};$('galleryFavoriteToggle').onclick=()=>{root.TrainingTracker?.pause();toggleFavorite();};$('galleryDeleteImage').onclick=()=>{root.TrainingTracker?.pause();removeUnlockedImage();};$('galleryClose').onclick=()=>{const dialog=$('galleryDetail');if(typeof dialog.close==='function')dialog.close();else{dialog.removeAttribute('open');closeDetail();}};$('galleryDetail').addEventListener('close',closeDetail);$('galleryBackup').onclick=async()=>{if(busy||practice)return;root.TrainingTracker?.pause();status=13;setBusy(true);try{const blob=await exportBackup(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Ear-Trainer-Gallery-Backup.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);status=14;}catch(_){status=15;}finally{setBusy(false);}};root.addEventListener('pageshow',()=>{serial(async()=>{await mutate(s=>reconcile(s,intervals()));render();requestSync();}).catch(storageFail);});root.addEventListener('online',()=>requestSync(true));root.addEventListener('focus',()=>requestSync());document.addEventListener('visibilitychange',()=>{if(document.hidden)syncController?.abort();else requestSync();});root.addEventListener('pagehide',()=>syncController?.abort());setInterval(()=>requestSync(),SYNC_INTERVAL);requestSync(true);}
root.EarGallery={credit,render,setPractice,importFile,exportBackup,readState,syncRemote,get busy(){return busy;},get loaded(){return loaded;}};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup);else setup();
})(window);
