import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';

const LIBRARY = join(import.meta.dirname, '../../../library');
const newest = (versions: string[]) => [...versions].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

/** The registry API of the Rust service over the repository's library/ folder, for tests: APPLING_LIBRARY points at it. */
export async function serveLibrary(): Promise<{ url: string, server: Server }> {
    const server = createServer((request, response) => {
        const url = new URL(request.url!, 'http://localhost');
        const send = (status: number, body: unknown) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
        if (url.pathname === '/library/api/modules') {
            const modules = readdirSync(LIBRARY, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => {
                const versions = newest(readdirSync(join(LIBRARY, d.name)));
                return { name: d.name, description: '', score: 0, latest: versions[0], versions };
            });
            return send(200, { modules: modules.filter(m => m.name.includes(url.searchParams.get('q') ?? '')) });
        }
        const name = decodeURIComponent(url.pathname.replace('/library/api/modules/', ''));
        const versions = /^[a-z][a-z0-9_-]*$/.test(name) ? newest(readdirSync(LIBRARY).includes(name) ? readdirSync(join(LIBRARY, name)) : []) : [];
        const pin = url.searchParams.get('version');
        const version = versions.find(v => !pin || v === pin || v.startsWith(`${pin}.`));
        if (!version) return send(404, { error: `No library module ${name}${pin ? `@${pin}` : ''}.` });
        const folder = join(LIBRARY, name, version);
        send(200, { name, version, description: '', files: readdirSync(folder).map(path => ({ path, content: readFileSync(join(folder, path), 'utf8') })) });
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as { port: number };
    return { url: `http://127.0.0.1:${port}/library`, server };
}
