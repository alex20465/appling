// Times `appling check` on N copies of the examples/ modules, to catch build time that grows faster than the model.
// Usage: node scripts/bench/check-scaling.mjs [copies...]   (default 1 10 50 200; build the CLI first)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeCopies } from './copies.mjs';

const cli = new URL('../../packages/cli/out/main.js', import.meta.url).pathname;

for (const copies of (process.argv.length > 2 ? process.argv.slice(2) : ['1', '10', '50', '200']).map(Number)) {
    const dir = mkdtempSync(join(tmpdir(), 'appling-bench-'));
    const files = Object.values(writeCopies(dir, copies));
    const lines = files.reduce((all, text) => all + text.split('\n').length, 0);
    const start = performance.now();
    try { execFileSync(process.execPath, [cli, 'check', dir], { stdio: 'ignore' }); } catch { /* errors are expected to be reported, not timed */ }
    console.log(`${copies} copies, ${files.length} files, ${lines} lines: ${Math.round(performance.now() - start)} ms`);
    rmSync(dir, { recursive: true, force: true });
}
