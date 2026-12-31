const { _android: android } = require('playwright');
const { execSync } = require('child_process');
const out = '.test/out/';
const wait = ms => new Promise(r => setTimeout(r, ms));
const PKG = 'com.dobroe.htmlviewer';

(async () => {
  const [device] = await android.devices();
  await device.shell('input keyevent 224');
  await device.shell('wm dismiss-keyguard');
  await device.shell('settings put global hide_error_dialogs 1');
  await device.shell('settings put secure immersive_mode_confirmations confirmed');
  await wait(150000);   // службы Google перезапускаются после загрузки и закрывают приложения
  const shot = name => device.screenshot({ path: out + name + '.png' });
  const focus = async () => String(await device.shell('dumpsys window | grep mCurrentFocus')).trim();
  const files = async () => String(await device.shell('ls -l "/sdcard/Download/HTML Viewer" 2>&1')).trim();
  const launch = async () => {
    await device.shell(`am start -n ${PKG}/.MainActivity`);
    const page = await (await device.webView({ pkg: PKG }, { timeout: 90000 })).page();
    page.on('pageerror', e => console.log('pageerror', e.message));
    await page.waitForSelector('#list .item', { state: 'attached', timeout: 60000 });
    await wait(3000);
    return page;
  };
  const names = page => page.evaluate(() => [...document.querySelectorAll('.item b')].map(b => b.textContent));

  let page = await launch();
  console.log('fresh:', JSON.stringify(await names(page)), '| files:', await files());
  await page.click('#newDir'); await page.fill('#mInput', 'Моя папка'); await page.click('#mButtons >> text=Готово');
  await wait(5000);
  console.log('after folder:', await files());
  await page.click('#newFile'); await page.click('#mButtons >> text=Создать ссылку');
  await page.fill('#mLink', 'google.com'); await page.fill('#mInput', 'Гугл');
  await page.click('#mButtons >> text=Добавить');
  await page.waitForSelector('text=Ссылка добавлена');
  await page.click('#mButtons >> text=Позже');
  await wait(6000);
  console.log('after link (same file expected):', await files());
  console.log('before uninstall:', JSON.stringify(await names(page)));

  execSync(`adb uninstall ${PKG}`);
  await wait(4000);
  console.log('after uninstall:', await files());
  execSync('adb install android/out/HTMLViewer.apk');
  await wait(3000);
  page = await launch();
  console.log('reinstalled:', JSON.stringify(await names(page)), '| banner', await page.isVisible('.restore'));
  await shot('1-reinstalled');

  await page.click('.restore button', { noWaitAfter: true });
  await wait(8000);
  console.log('picker |', await focus());
  await shot('2-picker');
  const tapText = async re => {
    await device.shell('uiautomator dump /sdcard/ui.xml');
    const xml = String(await device.shell('cat /sdcard/ui.xml'));
    const node = (xml.match(/<node [^>]*>/g) || []).find(n => re.test((n.match(/ text="([^"]*)"/) || [])[1] || ''));
    if (!node) return false;
    const [, x1, y1, x2, y2] = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).map(Number);
    await device.shell(`input tap ${(x1 + x2) / 2 | 0} ${(y1 + y2) / 2 | 0}`);
    return true;
  };
  let tapped = await tapText(/^HTMLViewer.*\.zip$/);
  console.log('file visible in first view', tapped);
  await wait(10000);
  console.log('restored:', JSON.stringify(await names(page)), '|', await focus());
  await shot('3-restored');
  console.log('files at end:', await files());
  await device.close();
})().catch(e => { console.error(e); process.exit(1); });
