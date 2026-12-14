#!/usr/bin/env node
/**
 * Database helper: apply migrations and load the seed into D1 through the `cf` CLI.
 *
 * Usage:
 *   node scripts/db.mjs migrate [--remote]
 *   node scripts/db.mjs seed    [--remote]
 *   node scripts/db.mjs sql "SELECT COUNT(*) FROM movies" [--remote]
 *
 * Default target is the local simulator (.cloudflare/state). The database id is read
 * from cloudflare.config.ts so there is one source of truth. Output: JSON on stdout.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildSql, validate } from './build-seed.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [cmd, ...rest] = process.argv.slice(2);
const remote = rest.includes('--remote');
const id = /bindings\.d1\(\{[^}]*?id:\s*"([0-9a-f-]{36})"/s.exec(readFileSync(join(root, 'cloudflare.config.ts'), 'utf8'))?.[1];
if (!id) { console.error(JSON.stringify({ ok: false, error: 'D1 id not found in cloudflare.config.ts' })); process.exit(1); }
if (remote && id === '11111111-1111-4111-8111-111111111111') { console.error(JSON.stringify({ ok: false, error: 'Set the real D1 database id in cloudflare.config.ts before using --remote' })); process.exit(1); }

const cf = (args) => execFileSync('npx', ['cf', ...args, ...(remote ? [] : ['--local'])], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

try {
  if (cmd === 'migrate') {
    cf(['d1', 'migrations', 'apply', id, '--dir', 'db/migrations']);
    console.log(JSON.stringify({ ok: true, action: 'migrate', target: remote ? 'remote' : 'local' }));
  } else if (cmd === 'seed') {
    const errors = validate();
    if (errors.length) throw new Error('seed validation failed: ' + errors.join('; '));
    const statements = buildSql().split('\n').filter((l) => l.startsWith('INSERT'));
    const size = 40;
    for (let i = 0; i < statements.length; i += size) cf(['d1', 'raw', id, '--sql', statements.slice(i, i + size).join('\n')]);
    console.log(JSON.stringify({ ok: true, action: 'seed', statements: statements.length, target: remote ? 'remote' : 'local' }));
  } else if (cmd === 'sql') {
    process.stdout.write(cf(['d1', 'raw', id, '--sql', rest.find((a) => !a.startsWith('--'))]));
  } else {
    console.error('Usage: node scripts/db.mjs <migrate|seed|sql "..."> [--remote]');
    process.exit(2);
  }
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: String(err.stderr || err.message).slice(0, 2000) }));
  process.exit(1);
}
