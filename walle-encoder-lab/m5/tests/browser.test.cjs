const {chromium}=require('playwright');const fs=require('node:fs');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:['--no-sandbox']});try{
const page=await browser.newPage({viewport:{width:1366,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto(process.env.WALLE_TEST_URL||'http://localhost:8765/walle-encoder-lab/');await page.getByRole('link',{name:'Open M5 Lab'}).click();await page.getByRole('heading',{name:'Straight-Line Control Lab',exact:true}).waitFor();
await page.locator('#simulate').click();await page.getByRole('button',{name:'Open Loop',exact:true}).click();await page.locator('#short').click();await page.locator('#start').click();await page.waitForFunction(()=>document.querySelector('#measure').hidden===false,{},{timeout:15000});fs.mkdirSync('m5-screenshots',{recursive:true});for(const [width,height] of [[1366,768],[1920,1080]]){await page.setViewportSize({width,height});await page.screenshot({path:'m5-screenshots/'+width+'x'+height+'-11-simulated-completed-run.png',fullPage:true});}await page.locator('#physical-distance').fill('180');await page.locator('#save').click();await page.getByRole('button',{name:'Gain Comparison',exact:true}).click();assert.match(await page.locator('#runs').textContent(),/simulation/);await page.locator('[data-pick]').first().check();assert(await page.locator('#comparison-plots svg').count()>0);
await page.getByRole('button',{name:'Final Acceptance',exact:true}).click();await page.locator('#start').click();await page.waitForTimeout(200);await page.locator('#stop').click();await page.waitForFunction(()=>document.querySelector('#measure').hidden===false);await page.locator('#physical-distance').fill('910');await page.locator('#contact').selectOption('no');await page.locator('#centre').selectOption('yes');await page.locator('#save').click();assert.match(await page.locator('#streak').textContent(),/0 \/ 3/);
await page.reload();await page.getByRole('button',{name:'Gain Comparison',exact:true}).click();assert.match(await page.locator('#runs').textContent(),/simulation/);
await page.getByText('Filter the list',{exact:true}).click();await page.locator('#filter-source').selectOption('hardware');assert.equal(await page.locator('[data-pick]').count(),0);await page.locator('#filter-source').selectOption('simulation');assert(await page.locator('[data-pick]').count()>0);await page.locator('#filter-source').selectOption('');
// All pages, both requested desktop resolutions; full-page captures include scrollable content.
const names=['Overview & Connection','Calibration & Hardware Check','Open Loop','P Controller','PI Controller','Gain Comparison','Wall Centering','Speed Profile','Final Acceptance','Reports & Export'];
await page.locator('#simulate').click();fs.mkdirSync('m5-screenshots',{recursive:true});
for(const [width,height] of [[1366,768],[1920,1080],[390,844]]){
 await page.setViewportSize({width,height});
 for(let i=0;i<names.length;i++){
  await page.getByRole('button',{name:names[i],exact:true}).click();if(i===5){await page.locator('[data-pick]').first().check();await page.locator('[data-pick]').last().check();}await page.evaluate(()=>window.scrollTo(0,0));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),names[i]+' page overflow at '+width);
  if(width!==390)await page.screenshot({path:'m5-screenshots/'+width+'x'+height+'-'+String(i+1).padStart(2,'0')+'.png',fullPage:true});
 }
}
assert.deepEqual(errors,[]);
const hw=await browser.newPage({viewport:{width:1366,height:768}});hw.on('pageerror',e=>errors.push(e.message));
await hw.addInitScript(()=>{
 const enc=new TextEncoder();let controller,timer,ms=0,id=0,run=false,reason='boot',count=0,config=[],paused=false,coastStep=0,ticks=100,after=0;
 const push=s=>controller.enqueue(enc.encode(s+'\n'));
 // The installed firmware: speed, distance and phase freeze at the cutoff while the raw counts stay live
 const countsOnly=()=>{ms+=100;count++;ticks+=run?100:Math.max(0,60-20*after++);push('M5T,'+[ms,id,run?1:0,reason,ticks,-ticks,10,10,50,50,10,0,0,run?40:0,run?40:0,0,0,0,0,40,35,120,37,0,3,0,1,20,count,count,count,1000,ms,7.5,1,1,1,0,0,0].join(','));};
 const frame=()=>{if(paused)return;if(window.mockCountsOnly)return countsOnly();ms+=100;count++;const profile=+config[0]===4,coast=profile&&!run&&reason==='target'&&coastStep>0;const phase=coast?(coastStep===1?6:coastStep<7?4:5):0,velocity=coast?Math.max(0,65-15*(coastStep-1)):0;const v=[ms,id,run?1:0,reason,100,-100,10,10,velocity,velocity,10,0,0,run?40:0,run?40:0,0,0,0,0,40,35,120,37,0,phase,0,1,20,count,count,count,1000,ms,7.5,1,1,1,0,0,0];push('M5T,'+v.join(','));if(coast)coastStep=coastStep===7?0:coastStep+1;};
 const port={open:async()=>{},close:async()=>{clearInterval(timer);},readable:new ReadableStream({start(c){controller=c;timer=setInterval(frame,100);},cancel(){clearInterval(timer);}}),writable:new WritableStream({write(bytes){const [cmd,...args]=new TextDecoder().decode(bytes).trim().split(' ');if(cmd==='M5HELLO')push('M5H,1,1,PCNT-TOF');if(cmd==='M5CFG'){config=args;window.mockConfig=config;push('M5A,CONFIG,0');}if(cmd==='M5MANUAL'||cmd==='M5START'){id=+args[0];coastStep=after=0;run=true;reason='running';push('M5A,START,'+id);frame();setTimeout(()=>{run=false;reason=cmd==='M5MANUAL'?'manual-complete':'target';if(+config[0]===4&&reason==='target')coastStep=1;frame();},400);}if(cmd==='M5STOP'){coastStep=0;run=false;reason='manual-stop';push('M5A,STOP,0');frame();}}})};
 Object.defineProperty(navigator,'serial',{value:{requestPort:async()=>port}});window.mockPause=()=>{paused=true;};window.mockBoot=()=>push('M5BOOT,1');
});
await hw.goto((process.env.WALLE_TEST_URL||'http://localhost:8765/walle-encoder-lab/').replace(/\/?$/,'/')+'m5/');
await hw.locator('#connect').click();await hw.waitForFunction(()=>document.querySelector('#setup').disabled===false);
await hw.getByRole('button',{name:'Calibration & Hardware Check',exact:true}).click();
await hw.getByText('Motor direction tests',{exact:true}).click();await hw.locator('#setup').selectOption('lifted');await hw.locator('#armed').check();await hw.locator('[data-motor]').first().click();await hw.waitForTimeout(1000);assert(await hw.locator('#armed').isChecked());
await hw.locator('#setup').selectOption('floor');assert(!(await hw.locator('#armed').isChecked()));await hw.locator('#armed').check();
await hw.locator('#mapping-confirm').check();await hw.locator('#capture').click();await hw.waitForFunction(()=>document.querySelector('#cal-progress').textContent==='20 / 20');await hw.locator('#cal-apply').click();await hw.waitForFunction(()=>document.querySelector('#active-config').textContent.includes('acknowledged'));assert(await hw.locator('#armed').isChecked());assert.equal(await hw.evaluate(()=>window.mockConfig[15]),'35');assert.equal(await hw.evaluate(()=>window.mockConfig[16]),'37');await hw.screenshot({path:'m5-screenshots/1366x768-12-mock-serial-calibration.png',fullPage:true});
await hw.getByRole('button',{name:'Open Loop',exact:true}).click();assert(await hw.locator('#armed').isChecked());await hw.locator('#short').click();await hw.locator('#start').click();await hw.waitForFunction(()=>!document.querySelector('#measure').hidden);assert(await hw.locator('#armed').isChecked());await hw.locator('#save').click();assert(await hw.locator('#armed').isChecked());
// Mock hardware announces a passive tail, and only its real packet values enter the new chart and saved archive.
await hw.getByRole('button',{name:'Speed Profile',exact:true}).click();await hw.locator('#short').click();await hw.locator('#start').click();await hw.waitForFunction(()=>!document.querySelector('#measure').hidden);
assert(await hw.locator('#save').isDisabled());assert(await hw.locator('#stop').isEnabled());
await hw.waitForFunction(()=>!document.querySelector('#save').disabled);assert.match(await hw.locator('#result').textContent(),/final measured wheel speeds 0.0 \/ 0.0/);
await hw.locator('#save').click();
const saved=await hw.evaluate(()=>JSON.parse(localStorage.getItem('walle-m5-v1-runs')).at(-1));assert.equal(saved.postStop.at(-1).phase,5);assert.equal(saved.postStop.at(-1).vl,0);assert(saved.postStop.length>=1);assert.equal(saved.source,'hardware');
await hw.getByRole('button',{name:'Reports & Export',exact:true}).click();await hw.locator('[data-replay]').last().click();
assert.match(await hw.locator('#replay').textContent(),/final measured wheel speeds 0.0 \/ 0.0/);await hw.locator('#replay [data-do=close]').click();
await hw.getByRole('button',{name:'Speed Profile',exact:true}).click();
// Firmware without capture phases: the tail comes from its live raw counts, never from the frozen speed it reports.
await hw.evaluate(()=>{window.mockCountsOnly=true;});await hw.locator('#start').click();await hw.waitForFunction(()=>!document.querySelector('#measure').hidden);assert(await hw.locator('#save').isDisabled());
await hw.waitForFunction(()=>!document.querySelector('#save').disabled);assert.match(await hw.locator('#result').textContent(),/raw encoder counts: final measured wheel speeds 0.0 \/ 0.0/);await hw.locator('#save').click();
const older=await hw.evaluate(()=>JSON.parse(localStorage.getItem('walle-m5-v1-runs')).at(-1));assert(older.postStop[0].vl>0);assert.equal(older.postStop.at(-1).vl,0);assert.equal(older.postStop.at(-1).phase,5);assert(older.postStop.every(t=>t.speed_source==='raw-counts'));
await hw.evaluate(()=>{window.mockCountsOnly=false;});
await hw.locator('#stop').click();assert(!(await hw.locator('#armed').isChecked()));await hw.locator('#armed').check();await hw.evaluate(()=>window.mockPause());await hw.waitForFunction(()=>!document.querySelector('#armed').checked);await hw.evaluate(()=>window.mockBoot());await hw.waitForFunction(()=>document.querySelector('#connection').textContent.startsWith('Disconnected'));assert(!(await hw.locator('#armed').isChecked()));assert.deepEqual(errors,[]);await hw.close();
console.log('All ten M5 pages captured at 1366x768 and 1920x1080; no page-level overflow at desktop/mobile sizes. Mock serial tests: lifted/floor safety, calibration, config ACK, normal completion, STOP, stale telemetry and reboot passed.');
console.log('M5 selector, simulation, saved run, comparison, stop, simulated acceptance rejection and persistence passed');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
