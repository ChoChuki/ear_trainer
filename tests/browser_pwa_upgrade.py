"""Optional real HTTP/Service Worker migration check. Pass extracted old release path."""
import re,http.server,threading,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]; OLD=Path(sys.argv[1]).resolve()
version=lambda root:re.search(r'const APP_VERSION = "([0-9.]+)";', (root/'app.js').read_text()).group(1)
current=[OLD]
class Handler(http.server.SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(current[0]),**kw)
 def log_message(self,*a):pass
 def end_headers(self):self.send_header('Cache-Control','no-store');super().end_headers()
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'],headless=True)
  page=browser.new_page(viewport={'width':390,'height':844})
  page.goto(f'http://127.0.0.1:{server.server_port}/',wait_until='domcontentloaded');page.wait_for_function('ready');assert page.text_content('#appVersion')==version(OLD)
  page.wait_for_function('!!navigator.serviceWorker.controller')
  page.evaluate("cfg.known=[4,5];cfg.octaves=[3,4,5,6];saveConfig();localStorage.setItem('upgrade-test-sentinel','preserve')")
  current[0]=ROOT
  page.evaluate('navigator.serviceWorker.getRegistration().then(r=>r.update())')
  page.locator('#updateButton').wait_for(state='visible',timeout=15000);page.locator('#updateButton').click()
  page.wait_for_function(f"document.getElementById('appVersion').textContent==='{version(ROOT)}'&&ready")
  assert page.evaluate("localStorage.getItem('upgrade-test-sentinel')")== 'preserve'
  assert page.evaluate('cfg.known')==[4,5] and page.evaluate('cfg.octaves')==[4,5,6]
  assert page.locator('#galleryManage').count()==0 and page.evaluate("typeof EarGallery==='undefined'")
  keys=page.evaluate('caches.keys()');assert any(k.endswith(':'+version(ROOT)) for k in keys);assert not any(k.endswith(':'+version(OLD)) for k in keys)
  print('PASS real cache upgrade, selected notes retained, invalid octave removed, old module absent')
  browser.close()
finally:server.shutdown()
