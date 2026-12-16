import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { markerFolders } from '@appling/model';
import type { CodegenExtension } from './contract.js';
import { STACKS, type Stack } from './stacks.js';

export { STACKS, STACK_LABELS, type Stack } from './stacks.js';

export interface Target {
    extension: string;
    out: string;
    options?: Record<string, unknown>;
}

export interface Config {
    /** The folder of the model files and the application code, relative to the config file. Default: the config file's folder. */
    root?: string;
    codegen?: { enabled?: boolean };
    /** `enabled: false` takes layouts out of the inspector and of what the MCP server offers and accepts. */
    layout?: { enabled?: boolean };
    generate?: Target[];
}

export const CONFIG = 'appling.config.json';

export const CODEGEN_DISABLED = 'Code generation is disabled: "codegen": { "enabled": false } in appling.config.json.';

export function codegenEnabled(config: Config): boolean {
    return config.codegen?.enabled !== false;
}

export const LAYOUT_DISABLED = 'Layouts are disabled: "layout": { "enabled": false } in appling.config.json. Leave the layout declarations out.';

export function layoutEnabled(config: Config): boolean {
    return config.layout?.enabled !== false;
}

/** The folder of the model files and the code: `root` of `appling.config.json` in this folder, else the folder itself. */
export function projectRoot(dir: string): string {
    return resolve(dir, readConfig(dir).root ?? '.');
}

/** Where code references are searched: the configured project root, else the git work tree (`markerFolders`), plus every target. */
export function codeFolders(dir: string): string[] {
    const config = readConfig(dir);
    const outs = (config.generate ?? []).map(t => t.out);
    return config.root ? [projectRoot(dir), ...outs.map(out => resolve(dir, out))] : markerFolders(dir, outs);
}


/** What each stack's toolchain leaves in a generated project that belongs to one machine, not to git. */
export const STACK_LOCAL: Record<Stack, string[]> = {
    django: ['.venv/', '**/__pycache__/', 'db.sqlite3'],
    ash: ['_build/', 'deps/'],
    go: [],
    rust: ['target/']
};

/** Appends the lines `.gitignore` lacks; keeps everything else. */
export function ignore(root: string, lines: string[]): void {
    const file = join(root, '.gitignore');
    const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
    const known = new Set(current.split('\n').map(line => line.trim()));
    const missing = lines.filter(line => !known.has(line));
    if (missing.length) writeFileSync(file, `${current}${current && !current.endsWith('\n') ? '\n' : ''}${missing.join('\n')}\n`);
}

/**
 * Adds the stack's target to `appling.config.json` (out `build/<name>`), unless it has one, keeping everything else,
 * and ignores the target's local files in git.
 */
export function addTarget(root: string, stack: Stack, name: string): void {
    const file = join(root, CONFIG);
    const config = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    config.generate ??= [];
    if (!config.generate.some((t: Target) => t.extension === STACKS[stack])) config.generate.push({ extension: STACKS[stack], out: `build/${name}` });
    writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
    ignore(root, STACK_LOCAL[stack].map(path => `build/${name}/${path}`));
}

export function readConfig(root: string): Config {
    const file = join(root, CONFIG);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Config : {};
}

/** Loads an extension package by name, resolved from the project root. It exports the extension as default. */
export async function loadExtension(name: string, root: string): Promise<CodegenExtension> {
    const path = createRequire(resolve(root, CONFIG)).resolve(name);
    const module = await import(pathToFileURL(path).href) as { default: CodegenExtension };
    return module.default;
}
