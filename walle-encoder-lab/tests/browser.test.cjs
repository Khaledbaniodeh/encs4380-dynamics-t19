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
    await page.getByRole('heading',{name:'WALL.E Motor & Encoder Lab.'}).waitFor();
    if (process.env.WALLE_SCREENSHOT_DIR) await page.screenshot({path: path.join(process.env.WALLE_SCREENSHOT_DIR,'walle-desktop.png')});
    await page.locator('#connect').click();
    await page.waitForFunction(() => document.querySelector('#connection-status').textContent.includes('SYNTHETIC FIXTURE'));
    assert.ok((await page.evaluate(() => window.syntheticCommands)).every(command => /^(HELLO|PING) /.test(command)));
    const section = name => page.locator('.walle-nav').getByRole('link',{name,exact:true}).click();
    await section('Logic analyzer');
    await page.locator('#capture').click();
    await page.waitForFunction(() => document.querySelector('#wave-status').textContent.includes('BUFFER OVERFLOW'));
    assert.match(await page.locator('#wave-status').textContent(), /SYNTHETIC/);
    await page.locator('#zoom-in').click();
    assert.equal(Number(await page.locator('#time-scale').inputValue()),100);
    const dlPromise = page.waitForEvent('download');
    await page.locator('#logic [data-export=wave]').click();
    const dl = await dlPromise;
    const csv = await fs.readFile(await dl.path(),'utf8');
    assert.match(csv,/end,200000,,,3,synthetic/);
    await page.locator('#wave-clear').click();
    await page.locator('#wave-import').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await page.waitForFunction(() => document.querySelector('#wave-status').textContent.includes('SYNTHETIC'));
    await section('Calibration');
    await page.locator('#cpr-start').click();
    await page.evaluate(() => window.syntheticRotate(600,0));
    await page.waitForTimeout(160);
    await page.locator('#cpr-finish').click();
    assert.match(await page.locator('#cal-table').textContent(),/120.00/);
    await page.locator('#profile-import').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"schema":1}')});
    await page.waitForFunction(() => document.querySelector('#cal-status').textContent.includes('incompatible'));
    await page.locator('#cpr-left').fill('600');
    await page.locator('#cpr-right').fill('600');
    await page.locator('#ticks-left').fill('5');
    await page.locator('#ticks-right').fill('5');
    await page.locator('#track').fill('90');
    await page.locator('#save-profile').click();
    await section('Motor tests');
    await page.locator('#motor-ms').fill('1700');
    await page.locator('#manual-run').click();
    await page.waitForFunction(() => document.querySelector('#motor-status').textContent.includes('finished'), null, {timeout:10000});
    assert.match(await page.locator('#motor-table').textContent(), /elapsed/);
    await section('Distance test');
    assert.equal(await page.locator('#distance-run').isDisabled(),true);
    assert.match(await page.locator('#target-ticks').textContent(),/900/);
    await page.setViewportSize({width:390,height:844});
    await section('Logic analyzer');
    await page.getByRole("heading",{name:"Digital Logic Analyzer"}).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    if (process.env.WALLE_SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.WALLE_SCREENSHOT_DIR,'walle-mobile.png')});
    await page.evaluate(() => window.syntheticDisconnect());
    await page.waitForFunction(() => document.querySelector('#connection-status').textContent === 'Disconnected');
    assert.deepEqual(errors,[]);
    if (integrated) {
      await page.goto(base);
      await page.getByRole('link',{name:'Open WALL.E encoder lab'}).click();
      await page.waitForURL('**/walle-encoder-lab/');
    }
    console.log('Browser navigation, synthetic USB, waveform CSV import/export, calibration, powered-command flow, layout and disconnect passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
