// Writes src/storeschema.js from schema.sql: the tables each pilot store's own database starts with.
// Run after changing schema.sql:  node scripts/build_storeschema.mjs
import fs from 'fs';
const sql = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8')
  .replace(/--.*$/gm, '').replace(/\n\s*\n+/g, '\n').trim();
fs.writeFileSync(new URL('../src/storeschema.js', import.meta.url),
  `// Generated from schema.sql by scripts/build_storeschema.mjs. Do not edit by hand.\n` +
  `// Each pilot store's own database (a Durable Object, see storedata.js) is created with these tables.\n` +
  `export const STORE_SCHEMA = ${JSON.stringify(sql)};\n` +
  `// Pilot store sales amounts are stored before tax.\n` +
  `export const STORE_DEFAULTS = { sales_tax_in_amounts: '0' };\n`);
console.log('src/storeschema.js written,', sql.length, 'chars');
