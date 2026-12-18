import { buildSnapshot } from '../shared/model.js';
import type { Review, Revision } from '../shared/review.js';
import { DEFAULT_VIEW, type ClientReport, type IdeEvents, type Snapshot, type ViewSettings } from '../shared/snapshot.js';

/**
 * The server calls answered in the browser, for the demo on the landing site: the workspace is the repository's
 * examples in memory, or with `?library=<module[@version]>` that module of the Appling library with the modules it
 * requires, read from the registry the site serves. Read only like every inspector.
 */
const texts = import.meta.glob<string>('../../../../examples/*.appling', { query: '?raw', import: 'default', eager: true });
const library = new URLSearchParams(location.search).get('library');
let view = DEFAULT_VIEW;

interface Release { name: string, requires: string[], files: { path: string, content: string }[] }

async function release(spec: string): Promise<Release> {
    const at = spec.lastIndexOf('@');
    const [name, version] = at > 0 ? [spec.slice(0, at), spec.slice(at + 1)] : [spec, ''];
    const response = await fetch(`/library/api/modules/${name.split('/').map(encodeURIComponent).join('/')}${version && `?version=${encodeURIComponent(version)}`}`);
    if (!response.ok) throw new Error(`The Appling library has no ${spec}.`);
    return response.json();
}

async function libraryTexts(spec: string): Promise<[path: string, text: string][]> {
    const releases = new Map<string, Release>();
    for (let wanted = [spec]; wanted.length;) {
        for (const found of await Promise.all(wanted.map(release))) releases.set(found.name, found);
        wanted = [...new Set([...releases.values()].flatMap(r => r.requires ?? []))].filter(name => !releases.has(name));
    }
    return [...releases.values()].flatMap(r => r.files.map(f => [f.path, f.content] as [string, string]));
}

export async function loadSnapshot(): Promise<Snapshot> {
    const root = library ? `file:///library/${library.split('@')[0].split('/').pop()!.replace(/\.appling$/, '')}` : 'file:///examples';
    const found = library ? await libraryTexts(library) : Object.entries(texts).map(([path, text]) => [path.split('/').pop()!, text]);
    return buildSnapshot(root, found.map(([path, text]) => ({ uri: `${root}/${path}`, path, text })));
}

export async function loadView(): Promise<ViewSettings> {
    return view;
}

export async function saveView(next: ViewSettings): Promise<void> {
    view = next;
}

/** The files never change in the demo, and it has no agent sessions. */
export function onEvents(_handlers: IdeEvents): { close(): void, report(report: ClientReport): void } {
    return { close: () => undefined, report: () => undefined };
}

/** The demo has no agent sessions to ask. */
export async function askSession(): Promise<void> {}

export async function loadRelease(): Promise<null> {
    return null;
}

export async function loadReview(): Promise<Review> {
    return { ok: false, error: 'No git in the demo.' };
}

export async function loadRevisions(): Promise<Revision[]> {
    return [];
}
