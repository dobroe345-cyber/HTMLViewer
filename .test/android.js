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

  await page.click('#newFile'); await page.click('#mButtons >> text=Создать ссылку');
  await page.fill('#mLink', 'google.com'); await page.fill('#mInput', 'Гугл');
  await page.click('#mButtons >> text=Добавить');
  await page.waitForSelector('text=Ссылка добавлена');
  await shot('1-added');
  const state = () => page.evaluate(() => ({ visible: document.visibilityState, game: !document.getElementById('game').hidden }));
  await page.evaluate(() => document.querySelector('#mButtons .solid').click());   // ▶ Играть
  await wait(12000);
  console.log('site open', JSON.stringify(await state()), await focus());
  await shot('2-site');
  await device.shell('input keyevent 4'); await wait(3000);
  console.log('after back', JSON.stringify(await state()), await focus());
  await shot('3-back');
  await page.evaluate(() => document.getElementById('helpButton').click()); await wait(1000);
  await device.shell('input keyevent 4'); await wait(2000);
  console.log('help closed by back', await page.evaluate(() => document.getElementById('help').hidden), await focus());
  await device.close();
})().catch(e => { console.error(e); process.exit(1); });
