#!/usr/bin/env node
// Checks the library folder: its layout (library/<module>/<version>/<files>.appling, scores.json, catalog.json) and every version of
// every module, validated by the built CLI (packages/cli/out/main.js) in one workspace with the newest version of
// every other module, since modules import each other (auth.User).
//
//   node scripts/ci/library-check.mjs
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const LIBRARY = join(ROOT, 'library');
const CLI = join(ROOT, 'packages/cli/out/main.js');
const NAME = /^[a-z][a-z0-9_-]*$/;
const VERSION = /^\d+\.\d+\.\d+$/;

const problems = [];
const modules = readdirSync(LIBRARY).filter(entry => statSync(join(LIBRARY, entry)).isDirectory());
const versions = Object.fromEntries(modules.map(name => [name,
    readdirSync(join(LIBRARY, name)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))]));
const entries = (name, version) => readdirSync(join(LIBRARY, name, version)).map(file => join(LIBRARY, name, version, file));
const files = (name, version) => entries(name, version).filter(file => file.endsWith('.appling'));

for (const name of modules) {
    if (!NAME.test(name)) problems.push(`library/${name}: a module name has lower case letters, digits, "-" and "_", starting with a letter`);
    for (const version of versions[name]) {
        const where = `library/${name}/${version}`;
        if (!VERSION.test(version)) problems.push(`${where}: a version folder is named <major>.<minor>.<patch>`);
        for (const file of entries(name, version)) {
            if (!file.endsWith('.appling')) problems.push(`${where}: only .appling files, not ${file.slice(LIBRARY.length + 1)}`);
            else if (!new RegExp(`^module ${name} \\{`, 'm').test(readFileSync(file, 'utf8'))) problems.push(`${file.slice(ROOT.length + 1)}: declares module ${name}`);
        }
    }
}
for (const file of ['scores.json', 'catalog.json']) {
    const entries = JSON.parse(readFileSync(join(LIBRARY, file), 'utf8'));
    for (const name of Object.keys(entries).filter(name => !modules.includes(name))) problems.push(`library/${file}: no module ${name}`);
}

for (const name of modules) {
    for (const version of versions[name]) {
        const others = modules.filter(other => other !== name).flatMap(other => files(other, versions[other][0]));
        const check = spawnSync('node', [CLI, 'check', ...files(name, version), ...others], { encoding: 'utf8' });
        if (check.status !== 0) problems.push(`library/${name}/${version} with the newest other modules:\n${check.stdout}${check.stderr}`);
    }
}

problems.forEach(problem => console.error(problem));
console.log(`${modules.length} module(s), ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);
