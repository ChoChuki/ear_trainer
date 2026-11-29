"""Serve a previous release then the current one on the same origin. Test real SW + IDB."""
import re
import functools, http.server, threading, sys, tempfile, zipfile, json, io
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image
ROOT=Path(__file__).resolve().parents[1]
VERSION=re.search(r'const APP_VERSION = "([0-9.]+)";', (ROOT/"app.js").read_text()).group(1)
OLD=Path(sys.argv[1]).resolve()
OLD_VERSION=re.search(r'const APP_VERSION = "([0-9.]+)";', (OLD/"app.js").read_text()).group(1)
current=[OLD]
class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self,*a,**kw): super().__init__(*a,directory=str(current[0]),**kw)
    def log_message(self,*a): pass
    def end_headers(self):
        self.send_header('Cache-Control','no-store');super().end_headers()
    def do_GET(self):
        if self.path.split('?')[0].startswith('/gallery/'):
            self.send_error(404);return
        super().do_GET()
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/'
# Small neutral images, no actual blind-box contents.
with tempfile.TemporaryDirectory() as td:
    pack=Path(td)/'test.zip'
    with zipfile.ZipFile(pack,'w') as z:
        for i,c in enumerate(['red','green','blue']):
            out=io.BytesIO();Image.new('RGB',(64,48),c).save(out,'PNG');z.writestr(f'{i}.png',out.getvalue())
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
        context=browser.new_context(viewport={'width':390,'height':844},accept_downloads=True)
        page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(url,wait_until='domcontentloaded');page.wait_for_function('ready&&EarGallery.loaded',timeout=15000)
        assert page.text_content('#appVersion')==OLD_VERSION
        page.wait_for_function('!!navigator.serviceWorker.controller',timeout=15000)
        page.locator('#galleryManage summary').click();page.locator('#galleryFile').set_input_files(str(pack));page.wait_for_function('EarGallery.readState().then(s=>s.items.length===3)')
        page.evaluate('''async()=>{const s=await EarGallery.readState(),t=Date.now()+1000;await EarGallery.credit(t,t+480000)}''')
        before=page.evaluate('EarGallery.readState()');assert [x['ms'] for x in before['items']]==[360000,120000,0],before
        print('PASS old release cached; gallery data seeded',flush=True)
        current[0]=ROOT
        page.reload(wait_until='domcontentloaded');page.wait_for_function('ready&&EarGallery.loaded')
        page.evaluate('navigator.serviceWorker.getRegistration().then(r=>r.update())')
        page.wait_for_function('navigator.serviceWorker.getRegistration().then(r=>!!r.waiting)',timeout=15000)
        page.locator('#updateButton').wait_for(state='visible',timeout=10000)
        page.locator('#updateButton').click();page.wait_for_function(f"document.getElementById('appVersion').textContent==='{VERSION}'&&EarGallery.loaded",timeout=15000)
        after=page.evaluate('EarGallery.readState()');assert after['items']==before['items'] and after['bankMs']==before['bankMs'],(before,after)
        assert any(k.endswith(':'+VERSION) for k in page.evaluate('caches.keys()'));assert not any(k.endswith(':'+OLD_VERSION) for k in page.evaluate('caches.keys()'))
        print(f'PASS {OLD_VERSION} -> {VERSION} update via button, old cache removed, gallery data retained',flush=True)
        if page.locator('#galleryManage').get_attribute('open') is None: page.locator('#galleryManage summary').click()
        page.locator('#galleryCollection').click();page.locator('#galleryCollectionGrid button').first.click();page.locator('#galleryDetail').wait_for(state='visible')
        assert page.text_content('#galleryDeleteImage')=='Remove image'
        page.locator('#galleryFavoriteToggle').click();page.wait_for_function('EarGallery.readState().then(s=>s.items[0].favorite===true)')
        page.locator('#galleryClose').click();page.locator('#galleryShowFav').click();page.wait_for_function("document.querySelectorAll('#galleryCollectionGrid button').length===1")
        with page.expect_download() as download: page.locator('#galleryBackup').click()
        with zipfile.ZipFile(download.value.path()) as z: assert json.loads(z.read('manifest.json'))['images'][0]['favorite'] is True
        page.on('dialog',lambda d:d.accept())
        page.locator('#galleryCollectionGrid button').first.click();page.locator('#galleryDeleteImage').click();page.wait_for_function('EarGallery.readState().then(s=>s.items.length===2)')
        page.locator('#galleryClearWaiting').click();page.wait_for_function('EarGallery.readState().then(s=>s.items.length===0&&s.bankMs===120000)')
        page.reload(wait_until='domcontentloaded');page.wait_for_function('EarGallery.loaded');assert page.evaluate('EarGallery.readState().then(s=>s.items.length===0&&s.bankMs===120000)')
        assert not errors,errors
        print('PASS favorite/filter/backup/delete/clear queue; partial time retained after reload',flush=True)
        browser.close()
server.shutdown()
