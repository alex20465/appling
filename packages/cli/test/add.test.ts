import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { serveLibrary } from '../../codegen/test/library-registry.js';

const CLI = join(import.meta.dirname, '../out/main.js');
/** Each test starts the CLI several times. */
const PROCESSES = 30000;
let registry: Awaited<ReturnType<typeof serveLibrary>>;
beforeAll(async () => { registry = await serveLibrary(); });
afterAll(() => { registry.server.close(); });

async function appling(dir: string, ...args: string[]): Promise<{ code: number, output: string }> {
    try {
        const { stdout, stderr } = await promisify(execFile)('node', [CLI, ...args], { cwd: dir, env: { ...process.env, APPLING_LIBRARY: registry.url } });
        return { code: 0, output: stdout + stderr };
    } catch (error) {
        const failed = error as { code: number, stdout: string, stderr: string };
        return { code: failed.code, output: failed.stdout + failed.stderr };
    }
}

describe('appling add', () => {
    test('adds a module, keeps it when the check fails and checks again with the module it imports', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'appling-add-'));
        const crm = await appling(dir, 'add', 'crm');
        expect(crm.code).toBe(1);
        expect(crm.output).toContain(`Added crm@0.1.0 as ${join('models', 'crm.appling')}`);
        expect(crm.output).toMatch(/Could not resolve reference to \w+ named 'auth\.User'/);
        const auth = await appling(dir, 'add', 'auth@0.1');
        expect(auth.code).toBe(0);
        expect(auth.output).toContain('2 file(s), 0 error(s)');
    }, PROCESSES);

    test('refuses a file that exists, an unknown module and no module', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'appling-add-'));
        await appling(dir, 'add', 'auth');
        expect(await appling(dir, 'add', 'auth')).toMatchObject({ code: 1, output: expect.stringContaining('exists already; auth is not added.') });
        expect(await appling(dir, 'add', 'nope')).toMatchObject({ code: 1, output: expect.stringContaining('No library module nope.') });
        expect((await appling(dir, 'add')).code).toBe(2);
        expect(existsSync(join(dir, 'models/nope.appling'))).toBe(false);
    }, PROCESSES);
});

describe('appling init --with', () => {
    test('fetches the modules before it installs anything', async () => {
        const dir = join(mkdtempSync(join(tmpdir(), 'appling-init-')), 'app');
        const result = await appling(tmpdir(), 'init', dir, '--name', 'app', '--agents', 'claude', '--no-codegen', '--with', 'auth,nope');
        expect(result).toMatchObject({ code: 1, output: expect.stringContaining('No library module nope.') });
        expect(existsSync(dir)).toBe(false);
    }, PROCESSES);
});
