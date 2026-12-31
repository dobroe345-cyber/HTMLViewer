/* Хранилище файлов на телефоне (IndexedDB). Общий код для страницы и service worker. */
(function (g) {
  'use strict';
  let dbPromise = null;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const r = indexedDB.open('htmlviewer', 1);
        r.onupgradeneeded = () => {
          const d = r.result;
          d.createObjectStore('nodes', { keyPath: 'id' }).createIndex('parent', 'parent');
          d.createObjectStore('blobs');
        };
        r.onsuccess = () => {
          const d = r.result;
          d.onversionchange = () => { d.close(); dbPromise = null; };
          d.onclose = () => { dbPromise = null; };
          resolve(d);
        };
        r.onerror = () => { dbPromise = null; reject(r.error); };
      });
    }
    return dbPromise;
  }

  const req = r => new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const done = t => new Promise((res, rej) => {
    t.oncomplete = () => res();
    t.onerror = t.onabort = () => rej(t.error || new Error('Не удалось записать (мало места?)'));
  });
  const store = async name => (await open()).transaction(name).objectStore(name);
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

  async function children(parent) {
    const list = await req((await store('nodes')).index('parent').getAll(parent));
    return list.sort((a, b) =>
      (a.kind === b.kind ? a.name.localeCompare(b.name, 'ru', { numeric: true }) : a.kind === 'dir' ? -1 : 1));
  }
  const get = async id => req((await store('nodes')).get(id));
  const read = async id => (await req((await store('blobs')).get(id))) || new ArrayBuffer(0);

  async function uniqueName(parent, name, skipId) {
    const taken = new Set((await children(parent)).filter(n => n.id !== skipId).map(n => n.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    let i = 2;
    while (taken.has(`${base} (${i})${ext}`.toLowerCase())) i++;
    return `${base} (${i})${ext}`;
  }

  const cleanName = name =>
    String(name).replace(/[\/\\\x00-\x1f]/g, '_').trim().replace(/^\.+$/, '_') || 'без имени';

  const changed = () => g.FS.onChange?.();   // чтобы приложение обновило копию

  async function add({ parent, name, kind, data }) {
    const node = {
      id: newId(), parent, kind,
      name: await uniqueName(parent, cleanName(name)),
      size: data ? data.byteLength : 0,
      mtime: Date.now()
    };
    const t = (await open()).transaction(['nodes', 'blobs'], 'readwrite');
    t.objectStore('nodes').put(node);
    if (kind === 'file') t.objectStore('blobs').put(data || new ArrayBuffer(0), node.id);
    await done(t);
    changed();
    return node;
  }

  async function update(node) {
    const t = (await open()).transaction('nodes', 'readwrite');
    t.objectStore('nodes').put(node);
    await done(t);
    changed();
  }

  async function write(id, data) {
    const node = await get(id);
    node.size = data.byteLength;
    node.mtime = Date.now();
    const t = (await open()).transaction(['nodes', 'blobs'], 'readwrite');
    t.objectStore('nodes').put(node);
    t.objectStore('blobs').put(data, id);
    await done(t);
    changed();
  }

  /* Все вложенные файлы и папки с путями относительно id */
  async function walk(id, prefix = '') {
    const out = [];
    for (const node of await children(id)) {
      const path = prefix + node.name;
      out.push({ node, path });
      if (node.kind === 'dir') out.push(...await walk(node.id, path + '/'));
    }
    return out;
  }

  async function remove(id) {
    const node = await get(id);
    if (!node) return;
    const all = [node, ...(node.kind === 'dir' ? (await walk(id)).map(e => e.node) : [])];
    const t = (await open()).transaction(['nodes', 'blobs'], 'readwrite');
    for (const n of all) {
      t.objectStore('nodes').delete(n.id);
      t.objectStore('blobs').delete(n.id);
    }
    await done(t);
    changed();
  }

  /* Цепочка узлов от корня до id */
  async function chain(id) {
    const out = [];
    while (id && id !== 'root') {
      const n = await get(id);
      if (!n) break;
      out.unshift(n);
      id = n.parent;
    }
    return out;
  }

  /* Найти узел по пути из имён (без учёта регистра, если точного нет) */
  async function resolve(parts) {
    let id = 'root';
    let node = null;
    for (const part of parts) {
      if (!part || part === '.') continue;
      const list = await children(id);
      node = list.find(n => n.name === part) ||
             list.find(n => n.name.normalize().toLowerCase() === part.normalize().toLowerCase());
      if (!node) return null;
      id = node.id;
    }
    return node;
  }

  g.FS = { children, get, read, add, update, write, remove, walk, chain, resolve, uniqueName, cleanName };
})(self);
