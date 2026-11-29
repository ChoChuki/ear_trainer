"""Gallery management UI regression using Chromium and the gallery IDB test double."""
import re
import io, tempfile, zipfile, json, base64
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
VERSION=re.search(r'const APP_VERSION = "([0-9.]+)";', (ROOT/"app.js").read_text()).group(1)
html=(ROOT/'single-file/index.html').read_text()
shim="""<script>{const store={};Object.defineProperty(window,'localStorage',{value:new Proxy(store,{get(t,k){if(k==='getItem')return key=>Object.prototype.hasOwnProperty.call(t,key)?t[key]:null;if(k==='setItem')return (key,value)=>{t[key]=String(value)};if(k==='removeItem')return key=>delete t[key];return t[k];}})});}</script>"""
html=html.replace('<head>','<head>'+shim+'<script>'+(ROOT/'tests/gallery-memory-idb.js').read_text()+'</script>',1)
with tempfile.TemporaryDirectory() as td:
 pack=Path(td)/'test.zip'
 with zipfile.ZipFile(pack,'w') as z:
  for i,c in enumerate(['red','green','blue']):
   out=io.BytesIO();Image.new('RGB',(64,48),c).save(out,'PNG');z.writestr(f'{i}.png',out.getvalue())
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
  page=b.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(html,wait_until='domcontentloaded');page.wait_for_function('ready&&EarGallery.loaded',timeout=10000)
  assert page.text_content('#appVersion')==VERSION
  page.locator('#galleryManage summary').click();page.locator('#galleryFile').set_input_files(str(pack));page.wait_for_function('!EarGallery.busy && EarGallery.readState().then(s=>s.items.length===3)',timeout=10000)
  page.evaluate('''async()=>{const t=Date.now()+1000;await EarGallery.credit(t,t+480000)}''')
  assert [x['ms'] for x in page.evaluate('EarGallery.readState()')['items']]==[360000,120000,0]
  page.locator('#galleryCollection').click();page.locator('#galleryCollectionGrid button').first.click();page.locator('#galleryDetail').wait_for(state='visible');assert page.text_content('#galleryDeleteImage')=='Remove image'
  page.locator('#galleryFavoriteToggle').click();page.wait_for_function('EarGallery.readState().then(s=>s.items[0].favorite===true)');page.locator('#galleryClose').click();page.locator('#galleryShowFav').click();page.wait_for_function("document.querySelectorAll('#galleryCollectionGrid button').length===1")
  raw=page.evaluate("""async()=>{const b=await EarGallery.exportBackup();return new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result.split(',')[1]);f.readAsDataURL(b)})}""")
  with zipfile.ZipFile(io.BytesIO(base64.b64decode(raw))) as z: assert json.loads(z.read('manifest.json'))['images'][0]['favorite'] is True
  page.on('dialog',lambda d:d.accept())
  page.locator('#galleryCollectionGrid button').first.click();page.locator('#galleryDeleteImage').click();page.wait_for_function('EarGallery.readState().then(s=>s.items.length===2)')
  page.locator('#galleryClearWaiting').click();page.wait_for_function('EarGallery.readState().then(s=>s.items.length===0&&s.bankMs===120000)')
  assert page.evaluate("__galleryDisk.get('images').size") == 0
  assert not errors,errors
  print(f'PASS {VERSION} gallery favorite/filter/backup/delete/clear queue; partial time retained; image blobs deleted',flush=True)
  b.close()
