// Times the level canvas' view logic (`GraphIndex`, `growTree`, `layoutTree` with its routing) on N copies of the
// examples/ modules: every module unfolded, then also the upper side of the first 20 and of every declaration of the entry level.
// Usage: node scripts/bench/canvas-scaling.mjs [copies...]   (default 1 10 50 200; build @appling/viz first)
import { buildSources } from '../../packages/lang/out/index.js';
import { buildGraph } from '../../packages/model/out/graph.js';
import { GraphIndex, growTree, sideId } from '../../packages/viz/out/views.js';
import { layoutTree } from '../../packages/viz/out/layout.js';
import { exampleCopies } from './copies.mjs';

const time = (run) => {
    const start = performance.now();
    const result = run();
    return [result, Math.round(performance.now() - start)];
};
const settings = { lens: 'domain' };
const ids = (node) => [node.id, ...(node.children ?? []).flatMap(ids)];

for (const copies of (process.argv.length > 2 ? process.argv.slice(2) : ['1', '10', '50', '200']).map(Number)) {
    const workspace = await buildSources(exampleCopies(copies));
    const graph = buildGraph(workspace.documents.map(d => d.parseResult.value), workspace.services);
    const [index, indexed] = time(() => new GraphIndex(graph));
    const modules = new Set(['~', ...growTree(index, settings, new Set(['~'])).children.map(m => m.id)]);
    const [tree, grown] = time(() => growTree(index, settings, modules));
    const [placed, laid] = time(() => layoutTree(tree, 1));
    const entries = tree.children.flatMap(m => m.children ?? []).map(e => sideId(e.id, 'up'));
    const some = new Set([...modules, ...entries.slice(0, 20)]);
    const [few, fewGrown] = time(() => growTree(index, settings, some));
    const [fewPlaced, fewLaid] = time(() => layoutTree(few, 1));
    const open = new Set([...modules, ...entries]);
    const [deep, deepGrown] = time(() => growTree(index, settings, open));
    const [deepPlaced, deepLaid] = time(() => layoutTree(deep, 1));
    console.log(`${copies} copies, ${graph.nodes.length} graph nodes: index ${indexed} ms | modules open: ${placed.length} drawn, grow ${grown} ms, layout ${laid} ms | 20 entries open: ${fewPlaced.length} drawn, grow ${fewGrown} ms, layout ${fewLaid} ms | all entries open: ${deepPlaced.length} drawn (${ids(deep).length} in tree), grow ${deepGrown} ms, layout ${deepLaid} ms`);
}
