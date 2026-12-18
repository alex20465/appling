import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectRoot } from './config.js';

/** Where the library service of the website listens when it runs locally (its `LIBRARY_ADDR` default). */
const LOCAL = 'http://127.0.0.1:8080/library';
let local: Promise<boolean> | undefined;

/** The registry of the Appling library; `APPLING_LIBRARY` points elsewhere, such as a local registry. */
export function libraryUrl(): string {
    return process.env.APPLING_LIBRARY || 'https://appling.tools/library';
}

export interface LibraryModule { name: string; description: string; score: number; latest: string; versions: string[] }
export interface LibraryRelease { name: string; version: string; description: string; files: { path: string; content: string }[] }

/** The library's modules, the most used first; with a query only those whose name or description contains it. */
export async function searchLibrary(query?: string): Promise<LibraryModule[]> {
    return (await request<{ modules: LibraryModule[] }>(`modules${query ? `?q=${encodeURIComponent(query)}` : ''}`)).modules;
}

/**
 * One release of a module: `crm` (the latest), `crm@1.2` (the latest 1.2.x) or a file of a GitHub repository,
 * `github:owner/repo/path/crm.appling`, at its newest tag or `@<tag>`.
 */
export async function readLibraryModule(spec: string, version?: string): Promise<LibraryRelease> {
    const at = spec.lastIndexOf('@');
    const [name, pinned] = at > 0 && !version ? [spec.slice(0, at), spec.slice(at + 1)] : [spec, version];
    return request<LibraryRelease>(`modules/${name.split('/').map(encodeURIComponent).join('/')}${pinned ? `?version=${encodeURIComponent(pinned)}` : ''}`);
}

/** Writes a release's files into the `models` folder of the project root; refuses to replace a file. Returns the written paths, relative to `dir`. */
export function writeLibraryModule(dir: string, release: LibraryRelease): string[] {
    const folder = join(projectRoot(dir), 'models');
    // The names come from the registry: only a plain .appling file name may land in the folder.
    const files = release.files.map(f => ({ file: join(folder, basename(f.path)), content: f.content }));
    const bad = release.files.find(f => !basename(f.path).endsWith('.appling'));
    if (bad) throw new Error(`${release.name} has a file that is no .appling file: ${bad.path}`);
    const existing = files.find(f => existsSync(f.file));
    if (existing) throw new Error(`${relative(dir, existing.file)} exists already; ${release.name} is not added.`);
    mkdirSync(folder, { recursive: true });
    for (const { file, content } of files) writeFileSync(file, content);
    return files.map(f => relative(dir, f.file));
}

/**
 * The registry requests go to: `libraryUrl()`, or, when this runs from a checkout of the Appling repository and no
 * `APPLING_LIBRARY` is set, a library service running locally, checked once. Installed copies never look locally.
 */
async function registry(): Promise<string> {
    if (process.env.APPLING_LIBRARY || !existsSync(join(resolve(fileURLToPath(new URL('../../..', import.meta.url))), 'pnpm-workspace.yaml'))) return libraryUrl();
    local ??= fetch(`${LOCAL}/api/modules`, { signal: AbortSignal.timeout(500) }).then(
        response => !!response.ok && !!response.headers.get('content-type')?.includes('json'),
        () => false
    ).then(found => {
        // stderr: the MCP server talks over stdout
        console.error(found ? `Using the local Appling library at ${LOCAL}.` : `No local Appling library at ${LOCAL}; using ${libraryUrl()}.`);
        return found;
    });
    return await local ? LOCAL : libraryUrl();
}

async function request<T>(path: string): Promise<T> {
    const base = await registry();
    let response: Response;
    try {
        response = await fetch(`${base}/api/${path}`, { headers: { accept: 'application/json' } });
    } catch (error) {
        throw new Error(`The Appling library at ${base} is not reachable: ${(error as Error).message}`);
    }
    // Anything but JSON, such as a web page a redirect leads to, is no answer of a registry.
    const body = await response.json().catch(() => undefined) as T & { error?: string } | undefined;
    if (!body) throw new Error(`The Appling library at ${base} is not reachable: it answered ${response.status} without JSON.`);
    if (!response.ok) throw new Error(body.error ?? `The Appling library answered ${response.status}.`);
    return body;
}
