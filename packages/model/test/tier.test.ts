import { expect, test } from 'vitest';
import type { Model } from '@appling/lang';
import { buildWorkspace } from '../../lang/test/workspace.js';
import { buildGraph, tierScores, tierOf } from '../src/index.js';

async function scoreOf(source: string) {
    const { documents, services } = await buildWorkspace({ 'm.appling': source });
    return tierScores(buildGraph(documents.map(doc => doc.parseResult.value as Model), services));
}

test('what many declarations use scores high, what one uses scores low, and a module scores as its best', async () => {
    const scores = await scoreOf(`module m {
        enum Kind { a b }
        event Placed { }
        entity Order { kind: Kind }
        action Place on Order { effect { emit Placed } }
        action Cancel on Order { }
        query Open from Order { }
    }`);
    expect(scores.get('m.Order')).toBe(1);
    expect(scores.get('m.Kind')).toBeLessThan(scores.get('m.Place')!);
    expect(scores.get('m')).toBe(1);
});

test('a declared tier maps the score into its range, and a module passes its tier to its members', async () => {
    const scores = await scoreOf(`module m {
        enum Kind core { a b }
        entity Order { kind: Kind }
        action Place on Order { }
        module logs peripheral {
            entity Line { order: m.Order }
            action Write on Line supporting { }
        }
    }`);
    expect(tierOf(scores.get('m.Kind')!)).toBe('core');
    expect(tierOf(scores.get('m.logs.Line')!)).toBe('peripheral');
    expect(tierOf(scores.get('m.logs.Write')!)).toBe('supporting');
    expect(tierOf(scores.get('m.logs')!)).toBe('supporting');
});

test('an actor is core and a role supporting unless they declare a tier, whatever their module declares', async () => {
    const scores = await scoreOf(`module m peripheral {
        role Clerk
        role Owner core
        actor human Employee roles Clerk
        actor system Importer peripheral
    }`);
    expect(Object.fromEntries([...scores].map(([qn, score]) => [qn, tierOf(score)]))).toEqual({ m: "core", "m.Employee": "core", "m.Clerk": "supporting", "m.Owner": "core", "m.Importer": "peripheral" });
});
