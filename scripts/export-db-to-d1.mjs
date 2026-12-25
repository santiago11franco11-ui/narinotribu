// Exports your local data/tribu-db.json into a ready-to-import Cloudflare D1 SQL file.
// Usage: node scripts/export-db-to-d1.mjs
// Then import in Cloudflare Dashboard (D1 -> Console) or run:
//   npx wrangler d1 execute narinotribu-db --remote --file=cloudflare/seed-from-local.sql

import fs from 'node:fs';
import path from 'node:path';

const dbPath = path.resolve(process.cwd(), 'data', 'tribu-db.json');
const outPath = path.resolve(process.cwd(), 'cloudflare', 'seed-from-local.sql');

if (!fs.existsSync(dbPath)) {
  console.error('No se encontró data/tribu-db.json');
  process.exit(1);
}

const raw = fs.readFileSync(dbPath, 'utf8');
const parsed = JSON.parse(raw);
const compact = JSON.stringify(parsed);
const escaped = compact.replace(/'/g, "''");
const now = Date.now();

const sql = [
  '-- Generated from data/tribu-db.json',
  'CREATE TABLE IF NOT EXISTS tribu_state (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL);',
  `INSERT INTO tribu_state (id, payload, updated_at) VALUES ('main', '${escaped}', ${now}) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at;`,
  '',
].join('\n');

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, sql, 'utf8');
console.log(
  `Exportado ${outPath} (${(parsed.users || []).length} usuarios, ${(parsed.adminAccounts || []).length} cuentas admin, ${(parsed.expeditions || []).length} expediciones, ${(parsed.reservations || []).length} reservas).`
);
