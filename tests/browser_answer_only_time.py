"""Exercise real unified UI and tracker; freeze wall time to test exact accounting.
Audio and response deadlines use the browser's real performance clock.
"""
import re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
VERSION=re.search(r'const APP_VERSION = "([0-9.]+)";', (ROOT/'app.js').read_text()).group(1)
shim='''<script>{const st={};Object.defineProperty(window,'localStorage',{value:new Proxy(st,{get(t,k){if(k==='getItem')return key=>Object.prototype.hasOwnProperty.call(t,key)?t[key]:null;if(k==='setItem')return (key,value)=>{t[key]=String(value)};if(k==='removeItem')return key=>delete t[key];return t[k];}})});window.wall=Date.parse('2026-11-29T12:00:00+09:00');Date.now=()=>wall;}</script>'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
 for entry in (sys.argv[1:] or ['index.html','single-file/index.html']):
  html=(ROOT/entry).read_text()
  if entry=='index.html':
   def inline(m):
    name=m[1];body=(ROOT/name).read_text()
    if name=='app.js':body='\n'.join((ROOT/'vendor'/x).read_text() for x in ['0000_JCLive_sf2_file.js','0400_JCLive_sf2_file.js'])+'\n'+body
    return '<script>\n'+body+'\n</script>'
   html=re.sub(r'<script src="\./([^"]+)"></script>',inline,html)
   html=re.sub(r'<link rel="stylesheet" href="\./([^"]+)">',lambda m:'<style>'+ (ROOT/m[1]).read_text()+'</style>',html)
  html=html.replace('<head>','<head>'+shim,1).replace('const pageOptions = new URLSearchParams(location.search);','const pageOptions = new URLSearchParams("instrument=violin");',1)
  page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,service_workers='block');errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(html,wait_until='domcontentloaded');page.wait_for_function('ready',timeout=10000)
  assert page.text_content('#appVersion')==VERSION
  page.evaluate("""()=>{UnifiedModel.drawAP=()=>65;UnifiedModel.drawRP=()=>({reference:60,target:67,size:7,direction:'higher'});cfg.known=[4,5];cfg.octaves=[4,5];cfg.mask=true;cfg.auto=false;cfg.apLimit=null;cfg.rpLimit=null;renderSettings();}""")
  def ms():return page.evaluate('TrainingTracker.summary().localMs')
  def advance(n):page.evaluate('(n)=>wall+=n',n)
  def frozen(n):
   before=ms();advance(n);page.wait_for_timeout(1100);assert ms()==before,(entry,'unexpected time',before,ms())
  def phase(p):page.wait_for_function(f"phase==='{p}'",timeout=10000)
  def tap(s):page.locator(s).first.tap()
  # Setup preview and free play do not count.
  tap('#selectionPreviewKeys [data-preview-midi="64"]');frozen(4000);assert ms()==0
  tap('#playButton');phase('countdown');advance(3000);phase('answer');assert ms()==0
  advance(1000);tap('#otherButton');phase('done');assert ms()==1000
  frozen(30000)
  tap('#apNameKeys [data-pc="4"]');tap('#apOctaveKeys [data-octave="4"]');frozen(2000)
  tap('#replayButton');frozen(2000);assert ms()==1000
  tap('#nextButton');phase('loading');advance(10000);phase('answer');assert ms()==1000
  advance(800);tap('#replayButton');phase('loading');assert ms()==1800
  advance(8000);phase('answer');assert ms()==1800
  advance(1200);tap('#playButton');phase('idle');assert ms()==3000
  page.locator('#modeSelect').select_option('free');tap('#keyboard [data-midi="64"]');frozen(4000);assert ms()==3000
  page.locator('#modeSelect').select_option('interval');page.locator('#displaySelect').select_option('buttons');tap('#playButton');phase('loading');advance(5000);phase('answer');assert ms()==3000
  advance(600);tap('#intervalAnswers [data-interval="7"]');phase('done');assert ms()==3600
  frozen(30000);tap('#intervalAnswers [data-interval="5"]');frozen(4000);tap('#playButton');phase('idle');assert ms()==3600
  # Real timeout callback with a deliberately advanced wall clock.
  page.evaluate('cfg.rpLimit=500;renderSettings()');tap('#playButton');phase('answer');advance(5000);phase('done');elapsed=ms()-3600;assert 0<elapsed<=500,elapsed
  frozen(30000);tap('#playButton');phase('idle');assert not errors,errors
  print('PASS',entry,'AP/RP answer-only accounting, preview/review/free play, countdown/loading, replay, stop, timeout',flush=True);page.close()
 browser.close()
