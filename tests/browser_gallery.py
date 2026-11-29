"""Real browser ZIP, practice and gallery UI; --memory uses an IDB test double."""
import sys, json, zipfile, re
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
VERSION=re.search(r'const APP_VERSION = "([0-9.]+)";', (ROOT/"app.js").read_text()).group(1)
PACK=Path(sys.argv[1]) if len(sys.argv)>1 else ROOT.parent/'Ear_Trainer_Gallery_Pack_001.zip'
ENTRY=sys.argv[2] if len(sys.argv)>2 else 'index.html'
MEMORY="--memory" in sys.argv
MIME={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
 context=b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,service_workers='block',accept_downloads=True)
 page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def route(r):
  from urllib.parse import urlparse, unquote
  f=ROOT/unquote(urlparse(r.request.url).path).lstrip('/')
  if f.is_file():r.fulfill(status=200,body=f.read_bytes(),content_type=MIME.get(f.suffix,'application/octet-stream'))
  else:r.fulfill(status=404,body='')
 if MEMORY:
  html=(ROOT/ENTRY).read_text()
  if ENTRY=='index.html':
   def inline(m):
    name=m[1];source=(ROOT/name).read_text()
    if name=='app.js':source='\n'.join((ROOT/'vendor'/x).read_text() for x in ['0000_JCLive_sf2_file.js','0400_JCLive_sf2_file.js'])+'\n'+source
    return '<script>\n'+source+'\n</script>'
   html=re.sub(r'<script src="\./([^"]+)"></script>',inline,html)
   html=re.sub(r'<link rel="stylesheet" href="\./([^"]+)">',lambda m:'<style>\n'+(ROOT/m[1]).read_text()+'\n</style>',html)
  shim="""<script>{const store={};Object.defineProperty(window,'localStorage',{value:new Proxy(store,{get(t,k){if(k==='getItem')return key=>Object.prototype.hasOwnProperty.call(t,key)?t[key]:null;if(k==='setItem')return (key,value)=>{t[key]=String(value)};if(k==='removeItem')return key=>delete t[key];if(k==='clear')return ()=>{for(const k in t)delete t[k]};return t[k];}})});}</script>"""
  html=html.replace('<head>','<head>'+shim+'<script>'+ (ROOT/'tests/gallery-memory-idb.js').read_text()+'</script>',1)
  page.set_content(html,wait_until='domcontentloaded')
 else:
  page.route('http://ear-trainer.test/**',route)
  page.goto('http://ear-trainer.test/'+ENTRY,wait_until='domcontentloaded')
 page.wait_for_function('ready&&EarGallery.loaded',timeout=20000)
 assert page.text_content('#appVersion')==VERSION
 assert page.locator('#todayTraining').is_visible();assert page.text_content('#todayTraining').endswith('00:00')
 page.locator('#galleryManage summary').tap();page.locator('#galleryFile').set_input_files(str(PACK));page.wait_for_function("!EarGallery.busy && document.getElementById('galleryNotice').textContent.includes('Added 10')",timeout=25000)
 state=lambda:page.evaluate('EarGallery.readState()')
 s=state();assert len(s['items'])==10 and all(x['ms']==0 for x in s['items']);ids=[x['id'] for x in s['items']]
 assert not page.locator('#galleryProgress').is_visible();assert page.locator('#galleryCollectionGrid img').count()==0
 if MEMORY:
  normalized=page.evaluate('''async()=>{const a=[];for(const [id,blob] of window.__galleryDisk.get('images')){const bm=await createImageBitmap(blob);a.push({w:bm.width,h:bm.height,size:blob.size});bm.close();}return a;}''')
  assert len(normalized)==10 and max(max(x['w'],x['h']) for x in normalized)<=1536
  if 'Blind_Box_v6' in PACK.name:
   assert any(x['h']>x['w'] for x in normalized)
   optimized=ROOT/'gallery/2026-11-29_Image_Blind_Box_v6.zip'
   page.locator('#galleryFile').set_input_files(str(optimized));page.wait_for_function("!EarGallery.busy && document.getElementById('galleryNotice').textContent.includes('Added 0')",timeout=25000)
   assert [x['id'] for x in state()['items']]==ids
   print('PASS raw/optimized deduplication; normalized total bytes',sum(x['size'] for x in normalized),flush=True)
 page.locator('#galleryFile').set_input_files(str(PACK));page.wait_for_function("!EarGallery.busy && document.getElementById('galleryNotice').textContent.includes('Added 0')",timeout=25000);assert [x['id'] for x in state()['items']]==ids
 page.locator('#galleryCollection').tap();assert page.locator('#galleryCollectionGrid img').count()==0
 page.locator('#modeSelect').select_option('interval');page.locator('#answerLimitSelect').fill('0');page.locator('#answerLimitSelect').press('Tab');page.locator('#playButton').tap();page.wait_for_function("phase==='answer'",timeout=10000)
 assert page.locator('#galleryProgress').is_visible();assert page.locator('#galleryManage').is_hidden()
 page.wait_for_function("document.getElementById('galleryImage').naturalWidth>0")
 for w,h in [(390,844),(320,568),(1280,800)]:
  page.set_viewport_size({'width':w,'height':h});page.evaluate('window.scrollTo(0,0)')
  m=page.evaluate('''()=>{const r=id=>document.getElementById(id).getBoundingClientRect();return {g:r('galleryProgress').bottom,c:r('controls').top,fit:getComputedStyle(document.getElementById('galleryImage')).objectFit};}''')
  assert m['g']<=m['c']+1 and m['fit']=='contain',m
 page.set_viewport_size({'width':390,'height':844});page.wait_for_timeout(2200)
 assert state()['items'][0]['ms']>=1000;assert page.text_content('#todayTraining')!='Today 00:00'
 q=page.evaluate('trial');wrong=1 if q['size']!=1 else 2;page.locator(f'#intervalAnswers [data-interval="{wrong}"]').tap();page.wait_for_function("phase==='done'");assert page.evaluate('session.reviewPaused&&nextTimer===null');page.wait_for_timeout(2400);assert page.evaluate("phase==='done'")
 page.locator('#playButton').tap();page.wait_for_timeout(100);s=state();ms=s['items'][0]['ms'];page.wait_for_timeout(1200);assert state()['items'][0]['ms']==ms
 page.evaluate('''async()=>{const s=await EarGallery.readState(), start=Date.now()+1000;await EarGallery.credit(start,start+360000-s.items[0].ms-1000)}''');assert state()['items'][0]['ms']==359000
 page.evaluate('''async()=>{const s=await EarGallery.readState();await EarGallery.credit(s.lastEnd,s.lastEnd+1000)}''');assert state()['items'][0]['ms']==360000 and state()['items'][1]['ms']==0
 page.evaluate('''async()=>{const s=await EarGallery.readState();await EarGallery.credit(s.lastEnd-1000,s.lastEnd+2000)}''');assert state()['items'][1]['ms']==2000
 if MEMORY:
  page.wait_for_timeout(3100)
  page.add_script_tag(content=(ROOT/'gallery.js').read_text());page.wait_for_function('EarGallery.loaded')
 else:
  page.reload(wait_until='domcontentloaded');page.wait_for_function('ready&&EarGallery.loaded');page.locator('#galleryManage summary').tap()
 assert state()['items'][1]['ms']==2000
 if page.locator('#galleryManage').get_attribute('open') is None:page.locator('#galleryManage summary').tap()
 if page.locator('#galleryCollectionPanel').is_hidden():page.locator('#galleryCollection').tap()
 else:page.locator('#galleryCollection').tap();page.locator('#galleryCollection').tap()
 page.wait_for_function("document.querySelectorAll('#galleryCollectionGrid img').length===1");page.locator('#galleryCollectionGrid button').first.tap();page.locator('#galleryDetail').wait_for(state='visible');page.locator('#galleryClose').tap();assert page.locator('#galleryDetail').is_hidden()
 if MEMORY:
  from tempfile import NamedTemporaryFile
  import base64
  encoded=page.evaluate("""async()=>{const b=await EarGallery.exportBackup();return await new Promise(r=>{const fr=new FileReader();fr.onload=()=>r(fr.result.split(',')[1]);fr.readAsDataURL(b);});}""")
  tmp=NamedTemporaryFile(suffix='.zip',delete=False);tmp.write(base64.b64decode(encoded));tmp.close();backup=Path(tmp.name)
 else:
  with page.expect_download(timeout=30000) as download:page.locator('#galleryBackup').tap()
  backup=download.value.path();assert backup.is_file()
 with zipfile.ZipFile(backup) as z:
  manifest=json.loads(z.read('manifest.json'));assert len(manifest['images'])==10 and manifest['images'][0]['ms']==360000 and manifest['images'][1]['ms']==2000
 page.locator('#galleryFile').set_input_files(str(backup));page.wait_for_function("!EarGallery.busy && document.getElementById('galleryNotice').textContent.includes('Added 0')",timeout=25000);assert state()['items'][1]['ms']==2000
 page.locator('#galleryFile').set_input_files({'name':'broken.zip','mimeType':'application/zip','buffer':b'broken'});page.wait_for_function("!EarGallery.busy && document.getElementById('galleryNotice').textContent.includes('Cannot import')");assert len(state()['items'])==10
 page.locator('#galleryEnabled').uncheck();page.wait_for_function('EarGallery.readState().then(s=>!s.enabled)');page.evaluate('''async()=>{const s=await EarGallery.readState();await EarGallery.credit(s.lastEnd,s.lastEnd+360000)}''');assert state()['items'][1]['ms']==2000 and state()['bankMs']==360000
 assert not errors,errors
 print('PASS',ENTRY,'real ZIP import, duplicate, no spoiler, RP activity and pause, exact 360s, overlapping credit, reload, unlocked-only collection, backup, bad ZIP, disable',flush=True)
 b.close()
