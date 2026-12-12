// The modules of examples/ copied N times, each module renamed to its numbered copy, so the copies reference each
// other pairwise: a large model of realistic shape for the benchmarks and the large sandbox.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const sources = readdirSync(join(root, 'examples'))
    .filter(f => /^[^.].*\.appling$/.test(f))
    .map(f => ({ name: f.replace(/\.appling$/, ''), text: readFileSync(join(root, 'examples', f), 'utf8') }));
const modules = sources.map(s => s.name);

/** File name to text of N copies of the example modules. */
export function exampleCopies(copies) {
    const files = {};
    for (let i = 0; i < copies; i++) {
        for (const { name, text } of sources) {
            files[`${name}${i}.appling`] = modules.reduce((t, m) => t.replace(new RegExp(`\\b${m}\\b`, 'g'), `${m}${i}`), text);
        }
    }
    return files;
}

export function writeCopies(dir, copies) {
    const files = exampleCopies(copies);
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
    return files;
}
