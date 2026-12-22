import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import type { Model } from '@appling/lang';
import { buildGraph } from '@appling/model';
import { buildWorkspace } from '../../lang/test/workspace.js';
import { checkPrerequisites, coverage, coverageTable, plan, runPlan, type CodegenExtension, type Plan } from '../src/index.js';

const MODEL = `module shop {
  enum Status { open done }
  entity Item {
    status: Status
    invariant "x" { true }
  }
  action Buy on Item { }
}`;

const fake: CodegenExtension = {
    name: 'fake',
    prerequisites: [{ name: 'node', command: ['node', '--version'], expect: /^v\d+/, hint: 'install node' }],
    steps(node, context) {
        switch (node.kind) {
            case 'Module': return [{ kind: 'command', run: ['node', '-e', `require('fs').writeFileSync('${context.name}.txt', 'project')`], creates: [`${context.name}.txt`] }];
            case 'Enum':
            case 'Entity': return [{ kind: 'template', file: 'models.txt', write: existing => `${existing ?? ''}${node.kind} ${node.qn}\n` }];
            case 'EnumLiteral':
            case 'Field': return [];
            case 'Invariant': return [{ kind: 'template', file: 'models.txt', write: e => e! }, { kind: 'task', what: 'translate the condition' }];
            case 'Action': return [{ kind: 'task', what: 'implement the action' }];
            default: return undefined;
        }
    }
};

async function graph() {
    const { documents, services } = await buildWorkspace({ 'shop.appling': MODEL });
    return buildGraph(documents.map(d => d.parseResult.value as Model), services);
}

test('plan orders steps by layer and records a registry entry per node', async () => {
    const result = plan(await graph(), fake, 'shop');
    expect(result.steps.map(s => s.node)).toEqual(['shop', 'shop.Status', 'shop.Item', 'shop.Item.invariant["x"]', '(project)']);
    const status = Object.fromEntries(result.entries.map(e => [e.qn, e.status]));
    expect(status).toEqual({
        'shop': 'generated',
        'shop.Status': 'generated', 'shop.Status.open': 'generated', 'shop.Status.done': 'generated',
        'shop.Item': 'generated', 'shop.Item.status': 'generated', 'shop.Item.invariant["x"]': 'partial',
        'shop.Buy': 'todo'
    });
    const buy = result.entries.find(e => e.qn === 'shop.Buy')!;
    expect(buy.missing[0].what).toBe('implement the action');
    expect(buy.missing[0].context.related).toContainEqual({ qn: 'shop.Item', kind: 'Entity', edge: 'entity' });
});

test('setup runs first and later phases run after every earlier step', async () => {
    const phased: CodegenExtension = {
        name: 'phased',
        setup: () => [{ kind: 'command', run: ['setup'] }],
        steps: n => n.kind === 'Entity' ? [{ kind: 'command', run: ['late'], phase: 1 }] : n.kind === 'Enum' ? [{ kind: 'command', run: ['early'] }] : []
    };
    expect(plan(await graph(), phased, 'shop').steps.map(s => `${s.node} ${s.step.kind === 'command' && s.step.run[0]}`))
        .toEqual(['(project) setup', 'shop.Status early', 'shop.Item late', '(project) false']);
});

test('AGENTS.md comes last, from the extension\'s stack section, and keeps the rest of an existing file', async () => {
    const steps = plan(await graph(), fake, 'shop').steps;
    const agents = steps.at(-1)!.step;
    expect(agents.kind === 'template' && agents.file).toBe('AGENTS.md');
    if (agents.kind !== 'template') return;
    const fresh = agents.write(undefined);
    expect(fresh).toMatch(/^<!-- appling:agents -->\n# shop: instructions for coding agents\n/);
    expect(fresh).toContain('No stack section for this target');
    expect(fresh).toContain('The model declares no pages yet.');
    const framework = '# Rules of the framework\n';
    const merged = agents.write(framework);
    expect(merged).toBe(`${framework}\n${fresh}`);
    expect(agents.write(merged.replace('instructions for coding agents', 'old'))).toBe(merged);
});

test('coverage counts entries and tasks per kind', async () => {
    const result = coverage(plan(await graph(), fake, 'shop').entries);
    expect(result.kinds).toEqual([
        { kind: 'Action', generated: 0, partial: 0, todo: 1, tasks: 1, left: 0 },
        { kind: 'Entity', generated: 1, partial: 0, todo: 0, tasks: 0, left: 0 },
        { kind: 'Enum', generated: 1, partial: 0, todo: 0, tasks: 0, left: 0 },
        { kind: 'EnumLiteral', generated: 2, partial: 0, todo: 0, tasks: 0, left: 0 },
        { kind: 'Field', generated: 1, partial: 0, todo: 0, tasks: 0, left: 0 },
        { kind: 'Invariant', generated: 0, partial: 1, todo: 0, tasks: 1, left: 0 },
        { kind: 'Module', generated: 1, partial: 0, todo: 0, tasks: 0, left: 0 }
    ]);
    expect(result.total).toEqual({ kind: 'total', generated: 6, partial: 1, todo: 1, tasks: 2, left: 0 });
    expect(coverageTable(result).split('\n').at(-1)).toBe('| **total** | 6 (75%) | 1 | 1 | 2 | 0 |');
});

test('unmapped kinds become todo entries', async () => {
    const result = plan(await graph(), { name: 'empty', steps: () => undefined }, 'shop');
    expect(result.entries.every(e => e.status === 'todo' && e.missing[0].what === `empty does not generate ${e.kind} yet`)).toBe(true);
});

test('run executes commands and templates and writes the registry', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'appling-')), 'shop');
    await runPlan(plan(await graph(), fake, 'shop'), out);
    expect(readFileSync(join(out, 'shop.txt'), 'utf8')).toBe('project');
    expect(readFileSync(join(out, 'models.txt'), 'utf8')).toBe('Enum shop.Status\nEntity shop.Item\n');
    const registry = JSON.parse(readFileSync(join(out, '.appling/tasks.json'), 'utf8'));
    expect(Object.keys(registry.entries)).toHaveLength(8);
});

test('a failing command stops the run', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'appling-')), 'shop');
    const script = 'console.log("compiling"); console.error("warning"); console.log("error: no such app"); process.exit(3)';
    const failing: CodegenExtension = { name: 'failing', steps: n => n.kind === 'Module' ? [{ kind: 'command', run: ['node', '-e', script] }] : [] };
    const steps = plan(await graph(), failing, 'shop');
    // the reason and both streams, since tools such as mix print their errors on stdout
    await expect(runPlan(steps, out)).rejects.toThrow(`node -e ${script} failed (exit 3):\ncompiling\nerror: no such app\nwarning`);
    expect(existsSync(join(out, '.appling/tasks.json'))).toBe(false);
});

test('a template step that returns nothing removes its file', async () => {
    const out = mkdtempSync(join(tmpdir(), 'appling-codegen-'));
    const write = (file: string, text: string | undefined) => ({ node: 'm.A', step: { kind: 'template' as const, file, write: () => text } });
    await runPlan({ extension: 'x', steps: [write('old.py', 'A = 1\n'), write('new.py', 'A = 1\n'), write('old.py', undefined), write('gone.py', undefined)], entries: [] }, out);
    expect([existsSync(join(out, 'old.py')), existsSync(join(out, 'new.py')), existsSync(join(out, 'gone.py'))]).toEqual([false, true, false]);
});

test('prerequisites report what is missing', () => {
    expect(checkPrerequisites(fake.prerequisites!)).toEqual([]);
    expect(checkPrerequisites([{ name: 'nothing', command: ['appling-no-such-tool'], hint: 'install it' }])).toEqual(['nothing: install it']);
});

test('generation marks the code each element got, and leaves out a marker that would land in a string', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'appling-')), 'shop');
    const steps: Plan['steps'] = [
        { node: 'm.A', step: { kind: 'template', file: 'a.py', write: () => 'import os\n\nclass A:\n    pass\n\nTEXT = """\n"""\n' } },
        { node: 'm.B', step: { kind: 'template', file: 'a.py', write: text => text!.replace('TEXT = """\n', 'TEXT = """\nfirst line\nsecond line\n') } },
        { node: 'm.C', step: { kind: 'template', file: 'notes.txt', write: () => 'c\n' } }
    ];
    await runPlan({ extension: 'x', steps, entries: [], fingerprints: { 'm.A': '0000000a', 'm.B': '0000000b', 'm.C': '0000000c' } }, out);
    expect(readFileSync(join(out, 'a.py'), 'utf8')).toBe('import os\n\n# @appling m.A 0000000a\nclass A:\n    pass\n\nTEXT = """\nfirst line\nsecond line\n"""\n');
    expect(readFileSync(join(out, 'notes.txt'), 'utf8')).toBe('c\n');
});
