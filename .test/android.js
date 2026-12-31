const { _android: android } = require('playwright');
const out = '.test/out/';
const wait = ms => new Promise(r => setTimeout(r, ms));
const PKG = 'com.dobroe.htmlviewer';

(async () => {
  const [device] = await android.devices();
  await device.shell('input keyevent 224');
  await device.shell('wm dismiss-keyguard');
  await device.shell('settings put secure immersive_mode_confirmations confirmed');
  await wait(150000);   // службы Google перезапускаются после загрузки и закрывают приложения
  await device.shell(`am start -n ${PKG}/.MainActivity`);
  const view = await device.webView({ pkg: PKG }, { timeout: 90000 });
  let page = await view.page();
  page.on('pageerror', e => console.log('pageerror', e.message));
  await page.waitForSelector('text=Демо игра.html', { timeout: 60000 });
  const shot = name => device.screenshot({ path: out + name + '.png' });
  const focus = async () => String(await device.shell('dumpsys window | grep mCurrentFocus')).trim();
  const pid = async () => String(await device.shell(`pidof ${PKG}`)).trim();
  console.log('pid', await pid());
  const lit = () => page.evaluate(() => document.getElementById('play').classList.contains('ready'));

  const row = page.locator('.item', { hasText: 'Демо игра.html' }).locator('.open');
  await row.click(); await wait(500); console.log('selected', await lit());
  await row.click(); await wait(500); console.log('deselected', !(await lit()));

  await page.click('#newFile'); await wait(2000); await shot('1-newfile');
  await page.fill('#mInput', 'index.html');
  await page.click('#mButtons >> text=Добавить');
  await page.waitForSelector('#editor:not([hidden])');
  console.log('file', await page.innerText('#edName'));
  await page.click('#edClose');
  await wait(1000);

  await page.click('#helpButton'); await wait(1500); await shot('2-help');
  for (const [i, text] of ['Открыть регистрацию', 'Сделать копию', 'Открыть создание ключа'].entries()) {
    const link = page.locator('#helpBody a', { hasText: text });
    await link.scrollIntoViewIfNeeded();
    await link.click({ noWaitAfter: true, timeout: 15000 }).catch(e => console.log("click:", e.message.split("\n")[0]));
    await wait(6000);
    console.log('link', text, '|', await focus(), '| app url', page.url());
    await shot('3-link' + i);
    await device.shell(`am start -n ${PKG}/.MainActivity`);
    await wait(3000);
    let lost = false;
    try { await page.evaluate(() => 1); } catch (e) {
      lost = true;                       // система закрыла приложение — подключаемся заново
      page = await (await device.webView({ pkg: PKG }, { timeout: 60000 })).page();
      await page.waitForSelector('#helpBody', { state: 'attached' });
      await wait(3000);
    }
    console.log('back in app: restarted', lost, '| pid', await pid(), '| help open', await page.isVisible('#help'),
      '| scroll', await page.evaluate(() => document.getElementById('helpBody').scrollTop), '|', await focus());
  }
  await page.locator('#keyInput').scrollIntoViewIfNeeded();
  await page.fill('#keyInput', 'github_pat_nevernyj');
  await page.click('#keySave');
  await wait(6000);
  console.log('bad key:', await page.innerText('#keyState'));
  await shot('4-key');
  await device.shell('input keyevent 4'); await wait(1500);
  console.log('help closed by back', await page.isHidden('#help'), await focus());
  await device.close();
})().catch(e => { console.error(e); process.exit(1); });
