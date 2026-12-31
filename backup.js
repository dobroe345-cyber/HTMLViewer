/* Копия всех игр одним ZIP: файлы, папки и их настройки. Ключ GitHub в копию не попадает. */
(function (g) {
  'use strict';
  const META = '.htmlviewer.json';   // чего нет в самих файлах: пустые папки, поворот экрана, сборки

  async function pack() {
    const all = await FS.walk('root');
    const paths = new Map(all.map(e => [e.node.id, e.path]));
    const items = [], files = [];
    for (const { node, path } of all) {
      const item = { path, kind: node.kind };
      if (node.orient) item.orient = node.orient;
      if (node.hidden) item.hidden = true;
      if (node.build && paths.has(node.build.dir)) item.build = { hash: node.build.hash, dir: paths.get(node.build.dir) };
      items.push(item);
      if (node.kind === 'file') files.push({ path, data: await FS.read(node.id) });
    }
    files.push({ path: META, data: new TextEncoder().encode(JSON.stringify({ version: 1, items })) });
    return ZIP.make(files);
  }

  const equal = (a, b) => {
    if (a.byteLength !== b.byteLength) return false;
    const x = new Uint8Array(a), y = new Uint8Array(b);
    return x.every((v, i) => v === y[i]);
  };

  /* Добавляет всё из копии к тому, что уже есть. Ничего не стирает; одинаковые файлы не дублирует. */
  async function unpack(buf, progress) {
    const entries = new Map(ZIP.read(buf).map(e => [e.path, e]));
    if (!entries.has(META)) throw new Error('Это не копия HTML Viewer. Нужен файл «HTMLViewer копия … .zip».');
    const { items } = JSON.parse(new TextDecoder().decode(await entries.get(META).extract()));
    const nodes = new Map([['', { id: 'root' }]]);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      progress(i + 1, items.length);
      const cut = item.path.lastIndexOf('/');
      const parent = nodes.get(cut < 0 ? '' : item.path.slice(0, cut))?.id;
      const name = item.path.slice(cut + 1);
      if (!parent) continue;
      const same = (await FS.children(parent)).find(n => n.name === name && n.kind === item.kind);
      let node = same;
      if (item.kind === 'dir') {
        if (!node) node = await FS.add({ parent, name, kind: 'dir' });
      } else {
        const entry = entries.get(item.path);
        if (!entry) continue;
        const data = await entry.extract();
        if (!same || !equal(await FS.read(same.id), data)) node = await FS.add({ parent, name, kind: 'file', data });
      }
      if (item.orient || item.hidden) {
        node.orient = item.orient || node.orient;
        node.hidden = item.hidden || node.hidden;
        await FS.update(node);
      }
      nodes.set(item.path, node);
    }
    for (const item of items) {
      const node = nodes.get(item.path), dir = item.build && nodes.get(item.build.dir);
      if (node && dir) { node.build = { hash: item.build.hash, dir: dir.id }; await FS.update(node); }
    }
    return items.map(i => i.path);
  }

  g.Backup = { META, pack, unpack };
})(self);
