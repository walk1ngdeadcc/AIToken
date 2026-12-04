#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const HOSTS_DIR = path.join(REPO_ROOT, 'data', 'hosts');
const DEEPSEEK_IMPORT_PATH = path.join(REPO_ROOT, 'data', 'imports', 'deepseek.json');
const LOCAL_STATE_DIR = path.join(os.homedir(), '.ai-token-tracker');
const CONFIG_PATH = path.join(LOCAL_STATE_DIR, 'config.json');

function parseArgs(argv) {
  const opts = { host: null, rebuild: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--host' && argv[i + 1]) {
      opts.host = argv[++i];
    } else if (a.startsWith('--host=')) {
      opts.host = a.slice('--host='.length);
    } else if (a === '--rebuild') {
      opts.rebuild = true;
    } else if (a === '--dry-run') {
      opts.dryRun = true;
    }
  }
  return opts;
}

function sanitizeHost(name) {
  return String(name || '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
    .replace(/\s+/g, '-');
}

function resolveHost(cliHost) {
  fs.mkdirSync(LOCAL_STATE_DIR, { recursive: true });
  let cfg = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    } catch {}
  }
  if (cliHost) {
    const clean = sanitizeHost(cliHost);
    if (!clean) throw new Error('Invalid --host value');
    cfg.host = clean;
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + '\n');
    return clean;
  }
  if (cfg.host) return sanitizeHost(cfg.host);

  const fallback = sanitizeHost(os.hostname().split('.')[0] || 'unknown-host');
  cfg.host = fallback;
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + '\n');
  console.log(`[info] Initialized host name to "${fallback}" (use --host <Name> to customize).`);
  return fallback;
}

function toLocalDate(ts) {
  if (!ts) return null;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatLocalISO(d = new Date()) {
  const pad = (n) => String(Math.trunc(Math.abs(n))).padStart(2, '0');
  const tzOffset = -d.getTimezoneOffset();
  const sign = tzOffset >= 0 ? '+' : '-';
  const hh = pad(tzOffset / 60);
  const mm = pad(tzOffset % 60);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${hh}:${mm}`
  );
}

function addBucket(buckets, date, source, model, calls, uncached, cacheRead, cacheWrite, output, reasoning) {
  if (!date || !model) return;
  if ((source === 'claude' || source === 'codex') && /^deepseek/i.test(model) && fs.existsSync(DEEPSEEK_IMPORT_PATH)) {
    return;
  }
  const total = uncached + cacheRead + cacheWrite + output;
  if (total <= 0 && calls <= 0) return;
  const key = `${date}\t${source}\t${model}`;
  if (!buckets[key]) {
    buckets[key] = [0, 0, 0, 0, 0, 0, 0];
  }
  const b = buckets[key];
  b[0] += calls;
  b[1] += uncached;
  b[2] += cacheRead;
  b[3] += cacheWrite;
  b[4] += output;
  b[5] += reasoning;
  b[6] += total;
}

function walkFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'EPERM' || err.code === 'EACCES') {
      throw new Error(`Permission denied reading "${dir}". Please run outside sandbox so local logs can be scanned.`);
    }
    return out;
  }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkFiles(full, predicate, out);
    } else if (ent.isFile() && predicate(ent.name, full)) {
      out.push(full);
    }
  }
  return out;
}

let zstdWarned = false;
function readJsonlText(filePath) {
  if (!filePath.endsWith('.zst')) {
    return fs.readFileSync(filePath, 'utf8');
  }
  const compressed = fs.readFileSync(filePath);
  if (typeof zlib.zstdDecompressSync === 'function') {
    return zlib.zstdDecompressSync(compressed).toString('utf8');
  }
  try {
    return execFileSync('zstd', ['-dc', filePath], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  } catch {}
  try {
    return execFileSync(
      'python3',
      [
        '-c',
        'import sys, zstandard; sys.stdout.buffer.write(zstandard.ZstdDecompressor().stream_reader(open(sys.argv[1],"rb")).read())',
        filePath,
      ],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }
    );
  } catch {}
  if (!zstdWarned) {
    zstdWarned = true;
    console.warn('[warn] Cannot decompress .jsonl.zst: upgrade to Node.js >= 22.15 or install zstd.');
  }
  return '';
}

function parseAntigravityFile(filePath) {
  const buckets = {};
  const raw = fs.readFileSync(filePath, 'utf8');
  const byStep = new Map();
  let anonIdx = 0;

  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof obj.input_tokens !== 'number' && typeof obj.output_tokens !== 'number') continue;
    const key = obj.step_index !== undefined ? `s:${obj.step_index}` : `a:${anonIdx++}`;
    byStep.set(key, obj);
  }

  for (const obj of byStep.values()) {
    const date = toLocalDate(obj.created_at || obj.timestamp);
    const model = obj.model || 'antigravity-unknown';
    const uncached = Math.max(0, Number(obj.input_tokens) || 0);
    const cacheRead = Math.max(0, Number(obj.cache_read_tokens) || 0);
    const cacheWrite = Math.max(0, Number(obj.cache_write_tokens) || 0);
    const output = Math.max(0, Number(obj.output_tokens) || 0);
    const reasoning = Math.max(0, Number(obj.reasoning_tokens) || 0);
    addBucket(buckets, date, 'antigravity', model, 1, uncached, cacheRead, cacheWrite, output, reasoning);
  }
  return buckets;
}

function parseCodexFile(filePath) {
  const buckets = {};
  const raw = readJsonlText(filePath);
  if (!raw) return buckets;

  const lines = [];
  const turnModels = new Map();
  let fallbackModel = 'codex-unknown';

  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      lines.push(obj);
      if (obj.type === 'turn_context' && obj.payload?.model) {
        fallbackModel = obj.payload.model;
        if (obj.payload.turn_id) turnModels.set(obj.payload.turn_id, obj.payload.model);
      } else if (obj.type === 'session_meta' && obj.payload?.model) {
        fallbackModel = obj.payload.model;
      }
    } catch {}
  }

  const turs = lines.filter((x) => x.type === 'token_usage_record');
  if (turs.length > 0) {
    const seenResp = new Set();
    for (const x of turs) {
      const p = x.payload || {};
      if (p.response_id) {
        if (seenResp.has(p.response_id)) continue;
        seenResp.add(p.response_id);
      }
      const model = turnModels.get(p.turn_id) || fallbackModel;
      const u = p.usage || {};
      const inp = Math.max(0, Number(u.input_tokens) || 0);
      const cacheRead = Math.max(0, Number(u.cached_input_tokens) || 0);
      const cacheWrite = Math.max(0, Number(u.cache_write_input_tokens) || 0);
      const uncached = Math.max(0, inp - cacheRead);
      const output = Math.max(0, Number(u.output_tokens) || 0);
      const reasoning = Math.max(0, Number(u.reasoning_output_tokens) || 0);
      const date = toLocalDate(x.timestamp || p.timestamp);
      addBucket(buckets, date, 'codex', model, 1, uncached, cacheRead, cacheWrite, output, reasoning);
    }
  } else {
    let curModel = fallbackModel;
    let prevTotal = 0;
    for (const x of lines) {
      if (x.type === 'turn_context' && x.payload?.model) {
        curModel = x.payload.model;
      } else if (x.type === 'event_msg' && x.payload?.type === 'token_count') {
        const info = x.payload.info || {};
        const totU = info.total_token_usage || {};
        const lastU = info.last_token_usage || {};
        const totVal = Number(totU.total_tokens) || 0;
        if (totVal <= prevTotal) continue;
        prevTotal = totVal;

        const inp = Math.max(0, Number(lastU.input_tokens) || 0);
        const cacheRead = Math.max(0, Number(lastU.cached_input_tokens) || 0);
        const cacheWrite = Math.max(0, Number(lastU.cache_write_input_tokens) || 0);
        const uncached = Math.max(0, inp - cacheRead);
        const output = Math.max(0, Number(lastU.output_tokens) || 0);
        const reasoning = Math.max(0, Number(lastU.reasoning_output_tokens) || 0);
        const date = toLocalDate(x.timestamp);
        addBucket(buckets, date, 'codex', curModel, 1, uncached, cacheRead, cacheWrite, output, reasoning);
      }
    }
  }
  return buckets;
}

function parseClaudeFile(filePath) {
  const buckets = {};
  const raw = fs.readFileSync(filePath, 'utf8');
  const byMsgId = new Map();
  let anonIdx = 0;

  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    const msg = obj.message || obj;
    const usage = msg?.usage;
    if (!usage || typeof usage !== 'object') continue;
    const model = msg.model || obj.model || 'claude-unknown';
    if (model === '<synthetic>') continue;

    const uncached = Math.max(0, Number(usage.input_tokens) || 0);
    const cacheRead = Math.max(0, Number(usage.cache_read_input_tokens) || 0);
    const cacheWrite = Math.max(0, Number(usage.cache_creation_input_tokens) || 0);
    const output = Math.max(0, Number(usage.output_tokens) || 0);
    if (uncached + cacheRead + cacheWrite + output <= 0) continue;

    const id = msg.id || obj.requestId || `anon:${anonIdx++}`;
    const prev = byMsgId.get(id);
    if (!prev || output >= prev.output) {
      byMsgId.set(id, {
        date: toLocalDate(obj.timestamp || msg.created_at),
        model,
        uncached: prev ? Math.max(prev.uncached, uncached) : uncached,
        cacheRead: prev ? Math.max(prev.cacheRead, cacheRead) : cacheRead,
        cacheWrite: prev ? Math.max(prev.cacheWrite, cacheWrite) : cacheWrite,
        output,
      });
    }
  }

  for (const item of byMsgId.values()) {
    addBucket(buckets, item.date, 'claude', item.model, 1, item.uncached, item.cacheRead, item.cacheWrite, item.output, 0);
  }
  return buckets;
}

function discoverSources() {
  const home = os.homedir();
  const tasks = [];

  // 1. Antigravity (App / IDE / CLI)
  const agyVariants = [
    ['agy', path.join(home, '.gemini', 'antigravity', 'brain')],
    ['agy-ide', path.join(home, '.gemini', 'antigravity-ide', 'brain')],
    ['agy-cli', path.join(home, '.gemini', 'antigravity-cli', 'brain')],
  ];
  for (const [variant, brainDir] of agyVariants) {
    if (!fs.existsSync(brainDir)) continue;
    let convDirs;
    try {
      convDirs = fs.readdirSync(brainDir, { withFileTypes: true });
    } catch (err) {
      if (err.code === 'EPERM' || err.code === 'EACCES') {
        throw new Error(`Permission denied reading "${brainDir}". Please run outside sandbox so Antigravity logs can be scanned.`);
      }
      continue;
    }
    for (const ent of convDirs) {
      if (!ent.isDirectory()) continue;
      const tf = path.join(brainDir, ent.name, '.system_generated', 'logs', 'transcript.jsonl');
      if (fs.existsSync(tf)) {
        tasks.push({ key: `${variant}:${ent.name}`, path: tf, parser: parseAntigravityFile });
      }
    }
  }

  // 2. Codex (sessions + archived_sessions, .jsonl & .jsonl.zst)
  const codexHome = process.env.CODEX_HOME || path.join(home, '.codex');
  const codexFiles = [
    ...walkFiles(path.join(codexHome, 'sessions'), (name) => name.endsWith('.jsonl') || name.endsWith('.jsonl.zst')),
    ...walkFiles(path.join(codexHome, 'archived_sessions'), (name) => name.endsWith('.jsonl') || name.endsWith('.jsonl.zst')),
  ];
  // Prefer newer file if somehow both .jsonl and .jsonl.zst exist for the same stem
  const codexByStem = new Map();
  for (const fp of codexFiles) {
    const stem = path.basename(fp).replace(/\.jsonl(\.zst)?$/, '');
    const st = fs.statSync(fp);
    const prev = codexByStem.get(stem);
    if (!prev || st.mtimeMs >= prev.mtimeMs) {
      codexByStem.set(stem, { fp, mtimeMs: st.mtimeMs });
    }
  }
  for (const [stem, info] of codexByStem.entries()) {
    tasks.push({ key: `codex:${stem}`, path: info.fp, parser: parseCodexFile });
  }

  // 3. Claude Code (~/.claude/projects & ~/.config/claude/projects & CLAUDE_CONFIG_DIR)
  const claudeRoots = new Set([
    path.join(home, '.claude', 'projects'),
    path.join(home, '.config', 'claude', 'projects'),
  ]);
  if (process.env.CLAUDE_CONFIG_DIR) {
    for (const customDir of process.env.CLAUDE_CONFIG_DIR.split(path.delimiter)) {
      if (customDir.trim()) claudeRoots.add(path.join(customDir.trim(), 'projects'));
    }
  }
  for (const root of claudeRoots) {
    if (!fs.existsSync(root)) continue;
    const cfiles = walkFiles(root, (name) => name.endsWith('.jsonl'));
    for (const fp of cfiles) {
      const rel = path.relative(root, fp).replace(/\\/g, '/').replace(/\.jsonl$/, '');
      tasks.push({ key: `claude:${rel}`, path: fp, parser: parseClaudeFile });
    }
  }

  return tasks;
}

export function collectLocalUsage(rawOpts = {}) {
  const host = resolveHost(rawOpts.host);
  const ledgerPath = path.join(LOCAL_STATE_DIR, `ledger-${host}.json`);
  const hadLedger = fs.existsSync(ledgerPath);

  let ledger = { version: 1, host, sessions: {} };
  if (hadLedger) {
    try {
      const parsed = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
      if (parsed && typeof parsed.sessions === 'object') ledger = parsed;
    } catch {}
  }

  const tasks = discoverSources();
  let parsedCount = 0;
  let cachedCount = 0;

  for (const task of tasks) {
    const st = fs.statSync(task.path);
    const prev = ledger.sessions[task.key];
    if (!rawOpts.rebuild && prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size) {
      cachedCount++;
      continue;
    }
    const buckets = task.parser(task.path);
    ledger.sessions[task.key] = {
      mtimeMs: st.mtimeMs,
      size: st.size,
      buckets,
    };
    parsedCount++;
  }

  // Aggregate across all known sessions in the local ledger (preserving pruned sessions)
  const merged = new Map();
  for (const sess of Object.values(ledger.sessions)) {
    for (const [bKey, vals] of Object.entries(sess.buckets || {})) {
      const cur = merged.get(bKey) || [0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i < 7; i++) cur[i] += vals[i] || 0;
      merged.set(bKey, cur);
    }
  }

  // If ledger did not exist before (e.g. OS reinstall + git clone), preserve any older records from existing host file
  const hostFilePath = path.join(HOSTS_DIR, `${host}.json`);
  if (!hadLedger && fs.existsSync(hostFilePath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(hostFilePath, 'utf8'));
      for (const r of existing.records || []) {
        const bKey = `${r.date}\t${r.source}\t${r.model}`;
        const cur = merged.get(bKey);
        const oldVals = [
          r.calls || 0,
          r.uncached_input || 0,
          r.cache_read || 0,
          r.cache_write || 0,
          r.output || 0,
          r.reasoning || 0,
          r.total || 0,
        ];
        if (!cur) {
          merged.set(bKey, oldVals);
        } else {
          for (let i = 0; i < 7; i++) cur[i] = Math.max(cur[i], oldVals[i]);
        }
      }
    } catch {}
  }

  const records = [];
  for (const [bKey, vals] of merged.entries()) {
    const [date, source, model] = bKey.split('\t');
    records.push({
      date,
      source,
      model,
      calls: vals[0],
      uncached_input: vals[1],
      cache_read: vals[2],
      cache_write: vals[3],
      output: vals[4],
      reasoning: vals[5],
      total: vals[6],
    });
  }

  records.sort((a, b) => a.date.localeCompare(b.date) || a.source.localeCompare(b.source) || a.model.localeCompare(b.model));

  const payload = {
    host,
    os: process.platform,
    updated_at: formatLocalISO(),
    records,
  };

  if (!rawOpts.dryRun) {
    fs.mkdirSync(HOSTS_DIR, { recursive: true });
    fs.writeFileSync(ledgerPath, JSON.stringify(ledger) + '\n');
    fs.writeFileSync(hostFilePath, JSON.stringify(payload, null, 2) + '\n');
  }

  // Print concise summary
  const bySource = {};
  const dates = new Set();
  let grandTotal = 0;
  for (const r of records) {
    dates.add(r.date);
    grandTotal += r.total;
    if (!bySource[r.source]) bySource[r.source] = { calls: 0, uncached: 0, cacheRead: 0, output: 0, total: 0 };
    bySource[r.source].calls += r.calls;
    bySource[r.source].uncached += r.uncached_input + r.cache_write;
    bySource[r.source].cacheRead += r.cache_read;
    bySource[r.source].output += r.output;
    bySource[r.source].total += r.total;
  }

  console.log(`\n=== Collected Token Usage for [${host}] ===`);
  console.log(`Sessions scanned: ${tasks.length} (${parsedCount} parsed, ${cachedCount} unchanged cached, ${Object.keys(ledger.sessions).length} in ledger)`);
  console.log(`Active days: ${dates.size} | Daily-model rows: ${records.length} | Grand Total: ${grandTotal.toLocaleString()} tokens`);
  for (const [src, s] of Object.entries(bySource)) {
    console.log(
      `  - ${src.padEnd(12)} calls=${String(s.calls).padStart(5)} | uncached_in=${s.uncached.toLocaleString().padStart(11)} | cache_read=${s.cacheRead.toLocaleString().padStart(13)} | out=${s.output.toLocaleString().padStart(9)} | total=${s.total.toLocaleString()}`
    );
  }
  if (!rawOpts.dryRun) {
    console.log(`Saved host file: ${hostFilePath}`);
  }

  return { host, hostFilePath, payload };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  collectLocalUsage(opts);
}
