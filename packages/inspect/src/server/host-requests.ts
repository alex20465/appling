import * as nativePath from 'node:path';
import type { TextDiffRequest } from '../shared/review.js';

export type { TextDiffRequest };

/**
 * The requests the inspector client makes of the app around it to open a diff in its editor, checked before the app
 * acts on them (the VS Code extension): every path must stay inside the repo.
 */

/**
 * Open the diff editor of a file between a git revision and the working tree: `before` is the file's absolute path at
 * `rev` (it differs after a rename), `path` its absolute path now; `line` (from 1) is revealed.
 */
export interface DiffMessage {
    type: 'diff';
    path: string;
    before: string;
    rev: string;
    line?: number;
}

/** The path functions of the machine a repo's files are on: this one's, or POSIX ones for a remote repo. */
export type PathFunctions = Pick<typeof nativePath, 'dirname' | 'isAbsolute' | 'relative' | 'resolve'>;

/**
 * The diff request checked; undefined unless both paths stay inside the repo and the revision is plain.
 * `repo` is the repo's folder where its code view runs: for a remote repo its folder on that machine, with
 * `path.posix` as `path`, so the extension there gets that machine's absolute paths.
 */
export function diffMessage(repo: string, request: TextDiffRequest, path: PathFunctions = nativePath): DiffMessage | undefined {
    const { isAbsolute, relative, resolve } = path;
    if (!request || typeof request.path !== 'string' || typeof request.rev !== 'string') return undefined;
    // a revision, never an option for git
    if (!/^[\w./~^@{}:-]+$/.test(request.rev) || request.rev.startsWith('-')) return undefined;
    const inside = (file: string) => {
        const absolute = resolve(repo, file);
        const rel = relative(repo, absolute);
        return rel && !rel.startsWith('..') && !isAbsolute(rel) ? absolute : undefined;
    };
    const now = inside(request.path);
    const before = inside(typeof request.before === 'string' ? request.before : request.path);
    if (!now || !before) return undefined;
    const line = Number.isInteger(request.line) && request.line! > 0 ? request.line : undefined;
    return { type: 'diff', path: now, before, rev: request.rev, ...(line ? { line } : {}) };
}

