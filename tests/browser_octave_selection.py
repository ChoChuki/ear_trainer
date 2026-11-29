"""Real Chromium UI check of octave eligibility and removal of rewards."""
from pathlib import Path
import json,re,sys
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
VERSION=re.search(r'const APP_VERSION = "([0-9.]+)";', (ROOT/'app.js').read_text()).group(1)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
 for entry in ['index.html','single-file/index.html']:
  html=(ROOT/entry).read_text()
  if entry=='index.html':
   def inline(m):
    name=m[1];body=(ROOT/name).read_text()
    if name=='app.js':body='\n'.join((ROOT/'vendor'/x).read_text() for x in ['0000_JCLive_sf2_file.js','0400_JCLive_sf2_file.js'])+'\n'+body
    return '<script>\n'+body+'\n</script>'
   html=re.sub(r'<script src="\./([^"]+)"></script>',inline,html)
   html=re.sub(r'<link rel="stylesheet" href="\./([^"]+)">',lambda m:'<style>'+ (ROOT/m[1]).read_text()+'</style>',html)
  for inst,notes,octs,expected in [('violin',[4,5],[3,4,5,6],[4,5,6]),('piano',[0],[0,1,8],[1,8])]:
   cfg={'known':notes,'octaves':octs,'apLimit':None,'mask':False,'auto':False}
   storage={'ear-unified-settings-v1-'+inst:json.dumps(cfg),'earTrainerLanguage':'en','keep-history-sentinel':'keep'}
   shim='<script>window.deletedDBs=[];Object.defineProperty(window,"indexedDB",{value:{deleteDatabase:n=>deletedDBs.push(n)}});const st='+json.dumps(storage)+';Object.defineProperty(window,"localStorage",{value:{getItem:k=>st[k]??null,setItem:(k,v)=>st[k]=String(v),removeItem:k=>delete st[k]}});</script>'
   h=html.replace('<head>','<head>'+shim,1).replace('const pageOptions = new URLSearchParams(location.search);',f'const pageOptions = new URLSearchParams("instrument={inst}");',1)
   page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,service_workers='block');errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.set_content(h,wait_until='domcontentloaded');page.wait_for_function('ready',timeout=6000)
   assert page.text_content('#appVersion')==VERSION
   assert page.evaluate('cfg.octaves')==expected
   assert page.evaluate("JSON.parse(localStorage.getItem(cfgKey)).octaves")==expected
   assert page.locator('#galleryManage,#galleryProgress').count()==0 and page.evaluate("typeof EarGallery==='undefined'")
   assert page.evaluate('deletedDBs')==['ear-trainer-gallery-v1'] and page.evaluate("localStorage.getItem('keep-history-sentinel')")=='keep'
   if inst=='violin':
    assert page.locator('#octaves [data-octave="3"]').is_disabled()
    assert page.locator('#octaves [data-octave="6"]').is_enabled()
    page.locator('#learningNotes [data-pc="4"]').click()
    assert page.evaluate('cfg.octaves')==[4,5] and page.locator('#octaves [data-octave="6"]').is_disabled()
    page.locator('#learningNotes [data-pc="4"]').click()
    assert page.locator('#octaves [data-octave="6"]').is_enabled()
    page.locator('#playButton').click();page.wait_for_function("phase==='answer'",timeout=8000)
    assert page.evaluate('session.octaves.every(o=>o!==3)')
    page.locator('#playButton').click()
   else:assert page.locator('#octaves [data-octave="0"]').is_disabled()
   assert not errors,errors
   print('PASS',entry,inst,'octave normalization, settings persistence, no gallery, scoped cleanup',flush=True);page.close()
 browser.close()
