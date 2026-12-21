// Runs before every build. Fills in what the content editor (Pages CMS) leaves out:
// image width/height, news year and slug, and news order (newest first).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const FILES = ['news', 'people', 'alumni', 'awards', 'publications', 'courses', 'join'];

function imageSize(file) {
  const b = readFileSync(file);
  // PNG
  if (b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  // WebP
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const n = b.readUInt32LE(21);
      return { w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff) };
    }
  }
  // JPEG
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
        return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

function fillSizes(node) {
  if (Array.isArray(node)) return node.forEach(fillSizes);
  if (!node || typeof node !== 'object') return;
  if (typeof node.src === 'string' && node.src.startsWith('/') && (!node.w || !node.h)) {
    const file = 'public' + decodeURI(node.src);
    const size = existsSync(file) ? imageSize(file) : null;
    if (size) { node.w = size.w; node.h = size.h; }
  }
  Object.values(node).forEach(fillSizes);
}

const parseDate = (d) => Date.parse(String(d || '').replace(/^\d{1,2}\s*[-–]\s*(?=\d)/, ''));

const slugify = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

for (const name of FILES) {
  const path = `src/data/${name}.json`;
  const before = readFileSync(path, 'utf8');
  const data = JSON.parse(before);
  fillSizes(data);
  if (name === 'news') {
    for (const n of data) {
      if (!n.slug) n.slug = slugify(n.title || 'news');
      const t = parseDate(n.date);
      if (!n.year) n.year = Number.isNaN(t) ? Number(String(n.date).match(/\d{4}/)?.[0]) || 0 : new Date(t).getFullYear();
      if (!Array.isArray(n.images)) n.images = [];
      if (!Array.isArray(n.paragraphs)) n.paragraphs = [];
    }
    const key = (n) => { const t = parseDate(n.date); return Number.isNaN(t) ? Date.UTC(n.year || 0, 0, 1) : t; };
    data.sort((a, b) => key(b) - key(a));
  }
  if (JSON.stringify(data) !== JSON.stringify(JSON.parse(before))) {
    writeFileSync(path, JSON.stringify(data, null, 1) + '\n');
    console.log(`prepare-data: updated ${path}`);
  }
}
