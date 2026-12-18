import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
    anchorStates, fingerprint, implementationStates, outstandingElements, resolveReferences,
    type ElementImplementation, type GenerationRecord, type Graph, type ResolvedReference
} from '@appling/model';
import { codeFolders, codegenEnabled, readConfig } from './config.js';
import { type RegistryEntry } from './plan.js';
import { readRegistry } from './run.js';

/** What each target's last generation wrote, by the target's `out` as configured: `.appling/generation.json` of the workspace. */
export const GENERATIONS = join('.appling', 'generation.json');

export function readGenerations(root: string): Record<string, GenerationRecord> {
    const file = join(root, GENERATIONS);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Record<string, GenerationRecord> : {};
}

/** Records the fingerprints of the elements a generation wrote into a target, dropping elements the model no longer has. */
export function recordGeneration(root: string, out: string, graph: Graph, elements: Iterable<string>): GenerationRecord {
    const all = readGenerations(root);
    const nodes = new Map(graph.nodes.map(n => [n.qn, n]));
    const previous = Object.entries(all[out]?.fingerprints ?? {}).filter(([qn]) => nodes.has(qn));
    const record: GenerationRecord = { at: new Date().toISOString(), fingerprints: Object.fromEntries(previous) };
    for (const qn of elements) {
        const node = nodes.get(qn);
        if (node) record.fingerprints[qn] = fingerprint(node);
    }
    all[out] = record;
    mkdirSync(dirname(join(root, GENERATIONS)), { recursive: true });
    writeFileSync(join(root, GENERATIONS), JSON.stringify(all, null, 2) + '\n');
    return record;
}

/** The code references of a workspace: the markers in its project root or git work tree (or itself) and in every configured target. */
export function workspaceReferences(root: string, graph?: Graph): Promise<ResolvedReference[]> {
    return resolveReferences(root, graph, codeFolders(root));
}

/** A registry entry with its target, for lists such as the IDE's registry panel. */
export interface TargetTask {
    /** The target's `out`, as configured. */
    target: string;
    qn: string;
    kind: string;
    status: RegistryEntry['status'];
    missing: string[];
    attempts: number;
    notes: string[];
}

export interface TargetState {
    extension: string;
    out: string;
    /** Whether the target has a registry, so it was generated. */
    generated: boolean;
    /** When `appling generate` last generated into it. */
    at?: string;
}

export interface WorkspaceImplementation {
    states: Record<string, ElementImplementation>;
    /** The states of the sub-anchors (`anchorStates`), by address. */
    anchors: Record<string, ElementImplementation>;
    targets: TargetState[];
    /** Every entry of every target's registry that still has something missing. */
    tasks: TargetTask[];
}

/**
 * The implementation state of every element of a workspace: its code references, registries and last generations.
 * Pass the references when they are already resolved (`workspaceReferences`).
 */
export async function workspaceImplementation(root: string, graph: Graph, resolved?: ResolvedReference[]): Promise<WorkspaceImplementation> {
    const config = readConfig(root);
    const configured = config.generate ?? [];
    const records = readGenerations(root);
    const registries = configured.map(t => ({ target: t, registry: readRegistry(resolve(root, t.out)) }));
    const entries = registries.flatMap(r => Object.values(r.registry?.entries ?? {}));
    const references = resolved ?? await workspaceReferences(root, graph);
    const states = implementationStates(graph, {
        references,
        tasks: entries,
        // nothing is waiting for a generation that never runs
        outstanding: outstandingElements(graph, codegenEnabled(config) ? configured.map(t => records[t.out]) : [])
    });
    return {
        states,
        anchors: anchorStates(graph, references, states),
        targets: registries.map(({ target, registry }) => ({ extension: target.extension, out: target.out, generated: !!registry, at: records[target.out]?.at })),
        tasks: registries.flatMap(({ target, registry }) => Object.values(registry?.entries ?? {})
            .filter(e => e.status === 'done' || e.missing.length)
            .map(e => ({ target: target.out, qn: e.qn, kind: e.kind, status: e.status, missing: e.missing.map(m => m.what), attempts: e.attempts ?? 0, notes: e.notes ?? [] })))
    };
}
