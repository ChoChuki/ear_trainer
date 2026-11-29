/* TEST ONLY: small asynchronous IDB test double for the gallery in opaque-origin
 * browser tests. Production always uses native IndexedDB. */
(function(){
 const native=window.indexedDB, stores=new Map();
 const later=(fn)=>setTimeout(fn,0);
 const db={createObjectStore(name){stores.set(name,new Map());},close(){},transaction(names,mode){
   const tx={error:null,oncomplete:null,onabort:null,onerror:null,aborted:false,abort(){this.aborted=true;later(()=>this.onabort?.());}};
   let pending=0;
   function req(fn){const r={result:undefined,error:null};pending++;later(()=>{if(tx.aborted)return;try{r.result=fn();r.onsuccess?.();}catch(e){r.error=e;r.onerror?.();tx.error=e;tx.onerror?.();}finally{pending--;if(!pending&&!tx.aborted)later(()=>{if(!pending&&!tx.aborted)tx.oncomplete?.();});}});return r;}
   tx.objectStore=name=>({get:key=>req(()=>structuredClone(stores.get(name).get(key))),delete:key=>req(()=>{stores.get(name).delete(key);}),put:(v,k)=>req(()=>{stores.get(name).set(k,structuredClone(v));return k;})});return tx;
 }};
 Object.defineProperty(window,'indexedDB',{configurable:true,value:{open(name,...args){if(name!=='ear-trainer-gallery-v1')return native.open(name,...args);const r={result:db};later(()=>{if(!stores.size)r.onupgradeneeded?.();r.onsuccess?.();});return r;}}});
 window.__galleryDisk=stores;
})();
