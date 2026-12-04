#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const HOSTS_DIR = path.join(REPO_ROOT, 'data', 'hosts');
const DOCS_DATA_DIR = path.join(REPO_ROOT, 'docs', 'data');

export function buildAllData() {
  fs.mkdirSync(DOCS_DATA_DIR, { recursive: true });
  const hostFiles = fs.existsSync(HOSTS_DIR)
    ? fs.readdirSync(HOSTS_DIR).filter((f) => f.endsWith('.json')).sort()
    : [];

  const hosts = [];
  const hostMeta = {};
  const sourcesSet = new Set();
  const modelsSet = new Set();
  const records = [];

  for (const file of hostFiles) {
    const full = path.join(HOSTS_DIR, file);
    let data;
    try {
      data = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch (err) {
      console.warn(`[warn] Skipping invalid JSON ${file}: ${err.message}`);
      continue;
    }
    const host = data.host || path.basename(file, '.json');
    hosts.push(host);
    hostMeta[host] = {
      os: data.os || 'unknown',
      updated_at: data.updated_at || null,
      record_count: (data.records || []).length,
    };

    for (const r of data.records || []) {
      sourcesSet.add(r.source);
      modelsSet.add(r.model);
      records.push({
        date: r.date,
        host,
        source: r.source,
        model: r.model,
        calls: r.calls || 0,
        uncached_input: r.uncached_input || 0,
        cache_read: r.cache_read || 0,
        cache_write: r.cache_write || 0,
        output: r.output || 0,
        reasoning: r.reasoning || 0,
        total: r.total || 0,
      });
    }
  }

  records.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.host.localeCompare(b.host) ||
      a.source.localeCompare(b.source) ||
      a.model.localeCompare(b.model)
  );

  const combined = {
    generated_at: new Date().toISOString(),
    hosts: [...new Set(hosts)].sort(),
    sources: [...sourcesSet].sort(),
    models: [...modelsSet].sort(),
    host_meta: hostMeta,
    records,
  };

  const jsonPath = path.join(DOCS_DATA_DIR, 'all.json');
  const jsPath = path.join(DOCS_DATA_DIR, 'all.js');

  const jsonStr = JSON.stringify(combined, null, 2) + '\n';
  fs.writeFileSync(jsonPath, jsonStr);
  fs.writeFileSync(jsPath, `window.__AI_TOKEN_DATA__ = ${JSON.stringify(combined)};\n`);

  console.log(`\n=== Built Dashboard Dataset ===`);
  console.log(`Hosts (${combined.hosts.length}): ${combined.hosts.join(', ') || 'none'}`);
  console.log(`Total aggregated rows: ${records.length}`);
  console.log(`Output: ${jsonPath} & ${jsPath}`);

  return combined;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildAllData();
}
