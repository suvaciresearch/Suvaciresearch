// Fetches the latest items from each news source in src/data/site.json and
// writes them to src/data/world-news.json. Runs daily in GitHub Actions
// before the site is built; a failing source keeps its previous items.
import { readFile, writeFile } from 'node:fs/promises';
import { XMLParser } from 'fast-xml-parser';

const site = JSON.parse(await readFile(new URL('../src/data/site.json', import.meta.url)));
const outFile = new URL('../src/data/world-news.json', import.meta.url);
let previous = {};
try { previous = JSON.parse(await readFile(outFile)).sources ?? {}; } catch {}

const parser = new XMLParser({ ignoreAttributes: false });
const text = (v) => (typeof v === 'object' && v !== null ? v['#text'] ?? '' : v ?? '').toString().trim();
const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&#8217;/g, '’').replace(/&amp;/g, '&').replace(/&#8211;/g, '–').trim();

// The European Ceramic Society has no RSS feed, so its news page and
// conferences calendar are read from the HTML (cards with class "NewsSummary").
const ent = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&#039;|&rsquo;/g, '’').replace(/&quot;/g, '"').replace(/&ndash;/g, '–').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
function ecersCards(html) {
  return html.split(/<div class="NewsSummary(?:\s[^"]*)?">/).slice(1).map((p) => {
    const t = p.match(/<h5[^>]*>([\s\S]*?)<\/h5>/);
    const d = p.match(/NewsSummaryPostdate[^>]*>([\s\S]*?)<\/div>/);
    const l = p.match(/href="([^"]*\/news\/[^"]+)"/);
    return { title: t ? ent(t[1]) : '', date: d ? ent(d[1]) : '', link: l ? new URL(l[1].replace(/&amp;/g, '&'), 'https://ecers.org').href : '' };
  }).filter((c) => c.title && c.link);
}
async function getText(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'suvaciresearch.com news bot' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}
async function ecersNews() {
  const y = new Date().getFullYear();
  for (const path of [`/en/ec/news-${y}`, `/news-${y}`, `/en/ec/news-${y - 1}`, `/news-${y - 1}`]) {
    try {
      const items = ecersCards(await getText('https://ecers.org' + path)).filter((c) => c.date);
      if (items.length) return items.slice(0, 5).map((c) => ({ title: c.title, link: c.link, date: new Date(c.date).toISOString() }));
    } catch {}
  }
  throw new Error('no news page found');
}
async function ecersEvents() {
  const now = new Date(); const thisMonth = now.getFullYear() * 12 + now.getMonth();
  const seen = new Set();
  const items = ecersCards(await getText('https://ecers.org/en/ec/conferences-calendar')).map((c) => {
    const m = c.title.match(/^(\d{2})\/(\d{2})\s*-\s*(.+)$/);
    if (!m) return null;
    const month = +m[1] - 1, year = 2000 + +m[2];
    return { title: m[3].trim(), link: c.link, date: new Date(Date.UTC(year, month, 1)).toISOString(), when: 'month', key: year * 12 + month };
  }).filter((c) => c && c.key >= thisMonth && !seen.has(c.title) && seen.add(c.title));
  if (!items.length) throw new Error('no events found');
  return items.sort((a, b) => a.key - b.key).slice(0, 5).map(({ key, ...c }) => c);
}

// Eskişehir Technical University sites (university and department) share one
// page layout: each item is an <a class="estu-announcement-item ..."> with a
// <time datetime="YYYY-MM-DD"> and the title in <strong>.
const dec = (s) => ent(s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)));
async function estuItems(base, paths) {
  const all = [];
  for (const p of paths) {
    const html = await getText(base + p);
    for (const m of html.matchAll(/<a class="estu-announcement-item[^"]*" href="([^"]+)">\s*<time datetime="([\d-]+)">[\s\S]*?<span class="estu-announcement-item__body">\s*<strong>([\s\S]*?)<\/strong>/g)) {
      all.push({ title: dec(m[3]), link: new URL(m[1], base).href, date: new Date(m[2] + 'T12:00:00Z').toISOString() });
    }
  }
  const seen = new Set();
  const items = all.filter((i) => !seen.has(i.link) && seen.add(i.link)).sort((a, b) => b.date.localeCompare(a.date));
  if (!items.length) throw new Error('no items found');
  return items.slice(0, 5);
}

const sources = {};
for (const src of site.newsSources) {
  try {
    if (src.type === 'estu') {
      sources[src.id] = await estuItems(src.home, src.paths);
      console.log(`${src.id}: ${sources[src.id].length} items`);
      continue;
    }
    if (src.type === 'ecers-news' || src.type === 'ecers-events') {
      sources[src.id] = src.type === 'ecers-news' ? await ecersNews() : await ecersEvents();
      console.log(`${src.id}: ${sources[src.id].length} items`);
      continue;
    }
    const res = await fetch(src.url, { headers: { 'user-agent': 'suvaciresearch.com news bot' }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = parser.parse(await res.text());
    const items = [xml?.rss?.channel?.item ?? xml?.feed?.entry ?? []].flat();
    sources[src.id] = items.slice(0, 5).map((it) => ({
      title: strip(text(it.title)),
      link: typeof it.link === 'object' ? it.link['@_href'] ?? text(it.link) : text(it.link),
      date: new Date(text(it.pubDate) || text(it.updated) || text(it.published) || Date.now()).toISOString(),
    })).filter((i) => i.title && i.link);
    console.log(`${src.id}: ${sources[src.id].length} items`);
  } catch (e) {
    console.warn(`${src.id}: failed (${e.message}), keeping previous items`);
    sources[src.id] = previous[src.id] ?? [];
  }
}
await writeFile(outFile, JSON.stringify({ updated: new Date().toISOString(), sources }, null, 1));
