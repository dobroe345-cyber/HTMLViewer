const { _android: android } = require('playwright');
const out = '.test/out/';
const wait = ms => new Promise(r => setTimeout(r, ms));
const PKG = 'com.dobroe.htmlviewer';

(async () => {
  const [device] = await android.devices();
  await device.shell('input keyevent 224');
  await device.shell('wm dismiss-keyguard');
  await wait(20000);   // даём эмулятору догрузиться
  await device.shell('settings put secure immersive_mode_confirmations confirmed');   // системная подсказка съедает «Назад»
  const launch = async () => {
    await device.shell(`am start -n ${PKG}/.MainActivity`);
    const view = await device.webView({ pkg: PKG }, { timeout: 90000 });
    const page = await view.page();
    page.on('console', m => console.log('console', m.type(), m.text()));
    page.on('pageerror', e => console.log('pageerror', e.message));
    try {
      await page.waitForSelector('text=Демо игра.html', { timeout: 45000 });
    } catch (e) {
      console.log('DIAG', JSON.stringify(await page.evaluate(() => ({ w: innerWidth, h: innerHeight, vis: document.visibilityState,
        list: document.getElementById('list').getBoundingClientRect().toJSON(), game: !document.getElementById('game').hidden }))));
      console.log('DIAG', String(await device.shell('dumpsys window | grep -E "mCurrentFocus|mFocusedApp|mDreamingLockscreen"')));
      await shot('fail');
      throw e;
    }
    return page;
  };
  const shot = name => device.screenshot({ path: out + name + '.png' });
  const state = page => page.evaluate(() => ({
    url: location.href, sw: !!navigator.serviceWorker.controller, screen: [innerWidth, innerHeight],
    game: !document.getElementById('game').hidden,
    frame: (f => f && [Math.round(f.getBoundingClientRect().width), Math.round(f.getBoundingClientRect().height), f.src.split('/HTMLViewer/')[1]])(document.querySelector('#frameBox iframe'))
  }));
  const push = async (page, ms) => {
    const b = await page.locator('#stick').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2);
    await wait(ms);
    await page.mouse.up();
  };

  let page = await launch();
  await wait(3000);
  console.log('menu', JSON.stringify(await state(page)));
  await shot('1-menu');

  await page.click('text=Демо игра.html');
  await page.click('#play');
  await wait(5000);
  console.log('demo', JSON.stringify(await state(page)));
  await shot('2-demo');
  await device.shell('input keyevent 4');
  await wait(3000);
  console.log('after back', JSON.stringify(await state(page)));

  await page.click('#newFile');
  await page.click('#mButtons button:text-is("Python")');
  await page.fill('#mInput', 'Питон');
  await page.click('#mButtons >> text=Готово');
  await page.waitForSelector('#editor:not([hidden])');
  await shot('3-editor');
  await page.click('#edPlay');
  let py;
  for (let i = 0; i < 90; i++) {
    await wait(2000);
    py = page.frames().find(f => f.url().includes('py.html'));
    if (!py) continue;
    const s = await py.evaluate(() => ({ error: window.hvError || '', loading: document.getElementById('msg').style.display !== 'none' })).catch(() => null);
    if (s && (s.error || !s.loading)) { console.log('python', s.error ? 'ERROR ' + s.error : 'started', (i + 1) * 2 + 's'); break; }
  }
  await wait(5000);
  console.log('python', JSON.stringify(await state(page)));
  await shot('4-python');
  await push(page, 1500);
  await wait(1000);
  console.log('python error after input:', await py.evaluate(() => window.hvError || 'none'));
  await shot('5-python-moved');
  await device.shell('input keyevent 4');
  await wait(3000);

  // без интернета
  await device.shell('cmd connectivity airplane-mode enable');
  await device.shell(`am force-stop ${PKG}`);
  await wait(3000);
  page = await launch();
  await page.click('text=Демо игра.html');
  await page.click('#play');
  await wait(4000);
  console.log('offline demo', JSON.stringify(await state(page)));
  await shot('6-offline');
  await device.close();
})().catch(e => { console.error(e); process.exit(1); });
