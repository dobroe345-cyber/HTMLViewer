/* Чтение и создание ZIP без сторонних библиотек (iOS 16.4+, современный Android). */
(function (g) {
  'use strict';
  const MAX_TOTAL = 700 * 1024 * 1024;

  function decodeName(bytes, utf8Flag) {
    if (utf8Flag) return new TextDecoder().decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return new TextDecoder('ibm866').decode(bytes); } // русский архив из Windows
  }

  async function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined')
      throw new Error('Телефон слишком старый для распаковки. Обновите систему.');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).arrayBuffer();
  }

  /* Возвращает список файлов архива; extract() распаковывает один файл */
  function read(buf) {
    const v = new DataView(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= 0 && i >= buf.byteLength - 65557; i--) {
      if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Это не ZIP или архив повреждён.');
    const count = v.getUint16(eocd + 10, true);
    let p = v.getUint32(eocd + 16, true);
    if (count === 0xffff || p === 0xffffffff) throw new Error('Слишком большой архив (ZIP64).');

    const entries = [];
    let total = 0;
    for (let i = 0; i < count; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Архив повреждён.');
      const flags = v.getUint16(p + 8, true);
      const method = v.getUint16(p + 10, true);
      const csize = v.getUint32(p + 20, true);
      const size = v.getUint32(p + 24, true);
      const nlen = v.getUint16(p + 28, true);
      const elen = v.getUint16(p + 30, true);
      const clen = v.getUint16(p + 32, true);
      const local = v.getUint32(p + 42, true);
      const raw = decodeName(new Uint8Array(buf, p + 46, nlen), flags & 0x800).replace(/\\/g, '/');
      p += 46 + nlen + elen + clen;

      const parts = raw.split('/').filter(s => s && s !== '.' && s !== '..');
      if (raw.endsWith('/') || !parts.length) continue;
      if (parts[0] === '__MACOSX' || parts[parts.length - 1] === '.DS_Store') continue;
      total += size;
      if (total > MAX_TOTAL) throw new Error('В архиве больше 700 МБ — телефон не справится.');

      entries.push({
        path: parts.join('/'),
        size,
        async extract() {
          if (flags & 1) throw new Error('Архив с паролем не поддерживается.');
          const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
          const data = new Uint8Array(buf, start, csize);
          if (method === 0) return data.slice().buffer;
          if (method === 8) return inflate(data);
          throw new Error('Неизвестный способ сжатия в архиве.');
        }
      });
    }
    return entries;
  }

  const CRC = new Uint32Array(256).map((_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /* Упаковка папки без сжатия (для сохранения копии) */
  function make(files) {
    const enc = new TextEncoder();
    const chunks = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.path);
      const data = new Uint8Array(f.data);
      const crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true);
      h.setUint16(12, 0x21, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, name.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
      c.setUint16(8, 0x800, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      chunks.push(h.buffer, name, data);
      central.push(c.buffer, name);
      offset += 30 + name.length + data.length;
    }
    const csize = central.reduce((s, x) => s + x.byteLength, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, csize, true); e.setUint32(16, offset, true);
    return new Blob([...chunks, ...central, e.buffer], { type: 'application/zip' });
  }

  g.ZIP = { read, make };
})(self);
