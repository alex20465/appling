import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { readLibraryModule, searchLibrary, writeLibraryModule, type LibraryRelease } from '../src/library.js';
import { serveLibrary } from './library-registry.js';

let registry: Awaited<ReturnType<typeof serveLibrary>>;
beforeAll(async () => {
    registry = await serveLibrary();
    process.env.APPLING_LIBRARY = registry.url;
});
afterAll(() => {
    delete process.env.APPLING_LIBRARY;
    registry.server.close();
});

const release = (path: string): LibraryRelease => ({ name: 'crm', version: '0.1.0', description: '', files: [{ path, content: 'module crm {\n}\n' }] });

describe('library', () => {
    test('lists and filters the modules', async () => {
        expect((await searchLibrary()).map(m => m.name)).toEqual(expect.arrayContaining(['auth', 'crm', 'shop', 'todo']));
        expect((await searchLibrary('sho')).map(m => m.name)).toEqual(['shop']);
    });

    test('reads the latest release or the pinned one, from a name with @version', async () => {
        const crm = await readLibraryModule('crm@0.1');
        expect(crm).toMatchObject({ name: 'crm', version: '0.1.0', files: [{ path: 'crm.appling' }] });
        expect(crm.files[0].content).toContain('module crm {');
        await expect(readLibraryModule('crm', '9')).rejects.toThrow('No library module crm@9.');
    });

    test('names a registry that is not reachable', async () => {
        process.env.APPLING_LIBRARY = 'http://127.0.0.1:1/library';
        await expect(searchLibrary()).rejects.toThrow('The Appling library at http://127.0.0.1:1/library is not reachable');
        process.env.APPLING_LIBRARY = registry.url;
    });

    test('takes a web page for a registry that is not reachable', async () => {
        const page = createServer((_request, response) => response.writeHead(200, { 'content-type': 'text/html' }).end('<!DOCTYPE html>'));
        await new Promise<void>(done => page.listen(0, '127.0.0.1', done));
        process.env.APPLING_LIBRARY = `http://127.0.0.1:${(page.address() as { port: number }).port}/library`;
        await expect(searchLibrary()).rejects.toThrow('is not reachable: it answered 200 without JSON.');
        process.env.APPLING_LIBRARY = registry.url;
        page.close();
    });

    test('writes into the models folder of the project root and never replaces a file', () => {
        const dir = mkdtempSync(join(tmpdir(), 'appling-library-'));
        writeFileSync(join(dir, 'appling.config.json'), JSON.stringify({ root: 'app' }));
        expect(writeLibraryModule(dir, release('crm.appling'))).toEqual([join('app', 'models', 'crm.appling')]);
        expect(readFileSync(join(dir, 'app/models/crm.appling'), 'utf8')).toBe('module crm {\n}\n');
        expect(() => writeLibraryModule(dir, release('crm.appling'))).toThrow(`${join('app', 'models', 'crm.appling')} exists already; crm is not added.`);
    });

    test('keeps only the file name of a path from the registry and only .appling files', () => {
        const dir = mkdtempSync(join(tmpdir(), 'appling-library-'));
        expect(writeLibraryModule(dir, release('../../evil.appling'))).toEqual([join('models', 'evil.appling')]);
        expect(() => writeLibraryModule(dir, release('run.sh'))).toThrow('crm has a file that is no .appling file: run.sh');
        expect(existsSync(join(dir, 'models/run.sh'))).toBe(false);
    });
});
