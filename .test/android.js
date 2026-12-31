const { _android: android } = require('playwright');
const out = '.test/out/';
const wait = ms => new Promise(r => setTimeout(r, ms));
const PKG = 'com.dobroe.htmlviewer';

(async () => {
  const [device] = await android.devices();
  await device.shell('input keyevent 224');
  await device.shell('wm dismiss-keyguard');
  await device.shell('settings put global hide_error_dialogs 1');   // зависания лаунчера эмулятора не должны загораживать экран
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
  // после перехода по ссылке Playwright «ждёт навигацию», поэтому дальше всё делаем через evaluate
  const helpState = () => page.evaluate(() => ({ open: !document.getElementById('help').hidden, scroll: document.getElementById('helpBody').scrollTop }));
  const start = async () => { await device.shell(`am start -n ${PKG}/.MainActivity`); await wait(5000); };
  const reconnect = async () => {
    page = await (await device.webView({ pkg: PKG }, { timeout: 60000 })).page();
    await page.waitForSelector('#list .item', { state: 'attached', timeout: 60000 });   // приложение полностью запустилось
    await wait(4000);
    console.log('reconnected', page.url());
  };
  for (const [i, text] of ['Открыть регистрацию', 'Сделать копию', 'Открыть создание ключа'].entries()) {
    await page.evaluate(t => {
      const a = [...document.querySelectorAll('#helpBody a')].find(x => x.textContent.includes(t));
      a.scrollIntoView({ block: 'center' });
      a.click();
    }, text);
    await wait(7000);
    console.log('link', text, '|', await focus(), '| app url', page.url());
    await shot('3-link' + i);
    await start();
    console.log('  back: pid', await pid(), JSON.stringify(await helpState()), '|', await focus());
  }

  await device.shell(`am force-stop ${PKG}`);          // как если бы телефон сам закрыл приложение
  await start(); await reconnect();
  console.log('after kill:', JSON.stringify(await helpState()));
  await shot('4-resumed');

  await page.evaluate(() => {
    const input = document.getElementById('keyInput');
    input.scrollIntoView({ block: 'center' });
    input.value = 'github_pat_nevernyj';
    document.getElementById('keySave').click();
  });
  await wait(8000);
  console.log('bad key:', await page.evaluate(() => document.getElementById('keyState').innerText));
  await shot('5-key');
  await device.shell('input keyevent 4'); await wait(2000);
  console.log('help closed by back', !(await helpState()).open, await focus());
  await device.shell(`am force-stop ${PKG}`);
  await start(); await reconnect();
  console.log('closed help stays closed', !(await helpState()).open);
  await device.close();
})().catch(e => { console.error(e); process.exit(1); });
