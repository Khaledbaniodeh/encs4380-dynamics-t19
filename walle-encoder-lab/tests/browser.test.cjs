const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const base = process.env.WALLE_TEST_URL ?? 'http://localhost:8765/';
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_BIN || undefined, args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1020},acceptDownloads:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript({path:path.join(__dirname,'synthetic-device.js')});
    // An offline workstation can still use WALL.E. Keep external downloads from blocking this smoke test.
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
    const integrated = !process.env.WALLE_STANDALONE;
    if (integrated) {
      await page.goto(base);
      await page.locator('.sys-cta a[data-entrance="motor"]').click();
      await page.waitForURL('**/my-system.html', {timeout:10000});
      assert.equal(await page.locator('#connect').textContent(), 'Connect Arduino');
      await page.getByRole('link',{name:'WALL.E Motor & Encoder Lab'}).click();
    } else await page.goto(base);
    if(await page.getByRole('link',{name:'Open M4 Lab →'}).count())await page.getByRole('link',{name:'Open M4 Lab →'}).click();
    await page.getByRole('heading',{name:'Motor & Encoder Lab'}).waitFor();
    if (process.env.WALLE_SCREENSHOT_DIR) await page.screenshot({path: path.join(process.env.WALLE_SCREENSHOT_DIR,'walle-desktop.png')});
    await page.locator('#connect').click();
    await page.waitForFunction(() => document.querySelector('#connection').textContent.includes('Simulation'));
    // Connecting alone never arms or moves anything.
    assert.ok((await page.evaluate(() => window.syntheticCommands)).every(command => /^(HELLO|PING) /.test(command)));
    const section = name => page.locator('#nav').getByRole('button',{name,exact:true}).click();
    const upload = (id, name, text) => page.locator(id).setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(text)});
    await section('Encoder Signals');
    await page.locator('#capture').click();
    await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('BUFFER OVERFLOW'));
    assert.match(await page.locator('#result').textContent(), /Simulation/);
    await page.locator('#zoom-in').click();
    assert.equal(Number(await page.locator('#time-scale').inputValue()),100);
    const dlPromise = page.waitForEvent('download');
    await page.locator('#control [data-export=wave]').click();
    const dl = await dlPromise;
    const csv = await fs.readFile(await dl.path(),'utf8');
    assert.match(csv,/end,200000,,,3,synthetic/);
    await page.locator('#wave-clear').click();
    await page.waitForFunction(() => document.querySelector('#result').hidden);
    await upload('#wave-import','synthetic.csv',csv);
    await page.waitForFunction(() => document.querySelector('#result').textContent.includes('Simulation'));
    await section('Counts per Turn');
    await page.locator('#cpr-start').click();
    await page.evaluate(() => window.syntheticRotate(600,0));
    await page.waitForTimeout(160);
    await page.locator('#cpr-finish').click();
    assert.match(await page.locator('#cal-table').textContent(),/120.00/);
    await page.getByRole('button',{name:'Robot numbers',exact:true}).click();
    await upload('#profile-import','bad.json','{"schema":1}');
    await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('incompatible'));
    for (const [id, value] of Object.entries({'cpr-left':'600','cpr-right':'600','ticks-left':'5','ticks-right':'5',track:'90'})) await page.locator('#'+id).fill(value);
    await page.locator('#save-profile').click();
    // Numbers saved while the device is synthetic must not reach storage.
    assert.equal(await page.evaluate(() => localStorage.getItem('walle-encoder-lab-profile-v1')), null);
    await section('Speed vs PWM');
    // This device runs the older sketch, which stops at 180.
    await page.locator('#pwm').fill('200');
    await page.waitForFunction(() => /allows PWM up to 180/.test(document.querySelector('#start-reason').textContent));
    assert.equal(await page.locator('#single-run').isDisabled(),true);
    assert.match(await page.locator('#pwm-warning').textContent(),/above 180/);
    await page.locator('#pwm').fill('127');
    await page.locator('#motor-ms').fill('1700');
    await page.locator('#single-run').click();
    await page.waitForFunction(() => /Run \d+ finished/.test(document.querySelector('#notice').textContent), null, {timeout:10000});
    assert.match(await page.locator('#motor-table').textContent(), /Finished/);
    await section('180 mm Test');
    assert.equal(await page.locator('#distance-run').isDisabled(),true);
    assert.match(await page.locator('#start-reason').textContent(),/distance routine/);
    await page.setViewportSize({width:390,height:844});
    await section('Encoder Signals');
    await page.getByRole('heading',{name:'Encoder Signals'}).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    if (process.env.WALLE_SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.WALLE_SCREENSHOT_DIR,'walle-mobile.png')});
    await page.evaluate(() => window.syntheticDisconnect());
    await page.waitForFunction(() => document.querySelector('#connection').textContent === 'Disconnected');
    await page.setViewportSize({width:1440,height:1020});
    // The built-in simulation completes one cell, and the practice pass does not fill the milestone.
    await section('180 mm Test');
    await page.locator('#simulate').click();
    await page.waitForFunction(() => !document.querySelector('#distance-run').disabled);
    await page.locator('#distance-run').click();
    await page.waitForFunction(() => !document.querySelector('#measure').hidden, null, {timeout:10000});
    await page.locator('#actual-mm').fill('180');
    await page.locator('#record-trial').click();
    assert.match(await page.locator('#distance-table').textContent(),/Practice, within 5 mm/);
    assert.equal(await page.locator('#pips .on').count(),0);
    assert.deepEqual(errors,[]);
    if (integrated) {
      await page.goto(base);
      await page.getByRole('link',{name:'Open WALL.E encoder lab'}).click();
      await page.waitForURL('**/walle-encoder-lab/');
    }
    console.log('Navigation, synthetic USB, signal CSV export and import, calibration, a motor run, the simulated cell, phone layout and disconnect passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
