(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const enc = new TextEncoder(), dec = new TextDecoder();
  const TEXT = /\.(html?|m?js|cjs|ts|jsx|tsx|css|json|txt|md|xml|svg|csv|glsl|vert|frag|py|lua|c|cpp|h|cs|java)$/i;
  const HTML = /\.html?$/i;
  const ORIENT = { auto: 'Авто', landscape: 'Горизонтально', portrait: 'Вертикально' };
  const ZIPRE = /\.zip$/i;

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
    $('selName').textContent = selected ? 'выбрано: ' + sel.name : 'игра не выбрана';
    $('back').disabled = cwd === 'root';

    const crumbs = [{ id: 'root', name: 'Мои игры' }, ...chain];
    $('crumbs').replaceChildren(...crumbs.flatMap((c, i) => {
      const s = el('span', '', c.name);
      s.onclick = () => go(c.id);
      return i ? [el('span', '', ' / '), s] : [s];
    }));

    const rows = items.map(node => {
      const row = el('div', 'item' + (node.id === selected ? ' selected' : ''));
      const open = el('button', 'open');
      const isDir = node.kind === 'dir';
      const kind = isDir ? 'folder' : HTML.test(node.name) ? 'html' : ZIPRE.test(node.name) ? 'zip' : 'file';
      const icon = el('span', 'icon' + (kind === 'html' ? ' html' : ''));
      icon.append(el('i', 'ic ic-' + kind));
      const info = el('span', 'info');
      info.append(el('b', '', node.name), el('small', '', isDir ? 'папка' : size(node.size)));
      open.append(icon, info);
      open.onclick = () => guard(() => tap(node));
      row.append(open);
      if (isDir) {
        const start = el('button', 'start', node.id === selected ? '✓ Выбрано' : 'Начать');
        start.onclick = () => guard(() => select(node));
        row.append(start);
      }
      const more = el('button', 'more');
      more.append(el('i', 'ic ic-more'));
      more.setAttribute('aria-label', 'Настройки: ' + node.name);
      more.onclick = () => guard(() => settings(node));
      row.append(more);
      return row;
    });
    if (!rows.length) rows.push(el('div', 'empty', 'Здесь пусто. Нажмите «+ Файл», «+ Папка» или «Из файлов» сверху.'));
    $('list').replaceChildren(...rows);
  }

  function go(id) { cwd = id; $('list').scrollTop = 0; render(); }

  async function tap(node) {
    if (node.kind === 'dir') return go(node.id);
    if (HTML.test(node.name)) return select(node);
    if (ZIPRE.test(node.name)) return handleZip(node);
    if (TEXT.test(node.name)) return openEditor(node);
    toast('Запускаются только HTML-файлы и папки с игрой');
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

  /* → { result, entry } — entry это HTML-файл, который будет запущен */
  async function inspect(node) {
    if (node.kind === 'file') {
      const sources = await linkedSources(node, dec.decode(await FS.read(node.id)));
      const siblings = (await FS.children(node.parent)).filter(n => n.kind === 'file').map(n => n.name);
      return { entry: node, result: Detect.analyze(sources, [...sources.map(s => s.path), ...siblings]) };
    }
    const files = (await FS.walk(node.id)).filter(f => f.node.kind === 'file');
    const paths = files.map(f => f.path);
    const entryPath = pickEntry(paths);
    const sources = [];
    let budget = 8 * 1048576;
    for (const f of files) {
      if (!Detect.CODE.test(f.path) || Detect.LIBRARY.test(f.path) || f.node.size > budget) continue;
      budget -= f.node.size;
      sources.push({ path: f.path, text: dec.decode(await FS.read(f.node.id)) });
    }
    const entry = entryPath ? files.find(f => f.path === entryPath).node : null;
    return { entry, result: Detect.analyze(sources, paths) };
  }

  function report(result, entry) {
    const line = (ok, label, found) =>
      `<li class="${ok ? '' : 'no'}">${ok ? '✓' : '✕'} ${label}${found && found.length ? ': ' + esc(found.join(', ')) : ''}</li>`;
    let html = '';
    if (!entry) html += '<p>В папке нет HTML-файла (например index.html), запускать нечего.</p>';
    if (result.build) html += `<p>Готовая сборка ${result.build}.</p>`;
    html += '<ul>' +
      line(result.engine.length, 'Движок или игровой цикл', result.engine) +
      line(result.movement.length, 'Ходьба / бег', result.movement) +
      line(result.controls.length, 'Управление', result.controls) + '</ul>';
    return html;
  }

  async function select(node) {
    const { entry, result } = await inspect(node);
    if (entry && result.isGame) {
      selected = node.id;
      await render();
      return true;
    }
    selected = null;
    await render();
    await dialog({ title: 'Это не игра — не запустится', html: report(result, entry) });
    return false;
  }

  /* ───────── ZIP ───────── */
  async function handleZip(node) {
    toast('Проверяю архив…', 0);
    const entries = ZIP.read(await FS.read(node.id));
    if (!entries.length) { toast('Архив пустой'); return; }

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
      const dirs = new Map([['', folder.id]]);
      for (let i = 0; i < entries.length; i++) {
        toast(`Распаковка ${i + 1} из ${entries.length}…`, 0);
        const parts = paths[i].split('/');
        const name = parts.pop();
        let parent = folder.id, key = '';
        for (const part of parts) {
          key += part + '/';
          if (!dirs.has(key)) dirs.set(key, (await FS.add({ parent, name: part, kind: 'dir' })).id);
          parent = dirs.get(key);
        }
        await FS.add({ parent, name, kind: 'file', data: await entries[i].extract() });
      }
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
        !isDir && (TEXT.test(node.name) || node.size === 0) && btn('Изменить код', 'edit'),
        !isDir && ZIPRE.test(node.name) && btn('Распаковать', 'unzip'),
        (isDir || HTML.test(node.name)) && btn('Проверить: игра ли это', 'check'),
        (isDir || HTML.test(node.name)) && btn('Экран игры: ' + ORIENT[node.orient || 'auto'], 'orient'),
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
      if (selected === node.id && !isDir && !HTML.test(node.name)) selected = null;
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
      await FS.remove(node.id);
    } else return;
    await render();
  }

  async function moveNode(node) {
    const all = await FS.walk('root');
    const own = all.find(e => e.node.id === node.id).path + '/';
    const targets = [{ label: 'Мои игры (корень)', value: 'root' },
      ...all.filter(e => e.node.kind === 'dir' && !(e.path + '/').startsWith(own))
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

  /* ───────── редактор ───────── */
  let editing = null, original = '';
  async function openEditor(node) {
    if (node.size > 2 * 1048576) return toast('Файл слишком большой для редактора (больше 2 МБ)');
    editing = node;
    $('edText').value = dec.decode(await FS.read(node.id));
    original = $('edText').value;
    $('edName').textContent = node.name;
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

  $('newFile').onclick = () => guard(async () => {
    closeModal(null);
    const type = await dialog({ title: 'Новый файл', buttons: [
      { label: 'С примером игры (ходьба и бег)', value: 'demo', style: 'solid' },
      { label: 'Пустой файл', value: 'empty' },
      { label: 'Отмена', value: null }] });
    if (!type) return;
    let name = await askName('Имя файла', 'game.html');
    if (!name) return;
    if (!name.includes('.')) name += '.html';
    const data = enc.encode(type === 'demo' ? DEMO_GAME : '').buffer;
    const node = await FS.add({ parent: cwd, name, kind: 'file', data });
    await render();
    await openEditor(node);
  });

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
    if (added.length === 1 && HTML.test(added[0].name)) await select(added[0]);
  });

  /* ───────── C++ / Rust: сборки, которые сделал GitHub ───────── */
  const REPO = location.hostname.endsWith('.github.io') && location.pathname.split('/')[1]
    ? location.hostname.split('.')[0] + '/' + location.pathname.split('/')[1]
    : 'dobroe345-cyber/HTMLViewer';
  const BUILDS = `https://raw.githubusercontent.com/${REPO}/builds/`;
  const download = file => fetch(BUILDS + encodeURIComponent(file) + '?t=' + Date.now(), { cache: 'no-store' });

  $('github').onclick = () => guard(async () => {
    toast('Смотрю сборки на GitHub…', 0);
    let list;
    try {
      const res = await download('list.json');
      if (!res.ok && res.status !== 404) throw new Error(res.status);
      list = res.ok ? await res.json() : [];
    } catch {
      $('toast').hidden = true;
      return dialog({ title: 'Нет связи с GitHub', html: '<p>Проверьте интернет и попробуйте ещё раз.</p>' });
    }
    $('toast').hidden = true;
    const pick = await dialog({
      title: 'Игры на C++ и Rust',
      html: '<p>Код лежит в репозитории в папке <b>games/имя/</b>. GitHub сам собирает его за несколько минут.</p>' +
        (list.length ? '' : '<p>Готовых сборок пока нет.</p>'),
      buttons: [...list.map(g => ({ label: (g.ok ? '⬇ ' : '✕ ошибка: ') + g.name, value: g })),
        { label: 'Как добавить свою игру', value: 'help' }, { label: 'Закрыть', value: null }]
    });
    if (!pick) return;
    if (pick === 'help') {
      return dialog({ title: 'Своя игра на C++ или Rust', html:
        '<ul><li>C++: файл <b>games/имя/main.cpp</b> (SDL2)</li>' +
        '<li>Rust: <b>games/имя/Cargo.toml</b> и <b>src/main.rs</b> (macroquad)</li>' +
        '<li>Картинки и звуки: <b>games/имя/assets/</b></li>' +
        '<li>Сохраните (Commit) на GitHub, подождите и нажмите «C++ / Rust» здесь</li></ul>' +
        `<p><a style="color:#fff" target="_blank" href="https://github.com/${REPO}/tree/main/games">Открыть папку games</a></p>` });
    }
    const res = await download(pick.file);
    if (!res.ok) throw new Error('Не удалось скачать сборку');
    if (!pick.ok) return dialog({ title: 'Ошибка сборки: ' + pick.name, html: `<pre>${esc((await res.text()).slice(-6000))}</pre>` });
    const node = await FS.add({ parent: cwd, name: pick.file, kind: 'file', data: await res.arrayBuffer() });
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
    const turn = (gameOrient === 'landscape' && h > w) || (gameOrient === 'portrait' && w > h);
    if (turn !== turned) stopPad();
    turned = turn;
    const st = $('stage');
    st.classList.toggle('turned', turn);
    st.style.width = (turn ? h : w) + 'px';
    st.style.height = (turn ? w : h) + 'px';
    st.style.transform = turn ? `translateX(${w}px) rotate(90deg)` : 'none';
  }
  addEventListener('resize', layout);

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
    const root = document.documentElement;
    try { (root.requestFullscreen || root.webkitRequestFullscreen)?.call(root, { navigationUI: 'hide' })?.catch(() => {}); } catch {}
  }
  function leaveFullscreen() {
    try { screen.orientation?.unlock?.(); } catch {}
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      try { (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {}); } catch {}
    }
  }

  $('play').onclick = () => guard(async () => {
    if (!selected) return toast('Выберите HTML-файл или нажмите «Начать» у папки');
    fullscreen();
    const node = await FS.get(selected);
    const { entry, result } = await inspect(node);
    if (!entry || !result.isGame) { leaveFullscreen(); return select(node); }

    const chain = await FS.chain(entry.id);
    if (await controller()) {
      gameUrl = new URL('__run__/' + chain.map(n => encodeURIComponent(n.name)).join('/'), location.href).href;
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
    layout();
    screen.orientation?.lock?.(gameOrient)?.catch?.(() => {});
    mountFrame();
    showPad(result.keys && !result.touch);
    hud(false);
    $('hint').classList.add('show');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => $('hint').classList.remove('show'), 3000);
  });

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
    try { await screen.orientation?.lock?.(gameOrient); } catch {}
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
    await render();
  });
})();
