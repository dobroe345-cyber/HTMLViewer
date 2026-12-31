(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const enc = new TextEncoder(), dec = new TextDecoder();
  const TEXT = /\.(html?|m?js|cjs|ts|jsx|tsx|css|json|txt|md|xml|svg|csv|glsl|vert|frag|py|lua|c|cc|cpp|h|hpp|rs|toml|cs|java|url)$/i;
  const HTML = /\.html?$/i;
  const ORIENT = { auto: 'Авто', landscape: 'Горизонтально', portrait: 'Вертикально' };
  const ZIPRE = /\.zip$/i;
  const RUNNABLE = /\.(html?|py|cpp|cc|rs|url)$/i;
  const LINK = /\.url$/i;                        // файл-ссылка: внутри один адрес
  const NATIVE = window.HVNative;                 // есть только внутри APK
  const BUILDS_DIR = '.builds';                   // скрытая папка для собранных C++/Rust игр
  const LANG = name => HTML.test(name) ? 'html' : /\.py$/i.test(name) ? 'py'
    : /\.(cpp|cc)$/i.test(name) ? 'cpp' : /\.rs$/i.test(name) ? 'rs' : null;

  const TR = { а:'a',б:'b',в:'v',г:'g',ґ:'g',д:'d',е:'e',ё:'e',є:'ie',ж:'zh',з:'z',и:'i',і:'i',ї:'i',й:'y',к:'k',л:'l',м:'m',
    н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'ts',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya' };
  /* «Серёга» → serega */
  const slug = s => [...String(s).toLowerCase()].map(c => TR[c] ?? c).join('')
    .replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'game';

  /* Адрес из того, что вставили: «https://…», «google.com», ссылка на репозиторий GitHub */
  function linkOf(text) {
    let s = String(text).trim();
    s = s.match(/^URL=(.+)$/mi)?.[1].trim() || s;                    // ярлык из Windows
    s = s.match(/https?:\/\/[^\s<>"']+/i)?.[0]
      || (/^[\p{L}\d-]+(\.[\p{L}\d-]+)*\.\p{L}{2,}([\/?#]\S*)?$/u.test(s) ? 'https://' + s : '');
    try {
      const url = new URL(s);
      url.protocol = 'https:';
      return url.hostname.includes('.') ? url.href : null;
    } catch { return null; }
  }

  /* github.com/кто/что (или файл в нём) → адрес сайта этого репозитория, где игра запускается */
  function pagesOf(link) {
    const url = new URL(link);
    const parts = url.pathname.split('/').filter(Boolean);
    let user, repo, path;
    if (url.hostname === 'github.com') {
      const [u, r, kind, branch, ...rest] = parts;
      if (!r || (kind && !(branch && (kind === 'blob' || kind === 'tree')))) return null;
      [user, repo, path] = [u, r.replace(/\.git$/i, ''), rest];
    } else if (url.hostname === 'raw.githubusercontent.com' && /\.html?$/i.test(url.pathname)) {
      const [u, r, ...rest] = parts;
      [user, repo, path] = [u, r, rest.slice(rest[0] === 'refs' ? 3 : 1)];
    } else return null;
    const host = user.toLowerCase() + '.github.io';
    return `https://${host}/${repo.toLowerCase() === host ? '' : repo + '/'}${path.join('/')}`;
  }

  let cwd = 'root';
  let selected = null;           // id выбранной игры (файл .html или папка)

  /* ───────── окна ───────── */
  let modalResolve = null;
  function closeModal(value) {
    $('modal').hidden = true;
    const r = modalResolve; modalResolve = null;
    if (r) r(value);
  }
  function dialog({ title, html = '', input, buttons = [{ label: 'Понятно', value: null }] }) {
    closeModal(null);
    $('mTitle').textContent = title;
    $('mBody').innerHTML = html;
    const inp = $('mInput');
    inp.hidden = input === undefined;
    inp.value = input || '';
    inp.type = 'text';
    inp.placeholder = '';
    $('mMore').replaceChildren();
    $('mButtons').replaceChildren(...buttons.map(b => {
      const el = document.createElement('button');
      el.textContent = b.label;
      el.className = b.style || '';
      el.onclick = () => closeModal(input !== undefined && b.value === true ? inp.value.trim() : b.value);
      return el;
    }));
    $('modal').hidden = false;
    if (input !== undefined) {
      inp.focus();
      const dot = inp.value.lastIndexOf('.');
      inp.setSelectionRange(0, dot > 0 ? dot : inp.value.length);
    }
    return new Promise(res => { modalResolve = res; });
  }
  $('modal').addEventListener('click', e => { if (e.target === $('modal')) closeModal(null); });
  $('mInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') $('mButtons').querySelector('.solid')?.click();
  });
  const confirmBox = (title, html, yes = 'Да', no = 'Нет', style = 'solid') =>
    dialog({ title, html, buttons: [{ label: yes, value: true, style }, { label: no, value: false }] });
  const askName = (title, value) =>
    dialog({ title, input: value, buttons: [{ label: 'Готово', value: true, style: 'solid' }, { label: 'Отмена', value: null }] });

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  let toastTimer;
  function toast(text, ms = 2800) {
    const t = $('toast');
    t.textContent = text; t.hidden = false;
    clearTimeout(toastTimer);
    if (ms) toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }

  async function guard(fn) {
    try { await fn(); }
    catch (e) {
      console.error(e);
      $('toast').hidden = true;
      dialog({ title: 'Ошибка', html: `<p>${esc(e && e.message || e)}</p>` });
    }
  }

  /* ───────── список ───────── */
  const size = n => n < 1024 ? n + ' Б' : n < 1048576 ? Math.round(n / 1024) + ' КБ' : (n / 1048576).toFixed(1) + ' МБ';

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  let renderSeq = 0;
  async function render() {
    const seq = ++renderSeq;
    const [items, chain, sel] = await Promise.all([
      FS.children(cwd), FS.chain(cwd), selected ? FS.get(selected) : null
    ]);
    if (seq !== renderSeq) return;
    if (selected && !sel) selected = null;

    $('play').classList.toggle('ready', !!selected);
    $('play').setAttribute('aria-disabled', String(!selected));
    $('selName').textContent = selected ? 'выбрано: ' + sel.name + '  ✕' : 'игра не выбрана';
    $('back').disabled = cwd === 'root';

    const crumbs = [{ id: 'root', name: 'Мои игры' }, ...chain];
    $('crumbs').replaceChildren(...crumbs.flatMap((c, i) => {
      const s = el('span', '', c.name);
      s.onclick = () => go(c.id);
      return i ? [el('span', '', ' / '), s] : [s];
    }));

    const rows = items.filter(n => !n.hidden).map(node => {
      const row = el('div', 'item' + (node.id === selected ? ' selected' : ''));
      const open = el('button', 'open');
      const isDir = node.kind === 'dir';
      const kind = isDir ? 'folder' : RUNNABLE.test(node.name) ? 'html' : ZIPRE.test(node.name) ? 'zip' : 'file';
      const icon = el('span', 'icon' + (kind === 'html' ? ' html' : ''));
      icon.append(el('i', 'ic ic-' + kind));
      const info = el('span', 'info');
      info.append(el('b', '', node.name), el('small', '', node.id !== selected ? (isDir ? 'папка' : LINK.test(node.name) ? 'ссылка' : size(node.size))
        : isDir ? 'выбрано' : 'выбрано · нажмите ещё раз для отмены'));
      open.append(icon, info);
      open.onclick = () => guard(() => tap(node));
      row.append(open);
      if (isDir) {
        const start = el('button', 'start', node.id === selected ? '✕ Отмена' : 'Начать');
        start.onclick = () => guard(() => node.id === selected ? unselect() : select(node));
        row.append(start);
      }
      const more = el('button', 'more');
      more.append(el('i', 'ic ic-more'));
      more.setAttribute('aria-label', 'Настройки: ' + node.name);
      more.onclick = () => guard(() => settings(node));
      row.append(more);
      return row;
    });
    if (!rows.length) rows.push(el('div', 'empty', 'Здесь пусто. Нажмите «Файл», «Папка» или «Из файлов» сверху.'));
    if (cwd === 'root' && !ownFiles(items)) {          // свежая установка — предлагаем вернуть игры
      const box = el('div', 'restore');
      const button = el('button', '', 'Восстановить из копии');
      button.onclick = () => $('restorePicker').click();
      box.append(el('p', '', NATIVE ? 'Удаляли приложение? Копия лежит в «Загрузки» → «HTML Viewer».' : 'Есть сохранённая копия игр?'), button);
      rows.push(box);
    }
    $('list').replaceChildren(...rows);
  }

  function go(id) { cwd = id; $('list').scrollTop = 0; render(); }

  async function unselect() {
    selected = null;
    await render();
  }
  $('selName').onclick = () => guard(unselect);

  async function tap(node) {
    if (node.kind === 'dir') return go(node.id);
    if (RUNNABLE.test(node.name)) return node.id === selected ? unselect() : select(node);
    if (ZIPRE.test(node.name)) return handleZip(node);
    if (TEXT.test(node.name)) return openEditor(node);
    toast('Запускаются только HTML, Python, C++, Rust, ссылки и папки с игрой');
  }

  /* ───────── проверка на игру ───────── */
  function pickEntry(paths) {
    const htmls = paths.filter(p => HTML.test(p));
    const depth = p => p.split('/').length;
    htmls.sort((a, b) => depth(a) - depth(b) ||
      (/(^|\/)index\.html?$/i.test(b) - /(^|\/)index\.html?$/i.test(a)) || a.localeCompare(b));
    return htmls[0] || null;
  }

  /* Скрипты, которые подключает одиночный HTML-файл из соседних папок */
  async function linkedSources(node, text) {
    const sources = [{ path: node.name, text }];
    const base = (await FS.chain(node.parent)).map(n => n.name);
    const seen = new Set();
    const queue = [{ dir: base, text }];
    while (queue.length && seen.size < 60) {
      const { dir, text: code } = queue.shift();
      const re = /(?:<script[^>]*\ssrc\s*=\s*|\bfrom\s*|\bimport\s*\(?\s*|importScripts\s*\(\s*)["']([^"'\s]+\.(?:m?js|ts|jsx))(?:\?[^"']*)?["']/gi;
      for (const m of code.matchAll(re)) {
        if (/^(https?:)?\/\//i.test(m[1])) continue;
        const parts = m[1].startsWith('/') ? [...base] : [...dir];
        for (const p of m[1].split('/')) {
          if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p);
        }
        const key = parts.join('/');
        if (seen.has(key)) continue;
        seen.add(key);
        const file = await FS.resolve(parts);
        if (!file || file.kind !== 'file') continue;
        const src = dec.decode(await FS.read(file.id));
        sources.push({ path: key, text: src });
        queue.push({ dir: parts.slice(0, -1), text: src });
      }
    }
    return sources;
  }

  const readText = async node => dec.decode(await FS.read(node.id));

  /* Файлы, из которых состоит одиночный исходник на C++ / Rust / Python */
  async function nativeSources(node, lang) {
    const siblings = (await FS.children(node.parent)).filter(n => n.kind === 'file');
    const found = new Map([[node.id, { path: node.name, node }]]);
    const queue = [node];
    while (queue.length) {
      const text = await readText(queue.shift());
      const names = [];
      if (lang === 'cpp') for (const m of text.matchAll(/#include\s+"([^"\/]+)"/g)) names.push(m[1], m[1].replace(/\.\w+$/, '.cpp'));
      if (lang === 'rs') for (const m of text.matchAll(/^\s*(?:pub\s+)?mod\s+(\w+)\s*;/gm)) names.push(m[1] + '.rs');
      if (lang === 'py') for (const m of text.matchAll(/^\s*(?:from|import)\s+(\w+)/gm)) names.push(m[1] + '.py');
      for (const name of names) {
        const file = siblings.find(n => n.name === name);
        if (file && !found.has(file.id)) { found.set(file.id, { path: name, node: file }); queue.push(file); }
      }
    }
    return [...found.values()];
  }

  /* → { result, entry, lang, files } — entry это файл, который будет запущен */
  async function inspect(node) {
    if (node.kind === 'file' && LINK.test(node.name)) {   // чужой сайт проверить нельзя — открываем как есть
      const url = linkOf(await readText(node));
      return { entry: node, lang: 'url', url, files: [], result: { isGame: !!url, orient: 'any', keys: false, touch: true } };
    }
    if (node.kind === 'file') {
      const lang = LANG(node.name) || 'html';
      if (lang === 'html') {
        const sources = await linkedSources(node, await readText(node));
        const siblings = (await FS.children(node.parent)).filter(n => n.kind === 'file').map(n => n.name);
        return { entry: node, lang, files: [], result: Detect.analyze(sources, [...sources.map(s => s.path), ...siblings]) };
      }
      const files = await nativeSources(node, lang);
      const sources = [];
      for (const f of files) sources.push({ path: f.path, text: await readText(f.node) });
      return { entry: node, lang, files, result: Detect.analyze(sources, files.map(f => f.path)) };
    }
    const files = (await FS.walk(node.id)).filter(f => f.node.kind === 'file' && !/(^|\/)target\//.test(f.path));
    const paths = files.map(f => f.path);
    const has = re => paths.some(p => re.test(p));
    const compiled = has(/\.(wasm|pck)$/i);
    const html = pickEntry(paths);
    const lang = !compiled && has(/^Cargo\.toml$/) ? 'rs' : !compiled && has(/\.(cpp|cc)$/i) ? 'cpp'
      : html ? 'html' : has(/\.py$/i) ? 'py' : !compiled && has(/\.rs$/i) ? 'rs' : 'html';
    const depth = p => p.split('/').length;
    const first = (re, main) => paths.filter(p => re.test(p))
      .sort((a, b) => main.test(b) - main.test(a) || depth(a) - depth(b) || a.localeCompare(b))[0];
    const entryPath = lang === 'html' ? html
      : lang === 'py' ? first(/\.py$/i, /(^|\/)main\.py$/i)
      : lang === 'cpp' ? first(/\.(cpp|cc)$/i, /(^|\/)main\.(cpp|cc)$/i)
      : first(/\.rs$/i, /(^|\/)main\.rs$/i);
    const sources = [];
    let budget = 8 * 1048576;
    for (const f of files) {
      if (!Detect.CODE.test(f.path) || Detect.LIBRARY.test(f.path) || f.node.size > budget) continue;
      budget -= f.node.size;
      sources.push({ path: f.path, text: await readText(f.node) });
    }
    const entry = entryPath ? files.find(f => f.path === entryPath).node : null;
    return { entry, lang, files, result: Detect.analyze(sources, paths) };
  }

  function report(result, entry) {
    const line = (ok, label, found) =>
      `<li class="${ok ? '' : 'no'}">${ok ? '✓' : '✕'} ${label}${found && found.length ? ': ' + esc(found.join(', ')) : ''}</li>`;
    let html = '';
    if (!entry) html += '<p>В папке нет файла для запуска (index.html, main.py, main.cpp или main.rs).</p>';
    if (result.build) html += `<p>Готовая сборка ${result.build}.</p>`;
    html += '<ul>' +
      line(result.engine.length, 'Движок или игровой цикл', result.engine) +
      line(result.movement.length, 'Ходьба / бег', result.movement) +
      line(result.controls.length, 'Управление', result.controls) + '</ul>';
    return html;
  }

  async function select(node) {
    const { entry, result, lang } = await inspect(node);
    if (entry && result.isGame) {
      selected = node.id;
      await render();
      return true;
    }
    selected = null;
    await render();
    await dialog(lang === 'url'
      ? { title: 'Нет ссылки', html: '<p>В файле должен быть адрес сайта, например https://google.com</p>' }
      : { title: 'Это не игра — не запустится', html: report(result, entry) });
    return false;
  }

  /* ───────── ZIP ───────── */
  async function unzipInto(folderId, entries, paths) {
    const dirs = new Map([['', folderId]]);
    for (let i = 0; i < entries.length; i++) {
      toast(`Распаковка ${i + 1} из ${entries.length}…`, 0);
      const parts = paths[i].split('/');
      const name = parts.pop();
      let parent = folderId, key = '';
      for (const part of parts) {
        key += part + '/';
        if (!dirs.has(key)) dirs.set(key, (await FS.add({ parent, name: part, kind: 'dir' })).id);
        parent = dirs.get(key);
      }
      await FS.add({ parent, name, kind: 'file', data: await entries[i].extract() });
    }
    $('toast').hidden = true;
  }

  async function handleZip(node) {
    toast('Проверяю архив…', 0);
    const entries = ZIP.read(await FS.read(node.id));
    if (!entries.length) { toast('Архив пустой'); return; }
    if (entries.some(e => e.path === Backup.META)) {
      $('toast').hidden = true;
      if (!await confirmBox('Это копия игр', '<p>Вернуть всё из неё?</p>', 'Восстановить', 'Отмена')) return;
      const buf = await FS.read(node.id);
      await FS.remove(node.id);
      return restore(buf);
    }

    // общая верхняя папка внутри архива не нужна
    const first = entries[0].path.split('/')[0] + '/';
    const cut = entries.every(e => e.path.startsWith(first)) ? first.length : 0;
    const paths = entries.map(e => e.path.slice(cut));

    const sources = [];
    let budget = 8 * 1048576;
    for (let i = 0; i < entries.length; i++) {
      const p = paths[i];
      if (!Detect.CODE.test(p) || Detect.LIBRARY.test(p) || entries[i].size > budget) continue;
      budget -= entries[i].size;
      sources.push({ path: p, text: dec.decode(await entries[i].extract()) });
    }
    const result = Detect.analyze(sources, paths);
    const hasHtml = !!pickEntry(paths);
    $('toast').hidden = true;

    const total = entries.reduce((s, e) => s + e.size, 0);
    const verdict = hasHtml && result.isGame ? '<p><b>Внутри игра ✓</b></p>' : '<p>Игровой код не найден:</p>' + report(result, hasHtml);
    const yes = await confirmBox('Распаковать архив?',
      `<p>${esc(node.name)} — файлов: ${entries.length}, ${size(total)}</p>${verdict}`, 'Распаковать', 'Не сейчас');
    if (!yes) return;

    const folder = await FS.add({ parent: node.parent, name: node.name.replace(ZIPRE, ''), kind: 'dir' });
    try {
      await unzipInto(folder.id, entries, paths);
    } catch (e) {
      await FS.remove(folder.id);
      await render();
      throw e;
    }
    $('toast').hidden = true;
    await render();

    if (await confirmBox('Распаковано ✓', `<p>Открыть папку «${esc(folder.name)}»?</p>`, 'Открыть', 'Позже')) {
      cwd = folder.parent;
      const ok = await select(folder);
      if (ok) toast('Игра выбрана — нажмите «Играть»');
      go(folder.id);
    }
  }

  /* ───────── настройки файла / папки ───────── */
  async function settings(node) {
    const isDir = node.kind === 'dir';
    const btn = (label, value, style) => ({ label, value, style });
    const action = await dialog({
      title: node.name,
      buttons: [
        btn('Переименовать', 'rename'),
        !isDir && (TEXT.test(node.name) || node.size === 0) && btn(LINK.test(node.name) ? 'Изменить ссылку' : 'Изменить код', 'edit'),
        !isDir && ZIPRE.test(node.name) && btn('Распаковать', 'unzip'),
        (isDir || (RUNNABLE.test(node.name) && !LINK.test(node.name))) && btn('Проверить: игра ли это', 'check'),
        (isDir || RUNNABLE.test(node.name)) && btn('Экран игры: ' + ORIENT[node.orient || 'auto'], 'orient'),
        btn('Переместить', 'move'),
        !isDir && btn('Сделать копию', 'copy'),
        btn(isDir ? 'Сохранить как ZIP' : 'Сохранить в «Файлы»', 'save'),
        btn('Удалить', 'delete', 'danger'),
        btn('Отмена', null)
      ].filter(Boolean)
    });

    if (action === 'rename') {
      const name = await askName('Новое имя', node.name);
      if (!name || name === node.name) return;
      node.name = await FS.uniqueName(node.parent, FS.cleanName(name), node.id);
      await FS.update(node);
      if (selected === node.id && !isDir && !RUNNABLE.test(node.name)) selected = null;
    } else if (action === 'edit') {
      return openEditor(node);
    } else if (action === 'unzip') {
      return handleZip(node);
    } else if (action === 'check') {
      const { entry, result } = await inspect(node);
      return dialog({ title: entry && result.isGame ? 'Это игра ✓' : 'Это не игра', html: report(result, entry) });
    } else if (action === 'orient') {
      const to = await dialog({ title: 'Экран игры', buttons: Object.entries(ORIENT)
        .map(([value, label]) => ({ label, value, style: value === (node.orient || 'auto') ? 'solid' : '' })) });
      if (!to) return;
      node.orient = to;
      await FS.update(node);
    } else if (action === 'move') {
      return moveNode(node);
    } else if (action === 'copy') {
      await FS.add({ parent: node.parent, name: node.name, kind: 'file', data: await FS.read(node.id) });
    } else if (action === 'save') {
      return exportNode(node);
    } else if (action === 'delete') {
      const yes = await confirmBox('Удалить?', `<p>«${esc(node.name)}»${isDir ? ' со всем содержимым' : ''}. Вернуть будет нельзя.</p>`,
        'Удалить', 'Отмена', 'danger');
      if (!yes) return;
      if (node.build) await FS.remove(node.build.dir);
      await FS.remove(node.id);
    } else return;
    await render();
  }

  async function moveNode(node) {
    const all = await FS.walk('root');
    const own = all.find(e => e.node.id === node.id).path + '/';
    const targets = [{ label: 'Мои игры (корень)', value: 'root' },
      ...all.filter(e => e.node.kind === 'dir' && !(e.path + '/').startsWith(own) && !e.path.startsWith(BUILDS_DIR))
            .map(e => ({ label: e.path, value: e.node.id }))]
      .filter(t => t.value !== node.parent);
    if (!targets.length) return toast('Некуда переместить — сначала создайте папку');
    const to = await dialog({ title: 'Куда переместить?', buttons: [...targets, { label: 'Отмена', value: null }] });
    if (!to) return;
    node.name = await FS.uniqueName(to, node.name, node.id);
    node.parent = to;
    await FS.update(node);
    await render();
  }

  async function exportNode(node) {
    let blob, name = node.name;
    if (node.kind === 'dir') {
      toast('Упаковываю…', 0);
      const files = [];
      for (const f of await FS.walk(node.id)) {
        if (f.node.kind === 'file') files.push({ path: f.path, data: await FS.read(f.node.id) });
      }
      blob = ZIP.make(files);
      name += '.zip';
      $('toast').hidden = true;
    } else {
      blob = new Blob([await FS.read(node.id)], { type: 'application/octet-stream' });
    }
    await saveBlob(blob, name);
  }

  const dataUrl = blob => new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });

  async function saveBlob(blob, name) {
    if (NATIVE) {
      const url = await dataUrl(blob);
      return NATIVE.save(name, url.slice(url.indexOf(',') + 1));
    }
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  /* ───────── копия всех игр: переживает удаление приложения ───────── */
  const DEMO_NAME = 'Демо игра.html';
  const untouchedDemo = n => n.kind === 'file' && n.name === DEMO_NAME && n.size === enc.encode(DEMO_GAME).byteLength;
  const ownFiles = list => list.some(n => !n.hidden && !untouchedDemo(n));

  let backupTimer = 0, backupQueue = Promise.resolve(), restoring = false;

  /* В APK копия сама пишется в «Загрузки». Возвращает, где она лежит. */
  function writeBackup() {
    const run = backupQueue.then(async () => {
      if (!NATIVE?.backupEnd || restoring || !ownFiles(await FS.children('root'))) return '';
      const blob = await Backup.pack();
      if (!NATIVE.backupStart()) return '';
      for (let at = 0; at < blob.size; at += 786432) {          // частями, чтобы хватило памяти
        const url = await dataUrl(blob.slice(at, at + 786432));
        NATIVE.backupChunk(url.slice(url.indexOf(',') + 1));
      }
      const where = NATIVE.backupEnd();
      if (where) try { localStorage.setItem('hv_backup', where); } catch {}
      return where;
    });
    backupQueue = run.catch(e => console.warn(e));
    return run;
  }
  function planBackup(ms = 2000) {
    if (!NATIVE?.backupEnd) return;
    clearTimeout(backupTimer);
    backupTimer = setTimeout(() => { backupTimer = 0; writeBackup().catch(console.warn); }, ms);
  }
  FS.onChange = () => planBackup();
  window.hvBackup = () => planBackup(0);
  document.addEventListener('visibilitychange', () => { if (document.hidden && backupTimer) planBackup(0); });

  async function restore(buf) {
    restoring = true;
    try {
      const before = await FS.children('root');
      const paths = await Backup.unpack(buf, (i, n) => toast(`Восстанавливаю ${i} из ${n}…`, 0));
      // на свежей установке лежит только демо; если в копии его нет, значит его удаляли
      const demo = before.find(untouchedDemo);
      if (demo && !ownFiles(before) && !paths.includes(DEMO_NAME)) await FS.remove(demo.id);
    } finally {
      restoring = false;
      $('toast').hidden = true;
      selected = null;
      cwd = 'root';
      await render();
    }
    planBackup();
    toast('Всё восстановлено ✓');
  }

  $('restorePicker').onchange = () => guard(async () => {
    const file = $('restorePicker').files[0];
    $('restorePicker').value = '';
    if (!file) return;
    $('help').hidden = true;
    await restore(await file.arrayBuffer());
  });
  $('restore').onclick = () => $('restorePicker').click();
  $('backupNow').onclick = () => guard(async () => {
    if (!ownFiles(await FS.children('root'))) return toast('Пока нечего сохранять: добавьте свою игру');
    toast('Делаю копию…', 0);
    if (NATIVE) {
      const where = await writeBackup();
      $('toast').hidden = true;
      return dialog({ title: where ? 'Копия сохранена ✓' : 'Не получилось', html: where
        ? `<p>${esc(where)}</p>`
        : '<p>Разрешите приложению доступ к файлам, если телефон спросит, и проверьте, что есть свободное место.</p>' });
    }
    const blob = await Backup.pack();
    $('toast').hidden = true;
    await saveBlob(blob, `HTMLViewer копия ${new Date().toLocaleDateString('ru')}.zip`);
  });

  /* ───────── редактор ───────── */
  let editing = null, original = '';
  async function openEditor(node) {
    if (node.size > 2 * 1048576) return toast('Файл слишком большой для редактора (больше 2 МБ)');
    editing = node;
    $('edText').value = dec.decode(await FS.read(node.id));
    original = $('edText').value;
    $('edName').textContent = node.name;
    clearLabel();
    $('editor').hidden = false;
    $('edText').scrollTop = 0;
  }
  async function saveEditor() {
    await FS.write(editing.id, enc.encode($('edText').value).buffer);
    original = $('edText').value;
  }
  $('edSave').onclick = () => guard(async () => {
    await saveEditor();
    // выбранная игра могла измениться — проверяем заново
    if (selected) {
      const node = await FS.get(selected);
      const { entry, result } = await inspect(node);
      if (!entry || !result.isGame) selected = null;
    }
    await render();
    toast('Сохранено', 1500);
  });
  $('edClose').onclick = () => guard(async () => {
    if ($('edText').value !== original) {
      const save = await dialog({ title: 'Сохранить изменения?', buttons: [
        { label: 'Сохранить', value: true, style: 'solid' },
        { label: 'Не сохранять', value: false },
        { label: 'Отмена', value: null }] });
      if (save === null) return;
      if (save) await saveEditor();
    }
    $('editor').hidden = true;
    editing = null;
    if (selected) {
      const { entry, result } = await inspect(await FS.get(selected));
      if (!entry || !result.isGame) selected = null;
    }
    await render();
  });

  const template = () => {
    const ext = (editing?.name.split('.').pop() || '').toLowerCase();
    return DEMOS[{ html: 'html', htm: 'html', cpp: 'cpp', cc: 'cpp', rs: 'rs', py: 'py' }[ext]];
  };
  function clearLabel() {
    const empty = !$('edText').value;
    $('edClear').textContent = empty ? 'Пример' : 'Очистить';
    $('edClear').style.visibility = empty && !template() ? 'hidden' : '';
  }
  $('edText').addEventListener('input', clearLabel);
  $('edClear').onclick = () => guard(async () => {
    if (!$('edText').value) $('edText').value = template() || '';
    else if (await confirmBox('Очистить код?', '<p>Потом долгое нажатие → «Вставить».</p>', 'Очистить', 'Отмена')) $('edText').value = '';
    clearLabel();
  });
  $('edPlay').onclick = () => guard(async () => {
    const node = editing;
    await saveEditor();
    $('editor').hidden = true;
    editing = null;
    if (!RUNNABLE.test(node.name)) { await render(); return toast('Этот файл не запускается сам по себе'); }
    if (await select(node)) await play();
  });

  /* ───────── кнопки сверху ───────── */
  $('back').onclick = () => guard(async () => {
    const n = await FS.get(cwd);
    go(n ? n.parent : 'root');
  });

  $('newDir').onclick = () => guard(async () => {
    const name = await askName('Новая папка', 'Моя игра');
    if (!name) return;
    await FS.add({ parent: cwd, name, kind: 'dir' });
    await render();
  });

  const FILE_TYPES = [
    ['index.html', 'игра или страница'], ['main.py', 'игра на Python'], ['main.cpp', 'игра на C++'],
    ['main.rs', 'игра на Rust'], ['game.js', 'код JavaScript'], ['style.css', 'оформление'],
    ['player.h', 'заголовок C++'], ['data.json', 'данные'], ['notes.txt', 'заметки']
  ];

  $('newFile').onclick = () => guard(async () => {
    const answer = dialog({ title: 'Новый файл', input: '', buttons: [
      { label: 'Добавить', value: true, style: 'solid' }, { label: 'Создать ссылку', value: 'link' }] });
    const input = $('mInput');
    input.placeholder = 'index.html';

    const close = el('button', 'x', '✕');
    close.setAttribute('aria-label', 'Закрыть');
    close.onclick = () => closeModal(null);
    const more = el('button', 'moreInfo', 'Больше инфы ▾');
    const list = el('div', 'types');
    list.hidden = true;
    list.append(el('p', '', 'Напишите имя сами или выберите из списка:'));
    for (const [name, about] of FILE_TYPES) {
      const row = el('button');
      row.append(el('b', '', name), el('small', '', about));
      row.onclick = () => { input.value = name; };
      list.append(row);
    }
    more.onclick = () => {
      list.hidden = !list.hidden;
      more.textContent = list.hidden ? 'Больше инфы ▾' : 'Скрыть ▴';
    };
    $('mMore').append(close, more, list);

    let name = await answer;
    if (name === 'link') return newLink(input.value.trim());
    if (!name) return;
    if (!/\.[a-z0-9]{1,8}$/i.test(name)) name += '.html';
    const node = await FS.add({ parent: cwd, name, kind: 'file', data: new ArrayBuffer(0) });
    await render();
    await openEditor(node);
  });

  async function newLink(name) {
    let link = '';
    for (;;) {
      const answer = dialog({ title: 'Ссылка на игру',
        html: '<p>Вставьте адрес игры или любого сайта</p><input id="mLink" type="url" inputmode="url" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="https://…"><p>Название</p>',
        input: name, buttons: [{ label: 'Добавить', value: true, style: 'solid' }, { label: 'Отмена', value: null }] });
      const field = $('mLink');
      field.value = link;
      field.onkeydown = e => { if (e.key === 'Enter') $('mButtons').querySelector('.solid').click(); };
      $('mInput').placeholder = 'Моя игра';
      field.focus();
      name = await answer;
      if (name === null) return;
      link = field.value.trim();
      if (linkOf(link)) break;
      await dialog({ title: 'Это не адрес', html: '<p>Скопируйте ссылку целиком, например https://google.com</p>' });
    }

    let url = linkOf(link), warning = '';
    const pages = pagesOf(url);
    if (pages) {
      toast('Проверяю ссылку…', 0);
      let missing = false;
      try { missing = (await fetch(pages, { method: 'HEAD', signal: AbortSignal.timeout(6000) })).status === 404; } catch {}
      $('toast').hidden = true;
      if (missing) warning = '<p>У этого репозитория не нашлось сайта с игрой, поэтому откроется страница GitHub. Чтобы игра запускалась, в репозитории включите Settings → Pages.</p>';
      else url = pages;
    }

    const parsed = new URL(url);
    const auto = (parsed.hostname.endsWith('.github.io') && parsed.pathname.split('/').filter(Boolean)[0])
      || parsed.hostname.replace(/^www\./, '').split('.')[0];
    const file = (FS.cleanName(name || auto).replace(LINK, '') || 'ссылка') + '.url';
    const node = await FS.add({ parent: cwd, name: file, kind: 'file', data: enc.encode(url).buffer });
    await select(node);
    const start = await dialog({ title: 'Ссылка добавлена ✓', html: `<p>${esc(url)}</p>${warning}`, buttons: [
      { label: '▶ Играть', value: true, style: 'solid' }, { label: 'Позже', value: null }] });
    if (start) await play();
  }

  $('import').onclick = () => $('picker').click();
  $('picker').onchange = () => guard(async () => {
    const files = [...$('picker').files];
    $('picker').value = '';
    const added = [];
    for (let i = 0; i < files.length; i++) {
      toast(`Загружаю ${i + 1} из ${files.length}…`, 0);
      added.push(await FS.add({ parent: cwd, name: files[i].name, kind: 'file', data: await files[i].arrayBuffer() }));
    }
    $('toast').hidden = true;
    await render();
    for (const node of added) {
      if (ZIPRE.test(node.name)) await handleZip(node);
    }
    if (added.length === 1 && RUNNABLE.test(added[0].name)) await select(added[0]);
  });

  /* ───────── C++ / Rust: компиляция на GitHub ───────── */
  function openHelp(toKey) {
    $('keyState').textContent = GH.token() ? '✓ Ключ сохранён. Код отправляется в ' + GH.repo() : '';
    $('keyDelete').hidden = !GH.token();
    let where = '';
    try { where = localStorage.getItem('hv_backup') || ''; } catch {}
    $('backupInfo').textContent = NATIVE
      ? 'Копия всех игр делается сама после каждого изменения и остаётся в телефоне, даже если удалить приложение. '
        + 'Поставили заново — нажмите «Восстановить из копии» и выберите файл. ' + (where ? 'Сейчас она тут: ' + where : '')
      : 'В браузере копия сама не делается. Нажмите «Сохранить копию» и оставьте файл в телефоне, а вернуть всё можно кнопкой «Восстановить из копии».';
    $('help').hidden = false;
    $('helpBody').scrollTop = 0;
    if (toKey) $('keySteps').scrollIntoView();
  }
  $('helpButton').onclick = () => openHelp(false);
  $('helpClose').onclick = () => {
    $('help').hidden = true;
    $('keyInput').value = '';
    try { localStorage.removeItem('hv_help'); } catch {}
  };

  // пока человек ходит в браузер за ключом, телефон может закрыть приложение — потом вернём на то же место
  $('helpBody').addEventListener('click', e => {
    if (!e.target.closest('a')) return;
    try { localStorage.setItem('hv_help', JSON.stringify({ time: Date.now(), y: $('helpBody').scrollTop })); } catch {}
  });
  function resumeHelp() {
    let saved;
    try { saved = JSON.parse(localStorage.getItem('hv_help')); } catch {}
    if (!saved || Date.now() - saved.time > 30 * 60000) return;
    openHelp(false);
    $('helpBody').scrollTop = saved.y;
  }

  $('keySave').onclick = () => guard(async () => {
    const value = $('keyInput').value.trim();
    if (!value) { $('keyState').textContent = 'Сначала вставьте ключ в поле выше.'; return; }
    $('keyState').textContent = 'Проверяю…';
    $('keySave').disabled = true;
    try {
      const res = await GH.check(value);
      $('keyState').textContent = res.text;
      if (res.ok) { $('keyInput').value = ''; $('keyDelete').hidden = false; }
    } catch (e) {
      $('keyState').textContent = e.message;
    } finally {
      $('keySave').disabled = false;
    }
  });
  $('keyDelete').onclick = () => {
    GH.setToken('');
    $('keyDelete').hidden = true;
    $('keyState').textContent = 'Ключ удалён с телефона.';
  };

  /* Что отправить в games/<имя>/ */
  async function buildFiles(node, info) {
    const out = [];
    for (const f of info.files) out.push({ path: f.path, data: await FS.read(f.node.id), id: f.node.id });
    if (info.lang === 'rs') {
      if (node.kind === 'file') for (const f of out) f.path = f.id === node.id ? 'src/main.rs' : 'src/' + f.path;
      else if (!out.some(f => f.path === 'src/main.rs')) for (const f of out) if (f.id === info.entry.id) f.path = 'src/main.rs';
      if (!out.some(f => f.path === 'Cargo.toml')) out.push({ path: 'Cargo.toml', data: enc.encode(
        '[package]\nname = "game"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\nmacroquad = "0.4"\n\n[workspace]\n').buffer });
    }
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }

  async function fingerprint(files) {
    const parts = [];
    for (const f of files) parts.push(f.path, '\0', f.data.byteLength, '\0', f.data);
    const hash = await crypto.subtle.digest('SHA-256', await new Blob(parts.map(p => typeof p === 'number' ? String(p) : p)).arrayBuffer());
    return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /* Собранная папка игры или null */
  async function readyBuild(node, info) {
    const hash = await fingerprint(await buildFiles(node, info));
    return node.build && node.build.hash === hash && await FS.get(node.build.dir) ? node.build.dir : null;
  }

  /* Лог длинный — сначала показываем сами ошибки */
  function buildLog(log) {
    const errors = log.split('\n');
    const found = [];
    for (let i = 0; i < errors.length && found.length < 30; i++) {
      if (/(^|[\s:])error(\[E\d+\])?:/i.test(errors[i])) found.push(...errors.slice(i, i + 6).map(l => l.replace(/^.*\/games\/[^/]+\//, '')));
    }
    const full = `<pre>${esc(log.slice(-6000))}</pre>`;
    return found.length ? `<pre>${esc(found.join('\n').slice(0, 4000))}</pre>` : full;
  }

  async function compile(node, info, force = false) {
    if (!GH.token()) {
      openHelp(true);      // пошаговая инструкция
      return false;
    }
    const files = await buildFiles(node, info);
    const name = slug(node.kind === 'file' ? node.name.replace(/\.[^.]+$/, '') : node.name);
    if (await GH.taken(name) && !await confirmBox('Заменить папку?',
      `<p>В репозитории уже есть games/${esc(name)}. Заменить её этим кодом?</p>`, 'Заменить', 'Отмена')) return false;

    let cancelled = false, open = true;
    dialog({ title: 'Компиляция: ' + node.name, html: '<p>Начинаю…</p>', buttons: [{ label: 'Отмена', value: 'cancel' }] })
      .then(v => { if (open) cancelled = v === 'cancel' || v === null; });
    const status = text => { if (!cancelled) $('mBody').innerHTML = `<p>${esc(text)}</p>`; };
    let res;
    try {
      res = await GH.build(name, files, { status, cancelled: () => cancelled, force, interval: window.HV_POLL || 8000 });
    } finally {
      open = false;
      if (!cancelled) closeModal(null);
    }
    if (!res) return false;
    if (!res.ok) {
      const again = await dialog({ title: 'Ошибка в коде или сборке', html: buildLog(res.log),
        buttons: [{ label: 'Изменить код', value: 'edit', style: 'solid' }, { label: 'Собрать заново', value: 'again' }, { label: 'Закрыть', value: null }] });
      if (again === 'again') return compile(node, info, true);
      if (again === 'edit') await openEditor(node.kind === 'file' ? node : info.entry);
      return false;
    }
    let root = (await FS.children('root')).find(n => n.hidden && n.name === BUILDS_DIR);
    if (!root) {
      root = await FS.add({ parent: 'root', name: BUILDS_DIR, kind: 'dir' });
      root.hidden = true;
      await FS.update(root);
    }
    const dir = await FS.add({ parent: root.id, name, kind: 'dir' });
    const entries = ZIP.read(res.zip);
    await unzipInto(dir.id, entries, entries.map(e => e.path));
    if (node.build) await FS.remove(node.build.dir);
    node.build = { hash: await fingerprint(files), dir: dir.id };
    await FS.update(node);
    return true;
  }

  $('ghBuilds').onclick = () => guard(async () => {
    toast('Смотрю сборки на GitHub…', 0);
    let list = [], offline = false;
    try { list = await GH.builds(); } catch { offline = true; }
    $('toast').hidden = true;
    const pick = await dialog({
      title: 'Готовые игры с GitHub',
      html: offline ? '<p>Нет связи с GitHub.</p>' : list.length ? '' : '<p>Сборок пока нет.</p>',
      buttons: [...list.map(g => ({ label: (g.ok ? '⬇ ' : '✕ ошибка: ') + g.name, value: g })), { label: 'Закрыть', value: null }]
    });
    if (!pick) return;
    $('help').hidden = true;
    const data = await GH.artifact(pick.file);
    if (!pick.ok) return dialog({ title: 'Ошибка сборки: ' + pick.name, html: buildLog(new TextDecoder().decode(data)) });
    const node = await FS.add({ parent: cwd, name: pick.file, kind: 'file', data });
    await render();
    await handleZip(node);
  });

  /* ───────── запуск игры ───────── */
  let gameUrl = '', blobUrl = '';

  async function controller() {
    if (!('serviceWorker' in navigator)) return null;
    if (navigator.serviceWorker.controller) return navigator.serviceWorker.controller;
    await Promise.race([
      new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })),
      new Promise(r => setTimeout(r, 2500))
    ]);
    return navigator.serviceWorker.controller;
  }

  let gameNode = null, gameOrient = 'any', turned = false, hudTimer, hintTimer;

  /* Поворачиваем саму игру: iPhone не даёт сайтам крутить экран */
  function layout() {
    if ($('game').hidden) return;
    const w = $('game').clientWidth, h = $('game').clientHeight;
    // в APK экран поворачивает сам телефон
    const turn = !NATIVE && ((gameOrient === 'landscape' && h > w) || (gameOrient === 'portrait' && w > h));
    if (turn !== turned) stopPad();
    turned = turn;
    const st = $('stage');
    st.classList.toggle('turned', turn);
    // без поворота размер берётся из CSS (100%), чтобы не остаться со старым после смены экрана
    st.style.width = turn ? h + 'px' : '';
    st.style.height = turn ? w + 'px' : '';
    st.style.transform = turn ? `translateX(${w}px) rotate(90deg)` : 'none';
  }
  addEventListener('resize', layout);
  new ResizeObserver(layout).observe($('game'));
  for (const type of ['fullscreenchange', 'orientationchange'])
    addEventListener(type, () => setTimeout(layout, 400));

  function hud(open) {
    clearTimeout(hudTimer);
    $('hud').classList.toggle('open', open);
    if (open) {
      $('hint').classList.remove('show');
      hudTimer = setTimeout(() => hud(false), 4000);
    }
  }

  /* свайп сверху вниз внутри игры (координаты игры уже с учётом поворота) */
  function watchSwipe(doc) {
    let from = null;
    const start = y => { from = y < 60 ? y : null; if (y > 90) hud(false); };
    const move = y => { if (from !== null && y - from > 45) { from = null; hud(true); } };
    const opt = { capture: true, passive: true };
    doc.addEventListener('touchstart', e => start(e.touches[0].clientY), opt);
    doc.addEventListener('touchmove', e => move(e.touches[0].clientY), opt);
    doc.addEventListener('mousedown', e => start(e.clientY), opt);
    doc.addEventListener('mousemove', e => e.buttons && move(e.clientY), opt);
  }
  $('grab').addEventListener('pointerdown', () => hud(true));

  function mountFrame() {
    stopPad();
    const f = document.createElement('iframe');
    f.allow = 'autoplay; fullscreen; gamepad; accelerometer; gyroscope';
    f.src = gameUrl;
    f.onload = () => { try { watchSwipe(f.contentDocument); f.contentWindow.focus(); } catch {} };
    $('frameBox').replaceChildren(f);
  }

  /* там, где это возможно (Android, iPad), прячем и строку с батареей */
  function fullscreen() {
    if (NATIVE) return;
    const root = document.documentElement;
    try { (root.requestFullscreen || root.webkitRequestFullscreen)?.call(root, { navigationUI: 'hide' })?.catch(() => {}); } catch {}
  }
  function leaveFullscreen() {
    if (NATIVE) return NATIVE.menu();
    try { screen.orientation?.unlock?.(); } catch {}
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      try { (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {}); } catch {}
    }
  }

  async function play() {
    if (!selected) return toast('Выберите игру или нажмите «Начать» у папки');
    fullscreen();
    const node = await FS.get(selected);
    const info = await inspect(node);
    const { entry, lang, result } = info;
    if (!entry || !result.isGame) { leaveFullscreen(); return select(node); }
    if (lang === 'url') {
      const orient = !node.orient || node.orient === 'auto' ? 'any' : node.orient;
      // в APK сайт открывается на весь экран в отдельном окне — любой, даже Google
      if (NATIVE) return NATIVE.open(info.url, orient);
      // в браузере внутри приложения можно показать только сайты, разрешающие это (GitHub Pages)
      if (!new URL(info.url).hostname.endsWith('.github.io')) {
        leaveFullscreen();
        location.assign(info.url);
        return;
      }
    }

    const web = async id => new URL('__run__/' + (await FS.chain(id)).map(n => encodeURIComponent(n.name)).join('/'), location.href).href;
    if (lang === 'cpp' || lang === 'rs') {
      let dir = await readyBuild(node, info);
      if (!dir) {
        leaveFullscreen();
        if (!await compile(node, info)) return;
        const go = await dialog({ title: 'Собрано ✓', buttons: [
          { label: '▶ Играть', value: true, style: 'solid' }, { label: 'Позже', value: null }] });
        return go ? play() : null;
      }
      if (!await controller()) throw new Error('Приложение ещё не готово. Откройте его снова.');
      const index = (await FS.children(dir)).find(n => n.name === 'index.html');
      gameUrl = await web(index.id);
    } else if (lang === 'url') {
      gameUrl = info.url;
    } else if (lang === 'py') {
      gameUrl = new URL('py.html?id=' + encodeURIComponent(entry.id), location.href).href;
    } else if (await controller()) {
      gameUrl = await web(entry.id);
    } else if (node.kind === 'file') {
      blobUrl = URL.createObjectURL(new Blob([await FS.read(entry.id)], { type: 'text/html' }));
      gameUrl = blobUrl;
    } else {
      throw new Error('Приложение ещё не готово. Закройте его, откройте снова и повторите.');
    }
    gameNode = node;
    gameOrient = !node.orient || node.orient === 'auto' ? result.orient : node.orient;
    $('toast').hidden = true;
    $('game').hidden = false;
    if (NATIVE) NATIVE.play(gameOrient);
    else screen.orientation?.lock?.(gameOrient)?.catch?.(() => {});
    layout();
    mountFrame();
    showPad(result.keys && !result.touch);
    $('gPad').hidden = lang === 'url';     // на чужой сайт джойстик нажимать не может
    hud(false);
    $('hint').classList.add('show');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => $('hint').classList.remove('show'), 3000);
  }
  $('play').onclick = () => guard(play);

  $('gExit').onclick = () => {
    stopPad();
    hud(false);
    $('frameBox').replaceChildren();
    $('game').hidden = true;
    leaveFullscreen();
    if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = ''; }
  };
  $('gReload').onclick = () => { hud(false); mountFrame(); };
  $('gRotate').onclick = () => guard(async () => {
    const w = $('game').clientWidth, h = $('game').clientHeight;
    const shown = (w > h) !== turned ? 'landscape' : 'portrait';
    gameOrient = shown === 'landscape' ? 'portrait' : 'landscape';
    if (NATIVE) NATIVE.play(gameOrient);
    else try { await screen.orientation?.lock?.(gameOrient); } catch {}
    layout();
    hud(true);
    gameNode.orient = gameOrient;          // запоминаем для этой игры
    await FS.update(gameNode);
  });

  /* ───────── джойстик: превращает касания в клавиши WASD / Shift / Пробел ───────── */
  const KEYS = {
    KeyW: ['w', 87], KeyA: ['a', 65], KeyS: ['s', 83], KeyD: ['d', 68],
    ShiftLeft: ['Shift', 16], Space: [' ', 32]
  };
  const down = new Set();

  function send(code, pressed) {
    if (pressed === down.has(code)) return;
    pressed ? down.add(code) : down.delete(code);
    const win = $('frameBox').querySelector('iframe')?.contentWindow;
    if (!win) return;
    try {
      const [key, num] = KEYS[code];
      const shift = down.has('ShiftLeft');
      const ev = new win.KeyboardEvent(pressed ? 'keydown' : 'keyup', {
        key: shift && key.length === 1 ? key.toUpperCase() : key,
        code, shiftKey: shift, bubbles: true, cancelable: true
      });
      Object.defineProperty(ev, 'keyCode', { get: () => num });
      Object.defineProperty(ev, 'which', { get: () => num });
      (win.document.querySelector('canvas') || win.document.activeElement || win.document.body).dispatchEvent(ev);
    } catch (e) { console.warn(e); }
  }

  function showPad(on) {
    if (!on) stopPad();
    $('pad').hidden = !on;
    $('gPad').classList.toggle('on', on);
  }
  function stopPad() {
    for (const code of [...down]) send(code, false);
    $('stick').firstElementChild.style.transform = '';
    $('kRun').classList.remove('on');
    $('kJump').classList.remove('on');
  }
  $('gPad').onclick = () => { showPad($('pad').hidden); hud(true); };

  const stick = $('stick');
  let stickId = null;
  function moveStick(e) {
    if (e.pointerId !== stickId) return;
    const r = stick.getBoundingClientRect();
    const dx = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    const dy = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    let x = turned ? dy : dx, y = turned ? -dx : dy;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    stick.firstElementChild.style.transform = `translate(${x * 40}px, ${y * 40}px)`;
    send('KeyW', y < -0.35); send('KeyS', y > 0.35);
    send('KeyA', x < -0.35); send('KeyD', x > 0.35);
  }
  function endStick(e) {
    if (e.pointerId !== stickId) return;
    stickId = null;
    stick.firstElementChild.style.transform = '';
    for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) send(c, false);
  }
  stick.addEventListener('pointerdown', e => {
    e.preventDefault(); stickId = e.pointerId; stick.setPointerCapture(e.pointerId); moveStick(e);
  });
  stick.addEventListener('pointermove', moveStick);
  stick.addEventListener('pointerup', endStick);
  stick.addEventListener('pointercancel', endStick);

  for (const [id, code] of [['kRun', 'ShiftLeft'], ['kJump', 'Space']]) {
    const b = $(id);
    const set = on => e => {
      e.preventDefault();
      if (on) b.setPointerCapture(e.pointerId);
      b.classList.toggle('on', on);
      send(code, on);
    };
    b.addEventListener('pointerdown', set(true));
    b.addEventListener('pointerup', set(false));
    b.addEventListener('pointercancel', set(false));
    b.addEventListener('contextmenu', e => e.preventDefault());
  }

  /* кнопка «Назад» в APK: true, если нажатие обработано */
  window.hvBack = () => {
    if (!$('game').hidden) { $('gExit').onclick(); return true; }
    if (!$('modal').hidden) { closeModal(null); return true; }
    if (!$('help').hidden) { $('helpClose').onclick(); return true; }
    if (!$('editor').hidden) { $('edClose').onclick(); return true; }
    if (cwd !== 'root') { $('back').onclick(); return true; }
    return false;
  };

  /* ───────── старт ───────── */
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
  navigator.storage?.persist?.().catch(() => {});

  guard(async () => {
    let seeded = false;
    try { seeded = !!localStorage.getItem('hv_seeded'); } catch {}
    if (!seeded && !(await FS.children('root')).length) {
      await FS.add({ parent: 'root', name: 'Демо игра.html', kind: 'file', data: enc.encode(DEMO_GAME).buffer });
    }
    try { localStorage.setItem('hv_seeded', '1'); } catch {}
    if (!seeded) NATIVE?.backupForget?.();      // память пустая — старую копию не перезаписываем
    await render();
    resumeHelp();
    planBackup();
  });
})();
