#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAllData } from './build-all.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const IMPORTS_DIR = path.join(REPO_ROOT, 'data', 'imports');
const DEEPSEEK_JSON = path.join(IMPORTS_DIR, 'deepseek.json');

function collectCsvFiles(inputs) {
  const amountFiles = [];
  const costFiles = [];

  function scanTarget(target) {
    if (!fs.existsSync(target)) {
      console.warn(`[warn] Path does not exist: ${target}`);
      return;
    }
    const st = fs.statSync(target);
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(target)) {
        scanTarget(path.join(target, name));
      }
    } else if (st.isFile() && target.endsWith('.csv')) {
      const base = path.basename(target);
      if (base.startsWith('amount-')) amountFiles.push(target);
      else if (base.startsWith('cost-')) costFiles.push(target);
    }
  }

  for (const inp of inputs) scanTarget(path.resolve(inp));
  return { amountFiles: amountFiles.sort(), costFiles: costFiles.sort() };
}

function parseSimpleCsv(filePath) {
  const content = fs.readFileSync(filePath, 'utf8').trim();
  if (!content) return [];
  const lines = content.split(/\r?\n/);
  const headers = lines[0].split(',').map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split(',');
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = (cols[j] ?? '').trim();
    }
    rows.push(obj);
  }
  return rows;
}

export function importDeepSeek(inputPaths, opts = { build: true }) {
  const { amountFiles, costFiles } = collectCsvFiles(inputPaths);
  if (amountFiles.length === 0) {
    throw new Error('No DeepSeek amount-*.csv files found in the given paths.');
  }

  // Group newly imported CSVs by date -> model
  // Every date touched by the imported CSVs will cleanly replace that date's records (idempotent re-import)
  const importedDates = new Set();
  const newDayModel = new Map();

  for (const af of amountFiles) {
    const rows = parseSimpleCsv(af);
    for (const r of rows) {
      const date = (r.start_time_iso || '').slice(0, 10);
      const model = r.model || '';
      const type = r.type || '';
      const amount = Number(r.amount) || 0;

      // Skip non-model rows such as server-tool-search function_call items
      if (!date || !model || type === 'function_call') continue;

      importedDates.add(date);
      const key = `${date}\t${model}`;
      if (!newDayModel.has(key)) {
        newDayModel.set(key, {
          date,
          source: 'deepseek',
          model,
          calls: 0,
          uncached_input: 0,
          cache_read: 0,
          cache_write: 0,
          output: 0,
          reasoning: 0,
          total: 0,
          cost_cny: 0,
        });
      }
      const rec = newDayModel.get(key);
      if (type === 'request_count') {
        rec.calls += amount;
      } else if (type === 'input_cache_miss_tokens') {
        rec.uncached_input += amount;
      } else if (type === 'input_cache_hit_tokens') {
        rec.cache_read += amount;
      } else if (type === 'output_tokens') {
        rec.output += amount;
      } else if (type === 'reasoning_tokens') {
        rec.reasoning += amount;
      }
    }
  }

  for (const cf of costFiles) {
    const rows = parseSimpleCsv(cf);
    for (const r of rows) {
      const date = (r.start_time_iso || '').slice(0, 10);
      const model = r.model || '';
      const cost = Number(r.cost) || 0;
      if (!date || !model || !importedDates.has(date)) continue;
      const key = `${date}\t${model}`;
      if (newDayModel.has(key)) {
        newDayModel.get(key).cost_cny = Number((newDayModel.get(key).cost_cny + cost).toFixed(6));
      }
    }
  }

  for (const rec of newDayModel.values()) {
    rec.total = rec.uncached_input + rec.cache_read + rec.cache_write + rec.output;
  }

  // Merge with existing data/imports/deepseek.json (keep dates not in importedDates, replace dates in importedDates)
  let existingRecords = [];
  if (fs.existsSync(DEEPSEEK_JSON)) {
    try {
      const old = JSON.parse(fs.readFileSync(DEEPSEEK_JSON, 'utf8'));
      existingRecords = (old.records || []).filter((r) => !importedDates.has(r.date));
    } catch {}
  }

  const finalRecords = [...existingRecords, ...newDayModel.values()].filter((r) => r.total > 0 || r.calls > 0);
  finalRecords.sort((a, b) => a.date.localeCompare(b.date) || a.model.localeCompare(b.model));

  const payload = {
    host: 'DeepSeek-API',
    os: 'cloud',
    updated_at: new Date().toISOString(),
    records: finalRecords,
  };

  fs.mkdirSync(IMPORTS_DIR, { recursive: true });
  fs.writeFileSync(DEEPSEEK_JSON, JSON.stringify(payload, null, 2) + '\n');

  let totalTokens = 0;
  let totalCalls = 0;
  let totalCost = 0;
  const allDates = new Set();
  const byModel = {};

  for (const r of finalRecords) {
    allDates.add(r.date);
    totalTokens += r.total;
    totalCalls += r.calls;
    totalCost += r.cost_cny || 0;
    byModel[r.model] = (byModel[r.model] || 0) + r.total;
  }

  console.log(`\n=== Imported DeepSeek Usage (${amountFiles.length} amount CSVs, ${costFiles.length} cost CSVs) ===`);
  console.log(`Active days: ${allDates.size} | Daily-model rows: ${finalRecords.length} | Calls: ${totalCalls.toLocaleString()}`);
  console.log(`Total Tokens: ${totalTokens.toLocaleString()} | Total Cost: ¥${totalCost.toFixed(2)} CNY`);
  for (const [m, t] of Object.entries(byModel).sort((a, b) => b[1] - a[1])) {
    console.log(`  - ${m.padEnd(30)} ${t.toLocaleString()} tokens`);
  }
  console.log(`Saved sanitized file: ${DEEPSEEK_JSON} (all user_id & api_key fields stripped)`);

  if (opts.build) {
    buildAllData();
  }

  return payload;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Usage: node scripts/import-deepseek.mjs <usage_data_dir_or_csv> [...]');
    process.exit(1);
  }
  importDeepSeek(args, { build: true });
}
