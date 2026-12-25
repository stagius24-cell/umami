import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const snapshot = new URL('./version-history.json', import.meta.url);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

if (process.env.WORKERS_CI && git('rev-parse', '--is-shallow-repository') === 'true') {
  try {
    git('fetch', '--depth=10', '--no-tags', 'origin', git('rev-parse', 'HEAD'));
  } catch {
    console.warn('Using the bundled history for this shallow checkout.');
  }
}

const recent = git('log', '-10', '--date=short', '--format=%H%x1f%ad%x1f%s')
  .split('\n').map(line => {
    const [sha, date, summary] = line.split('\x1f');
    return { sha, date, summary };
  });

if (process.argv.includes('--refresh-history')) {
  if (recent.length < 10) throw new Error('Refresh from a full checkout');
  writeFileSync(snapshot, JSON.stringify(recent, null, 2) + '\n');
}

const saved = JSON.parse(readFileSync(snapshot, 'utf8'));
export const versionHistory = [...recent, ...saved.filter(entry =>
  !recent.some(commit => commit.sha === entry.sha)
)].slice(0, 10);
