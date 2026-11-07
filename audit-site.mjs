import { readdir, readFile, stat } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';

const root = resolve('dist');
const origin = 'https://www.klirolabs.com';
const errors = [];
const warnings = [];
async function files(dir) {
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    result.push(...entry.isDirectory() ? await files(path) : [path]);
  }
  return result;
}
const allFiles = await files(root);
const pages = allFiles.filter(path => path.endsWith('.html'));
const pageUrls = new Set();
for (const file of pages) {
  const path = '/' + file.slice(root.length + 1).replaceAll('\\', '/').replace(/index\.html$/, '');
  pageUrls.add(path);
  const html = await readFile(file, 'utf8');
  const label = path;
  const find = re => html.match(re)?.[1];
  const title = find(/<title>([^<]*)<\/title>/i);
  const desc = find(/<meta name="description" content="([^"]*)"/i);
  const canonical = find(/<link rel="canonical" href="([^"]*)"/i);
  const h1s = [...html.matchAll(/<h1(?:\s[^>]*)?>/gi)];
  if (!title || title.length < 20 || title.length > 75) warnings.push(`${label}: title length ${title?.length ?? 0}`);
  if (!desc || desc.length < 70 || desc.length > 170) warnings.push(`${label}: description length ${desc?.length ?? 0}`);
  if (canonical !== origin + path) errors.push(`${label}: canonical ${canonical}`);
  if (h1s.length !== 1) errors.push(`${label}: ${h1s.length} H1 tags`);
  if (/<meta[^>]+(?:noindex|nofollow)/i.test(html)) errors.push(`${label}: noindex/nofollow`);
  for (const [, href] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (!href.startsWith('/') || href.startsWith('/_vercel/')) continue;
    const [target, fragment] = href.split('#');
    const clean = target.split('?')[0];
    if (clean && !await stat(join(root, clean.endsWith('/') ? clean + 'index.html' : clean.slice(1))).catch(() => null)) errors.push(`${label}: missing ${href}`);
    if (fragment && (!clean || clean === path) && !html.includes(`id="${fragment}"`)) warnings.push(`${label}: missing anchor #${fragment}`);
  }
  for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)) {
    try { JSON.parse(json); } catch { errors.push(`${label}: invalid JSON-LD`); }
  }
}
const sitemap = await readFile(join(root, 'sitemap.xml'), 'utf8');
const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
for (const path of pageUrls) if (!sitemapUrls.includes(origin + path)) errors.push(`${path}: missing from sitemap`);
for (const url of sitemapUrls) if (!pageUrls.has(url.slice(origin.length))) errors.push(`${url}: sitemap target missing`);
const robots = await readFile(join(root, 'robots.txt'), 'utf8');
if (!robots.includes(`Sitemap: ${origin}/sitemap.xml`)) errors.push('robots sitemap mismatch');
console.log(`${pages.length} HTML pages, ${sitemapUrls.length} sitemap URLs, ${errors.length} errors, ${warnings.length} warnings`);
for (const item of errors) console.error('ERROR', item);
for (const item of warnings) console.warn('WARN', item);
if (errors.length) process.exitCode = 1;
