import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plan } from '@appling/codegen';

const STARTER = fileURLToPath(new URL('./fixtures/loco', import.meta.url));

/** The files the plan's template steps write, applied over the files of the `loco new` starter that they patch. */
export function applied(plan: Plan): Map<string, string> {
    const files = new Map(readdirSync(STARTER, { recursive: true, withFileTypes: true }).filter(e => e.isFile())
        .map(e => [relative(STARTER, join(e.parentPath, e.name)), readFileSync(join(e.parentPath, e.name), 'utf8')]));
    const written = new Map<string, string>();
    for (const { step } of plan.steps) {
        if (step.kind !== 'template') continue;
        const text = step.write(files.get(step.file));
        if (text === undefined) {
            files.delete(step.file);
            written.delete(step.file);
            continue;
        }
        files.set(step.file, text);
        written.set(step.file, text);
    }
    return written;
}
