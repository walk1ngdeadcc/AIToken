#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectLocalUsage } from './collect.mjs';
import { buildAllData } from './build-all.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = { host: null, rebuild: false, noGit: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--host' && argv[i + 1]) opts.host = argv[++i];
    else if (a.startsWith('--host=')) opts.host = a.slice('--host='.length);
    else if (a === '--rebuild') opts.rebuild = true;
    else if (a === '--no-git') opts.noGit = true;
  }
  return opts;
}

function git(args, allowFail = false) {
  try {
    return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (err) {
    if (allowFail) return null;
    throw err;
  }
}

const opts = parseArgs(process.argv.slice(2));
const inGit = git(['rev-parse', '--is-inside-work-tree'], true) === 'true';
const hasOrigin = inGit && Boolean(git(['remote', 'get-url', 'origin'], true));

if (!opts.noGit && hasOrigin) {
  console.log('[sync] Pulling latest remote changes...');
  const pullOut = git(['pull', '--rebase', '--autostash'], true);
  if (pullOut) console.log(pullOut);
}

const { host } = collectLocalUsage({ host: opts.host, rebuild: opts.rebuild });
buildAllData();

if (!opts.noGit && inGit) {
  git(['add', 'data/hosts', 'docs/data']);
  const status = git(['status', '--porcelain', 'data/hosts', 'docs/data']);
  if (!status) {
    console.log('\n[sync] Token data is already up to date (no changes to commit).');
  } else {
    const today = new Date().toISOString().slice(0, 10);
    const msg = `chore(usage): sync ${host} (${today})`;
    git(['commit', '-m', msg]);
    console.log(`\n[sync] Committed: "${msg}"`);
    if (hasOrigin) {
      console.log('[sync] Pushing to origin...');
      git(['push']);
      console.log('[sync] Push complete!');
    } else {
      console.log('[sync] Local commit created. Add a GitHub remote (`git remote add origin <url> && git push -u origin main`) to publish.');
    }
  }
}
