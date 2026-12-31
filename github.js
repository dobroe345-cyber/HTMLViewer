/*
 * Компиляция C++ и Rust на GitHub:
 * приложение одним коммитом кладёт код в games/<имя>/, workflow его собирает
 * и публикует в ветку builds, приложение забирает готовый ZIP.
 */
(function (g) {
  'use strict';
  // репозиторий приложения; у других людей код уходит в их собственную копию (fork)
  const HOME = location.hostname.endsWith('.github.io') && location.pathname.split('/')[1]
    ? location.hostname.split('.')[0] + '/' + location.pathname.split('/')[1]
    : 'dobroe345-cyber/HTMLViewer';
  const repo = () => { try { return localStorage.getItem('hv_repo') || HOME; } catch { return HOME; } };
  const raw = () => `https://raw.githubusercontent.com/${repo()}/builds/`;
  const MARK = '.hv-app';   // метка: эту папку создало приложение

  const token = () => { try { return localStorage.getItem('hv_token') || ''; } catch { return ''; } };
  function setToken(value, target) {
    try {
      if (value) { localStorage.setItem('hv_token', value); localStorage.setItem('hv_repo', target); }
      else { localStorage.removeItem('hv_token'); localStorage.removeItem('hv_repo'); }
    } catch {
      throw new Error('Браузер не даёт сохранить ключ (выключите приватный режим).');
    }
  }

  /* Проверяет вставленный ключ по шагам и говорит, что именно не так. → { ok, text } */
  async function check(value) {
    const call = async (path, options = {}) => {
      try {
        return await fetch('https://api.github.com' + path, { ...options, cache: 'no-store',
          headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + value } });
      } catch {
        throw new Error('Нет связи с GitHub. Проверьте интернет.');
      }
    };
    if (!/^[\x21-\x7e]+$/.test(value))
      return { ok: false, text: '✕ Это не похоже на ключ. Он начинается с github_pat_ — скопируйте его целиком.' };
    const user = await call('/user');
    if (!user.ok) return { ok: false, text: '✕ GitHub не принял ключ. Скопируйте его целиком (начинается с github_pat_) или создайте новый (шаг 4).' };
    const { login } = await user.json();
    const target = login + '/' + HOME.split('/')[1];
    if (!(await call('/repos/' + target)).ok)
      return { ok: false, text: `✕ В аккаунте ${login} нет копии приложения. Сделайте шаг 2 (Create fork).` };
    // пробная запись: создаёт невидимый объект, репозиторий не меняется
    const write = await call(`/repos/${target}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: 'ok', encoding: 'utf-8' }) });
    if (!write.ok)
      return { ok: false, text: `✕ У ключа нет права записи. В шаге 4 выберите репозиторий ${target} и Contents: Read and write.` };
    setToken(value, target);
    const flows = await call(`/repos/${target}/actions/workflows`).then(r => r.ok ? r.json() : null).catch(() => null);
    if (flows && !flows.workflows.some(w => w.path.endsWith('build.yml') && w.state === 'active'))
      return { ok: true, text: '✓ Ключ сохранён, но сборка выключена: сделайте шаг 3 (Actions).' };
    return { ok: true, text: `✓ Всё готово. Код отправляется в ${target}. Откройте свой файл и нажмите «Играть».` };
  }

  async function api(path, { method = 'GET', body, raw, allow404 } = {}) {
    const headers = { Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' };
    if (token()) headers.Authorization = 'Bearer ' + token();
    let res;
    try {
      res = await fetch(`https://api.github.com/repos/${repo()}${path}`, { method, headers, cache: 'no-store', body: body && JSON.stringify(body) });
    } catch {
      throw new Error('Нет связи с GitHub. Проверьте интернет.');
    }
    if (res.status === 404 && allow404) return null;
    if (!res.ok) {
      if (res.status === 401) throw new Error('GitHub не принял ключ. Создайте новый: кнопка «?» → шаг 4.');
      if (res.status === 403 || res.status === 404)
        throw new Error('У ключа нет доступа. Нужен репозиторий ' + repo() + ' и право Contents: Read and write (кнопка «?»).');
      const info = await res.json().catch(() => ({}));
      const err = new Error('GitHub: ' + (info.message || res.status));
      err.status = res.status;
      throw err;
    }
    return raw ? res.arrayBuffer() : res.json();
  }

  /* Список готовых сборок: [{name, ok, file, src}] */
  async function builds() {
    if (token()) {
      const data = await api('/contents/list.json?ref=builds', { raw: true, allow404: true });
      return data ? JSON.parse(new TextDecoder().decode(data)) : [];
    }
    const res = await fetch(raw() + 'list.json?t=' + Date.now(), { cache: 'no-store' });
    if (res.status === 404) return [];
    if (!res.ok) throw new Error('Нет связи с GitHub');
    return res.json();
  }

  async function artifact(file) {
    if (token()) return api(`/contents/${encodeURIComponent(file)}?ref=builds`, { raw: true });
    const res = await fetch(raw() + encodeURIComponent(file) + '?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('Не удалось скачать сборку');
    return res.arrayBuffer();
  }

  function base64(buffer) {
    const bytes = new Uint8Array(buffer);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /* Есть ли в репозитории чужая (не из приложения) папка с таким именем */
  async function taken(slug) {
    const list = await api(`/contents/games/${slug}?ref=main`, { allow404: true });
    return !!list && !list.some(f => f.name === MARK);
  }

  /* Заменяет папку games/<slug> одним коммитом. → { src: sha папки, commit } */
  async function upload(slug, files, stamp) {
    const entries = [];
    const mark = new TextEncoder().encode('HTML Viewer' + (stamp ? ' ' + stamp : '') + '\n').buffer;
    for (const f of [...files, { path: MARK, data: mark }]) {
      const blob = await api('/git/blobs', { method: 'POST', body: { content: base64(f.data), encoding: 'base64' } });
      entries.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const folder = await api('/git/trees', { method: 'POST', body: { tree: entries } });
    for (let attempt = 0; ; attempt++) {
      const head = (await api('/git/ref/heads/main')).object.sha;
      const base = (await api('/git/commits/' + head)).tree.sha;
      const tree = await api('/git/trees', { method: 'POST', body: {
        base_tree: base, tree: [{ path: 'games/' + slug, mode: '040000', type: 'tree', sha: folder.sha }] } });
      if (tree.sha === base) return { src: folder.sha, commit: null };
      const commit = await api('/git/commits', { method: 'POST',
        body: { message: 'Игра из приложения: ' + slug, tree: tree.sha, parents: [head] } });
      try {
        await api('/git/refs/heads/main', { method: 'PATCH', body: { sha: commit.sha } });
        return { src: folder.sha, commit: commit.sha };
      } catch (e) {
        if (attempt >= 2 || e.status !== 422) throw e;   // кто-то успел записать раньше — повторяем
      }
    }
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* → { ok: true, zip } | { ok: false, log } | null (отменено) */
  async function build(slug, files, { status, cancelled, force, interval = 8000 }) {
    status('Отправляю код на GitHub…');
    let sent = await upload(slug, files, force ? Date.now() : '');
    let done = (await builds()).find(b => b.name === slug && b.src === sent.src);
    if (!done && !sent.commit) sent = await upload(slug, files, Date.now());   // код тот же, но сборки нет
    const started = Date.now();
    while (!done) {
      if (cancelled()) return null;
      const sec = Math.round((Date.now() - started) / 1000);
      if (sec > 900) throw new Error('GitHub слишком долго собирает. Попробуйте позже.');
      status(`GitHub компилирует… ${sec} с. Обычно 1–3 минуты.`);
      await sleep(interval);
      done = (await builds()).find(b => b.name === slug && b.src === sent.src);
      if (!done && sent.commit) {
        const runs = await api('/actions/runs?head_sha=' + sent.commit).catch(() => null);
        const run = runs && runs.workflow_runs.find(r => r.path.endsWith('build.yml'));
        if (runs && !run && sec > 90)
          return { ok: false, log: 'GitHub не начал сборку: в вашей копии выключены Actions.\n' +
            'Откройте https://github.com/' + repo() + '/actions и нажмите\n' +
            '«I understand my workflows, go ahead and enable them», потом «Собрать заново».' };
        if (run && run.status === 'completed' && run.conclusion === 'failure')
          return { ok: false, log: 'Сборка на GitHub упала: ' + run.html_url };
      }
    }
    if (cancelled()) return null;
    status('Скачиваю игру…');
    const data = await artifact(done.file);
    return done.ok ? { ok: true, zip: data } : { ok: false, log: new TextDecoder().decode(data) };
  }

  g.GH = { repo, check, token, setToken, builds, artifact, taken, build };
})(self);
