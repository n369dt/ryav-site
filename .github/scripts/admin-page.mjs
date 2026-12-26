#!/usr/bin/env node
// Encrypt an engineering page into the Admin tab. Needs no password.
//   node .github/scripts/admin-page.mjs add <file> --title "..." [--section "..."] [--desc "..."] [--id <existing id, to update>]
//   node .github/scripts/admin-page.mjs remove <id>
// Keep originals OUTSIDE this repo: it is public. "add" prints the id; note it to update that page later.
import {readFile, writeFile, rm} from 'node:fs/promises';
import {basename, extname, resolve, sep} from 'node:path';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url)), dir = root + 'admin/pages/';
const die = m => { console.error(m); process.exit(1); };
const {seal} = await import('data:text/javascript;base64,' + (await readFile(root + 'admin/assets/vault.js')).toString('base64'));
const [cmd, arg, ...rest] = process.argv.slice(2), o = {};
for (let i = 0; i < rest.length; i += 2) o[rest[i].replace(/^--/, '')] = rest[i + 1];
const ids = JSON.parse(await readFile(dir + 'index.json', 'utf8'));
const save = l => writeFile(dir + 'index.json', JSON.stringify(l) + '\n');
const okId = i => /^[0-9a-f]{16}$/.test(i) && ids.includes(i) || die('No page with id ' + i);
if (cmd === 'remove') {
  okId(arg); await save(ids.filter(i => i !== arg));
  await rm(dir + arg + '.json', {force: true}); await rm(dir + arg + '.bin', {force: true}); console.log('Removed', arg);
} else if (cmd === 'add' && arg && o.title) {
  if (resolve(arg).startsWith(resolve(root) + sep)) die('Refusing: the original is inside the public repo. Move it out first.');
  if (o.id) okId(o.id);
  const vault = JSON.parse(await readFile(root + 'admin/vault.json', 'utf8').catch(() => die('No admin/vault.json yet: the password has not been set up.')));
  const body = await readFile(arg), ext = extname(arg).toLowerCase();
  if (body.length > 95e6) die('Too big: GitHub refuses files over 100 MB.');
  const type = {'.html': 'text/html;charset=utf-8', '.htm': 'text/html;charset=utf-8', '.txt': 'text/plain;charset=utf-8', '.md': 'text/plain;charset=utf-8', '.csv': 'text/plain;charset=utf-8', '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml'}[ext] || 'application/octet-stream';
  if (type.startsWith('text/html')) {
    const rel = [...body.toString().matchAll(/<(?:script|link|img|iframe|source|video|audio)\b[^>]*?\s(?:src|href)=["'](?!data:|https?:|\/\/|#|blob:)([^"']+)/gi)].map(m => m[1]);
    if (rel.length) die('Page must be one self-contained file. It still loads: ' + [...new Set(rel)].slice(0, 8).join(', '));
  }
  const id = o.id || randomBytes(8).toString('hex');
  const s = await seal(vault.pub, id, {title: o.title, section: o.section || 'Engineering', desc: o.desc || '', file: basename(arg), type, updated: new Date().toISOString().slice(0, 10)}, body);
  await writeFile(dir + id + '.json', JSON.stringify(s.head) + '\n'); await writeFile(dir + id + '.bin', s.body);
  if (!o.id) await save([...ids, id]);
  console.log(id);
} else die('Usage: add <file> --title "..." [--section] [--desc] [--id] | remove <id>');
