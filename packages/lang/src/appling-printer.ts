import { AstUtils, CstUtils, GrammarUtils, type AstNode, type LeafCstNode } from 'langium';
import { Expr, isModel, reflection } from './generated/ast.js';
import { printTextBlock } from './appling-does.js';

/**
 * Canonical text form. Every gap between two tokens gets exactly one spelling, so
 * print(parse(text)) is stable and two equal models print identically. Comments are kept.
 */

const INDENT = '  ';
const BLOCKS = new Set([
    'Module', 'Actor', 'Enum', 'ValueType', 'Entity', 'Event', 'Action', 'Machine', 'Query', 'Projection',
    'External', 'UseCase', 'Interface', 'Page', 'Navigation', 'NavItem', 'Messages', 'Migration', 'ForEffect', 'UpdateEffect', 'Scenario', 'ScenarioStep',
    'Layout', 'Area', 'Arrangement', 'Placement', 'LayoutVariant'
]);
const CLAUSES = new Set(['input', 'effect', 'errors', 'consistency', 'where', 'sort', 'paginate', 'auth', 'limit', 'cors', 'given', 'when', 'then']);
// Nodes without braces of their own whose clause keywords start lines inside the block around them.
const CLAUSE_LINES = new Set(['ScenarioStep']);
const INLINE_BRACES_AFTER = new Set(['where']);
const CALLS = new Set(['NameExpr', 'MemberExpr', 'Call']);
const NO_SPACE_BEFORE = new Set([',', ')', ']', '.', ':', '?']);
const NO_SPACE_AFTER = new Set(['(', '[', '.']);

export function print(root: AstNode): string {
    return render(root).out + '\n';
}

export interface PrintedRange {
    start: number;
    end: number;
    text: string;
}

/**
 * The canonical text of one node inside its document, including the gaps to the tokens around it,
 * so replacing the source from start to end with text formats exactly that node.
 */
export function printRange(node: AstNode): PrintedRange {
    const { out, leaves } = render(AstUtils.findRootNode(node));
    const { offset, end } = node.$cstNode!;
    const first = leaves.findIndex(l => l.leaf.offset >= offset);
    const last = leaves.findLastIndex(l => l.leaf.end <= end);
    const before = leaves[first - 1];
    const after = leaves[last + 1];
    return {
        start: before ? before.leaf.end : 0,
        end: after ? after.leaf.offset : AstUtils.getDocument(node).textDocument.getText().length,
        text: out.slice(before ? leaves[first].gapStart : 0, after ? after.textStart : out.length) + (after ? '' : '\n')
    };
}

interface RenderedLeaf {
    leaf: LeafCstNode;
    gapStart: number;
    textStart: number;
}

function render(root: AstNode): { out: string, leaves: RenderedLeaf[] } {
    const braces: boolean[] = [];
    const leaves: RenderedLeaf[] = [];
    let out = '';
    let prev: LeafCstNode | undefined;
    let opened = false;

    for (const leaf of CstUtils.flattenCst(root.$cstNode!)) {
        if (leaf.tokenType.name === 'WS') continue;
        const closed = !leaf.hidden && leaf.text === '}' && braces.pop() === true;
        const gapStart = out.length;
        if (prev) {
            const depth = braces.filter(Boolean).length;
            out += separator(prev, leaf, depth, opened, closed);
        }
        leaves.push({ leaf, gapStart, textStart: out.length });
        // A text block's lines sit one level deeper than the line it starts on, the closing quotes on that level.
        const depth = braces.filter(Boolean).length;
        out += leaf.tokenType.name === 'TEXT_BLOCK' ? printTextBlock(leaf.text, INDENT.repeat(depth + 1), INDENT.repeat(depth)) : leaf.text;
        opened = false;
        if (!leaf.hidden && leaf.text === '{') {
            opened = BLOCKS.has(leaf.astNode.$type) && !INLINE_BRACES_AFTER.has(prev?.text ?? '');
            braces.push(opened);
        }
        prev = leaf;
    }
    return { out, leaves };
}

function separator(prev: LeafCstNode, leaf: LeafCstNode, depth: number, opened: boolean, closed: boolean): string {
    const lineBreak = (blankAllowed: boolean) =>
        (blankAllowed && hasBlankLine(prev, leaf) ? '\n\n' : '\n') + INDENT.repeat(depth);

    if (leaf.hidden || prev.tokenType.name === 'ML_COMMENT') {
        return sameLine(prev, leaf) ? ' ' : lineBreak(!opened && !closed);
    }
    if (opened || closed) return lineBreak(false);
    if (prev.tokenType.name === 'SL_COMMENT') return lineBreak(true);
    if (startsLine(prev, leaf)) return lineBreak(true);
    return inlineSpace(prev, leaf);
}

function startsLine(prev: LeafCstNode, leaf: LeafCstNode): boolean {
    if (prev.text === ',' || isClauseKeyword(prev)) return false;
    return isClauseKeyword(leaf) || isMemberStart(leaf);
}

function isClauseKeyword(leaf: LeafCstNode): boolean {
    if (!CLAUSES.has(leaf.text)) return false;
    return CLAUSE_LINES.has(leaf.astNode.$type) || (BLOCKS.has(leaf.astNode.$type) && insideBraces(leaf.astNode, leaf.offset));
}

/** True when the leaf is the first token of a declaration that sits directly inside a block. */
function isMemberStart(leaf: LeafCstNode): boolean {
    let node: AstNode | undefined = leaf.astNode;
    while (node && firstTokenOffset(node) === leaf.offset) {
        const container: AstNode | undefined = node.$container;
        if (!container) return false;
        if (isModel(container)) return true;
        if (BLOCKS.has(container.$type) && insideBraces(container, leaf.offset)) return !reflection.isSubtype(node.$type, Expr.$type);
        node = container;
    }
    return false;
}

function inlineSpace(prev: LeafCstNode, leaf: LeafCstNode): string {
    if (NO_SPACE_BEFORE.has(leaf.text) || NO_SPACE_AFTER.has(prev.text)) return '';
    if (leaf.text === '[' && leaf.astNode.$type === 'TypeRef') return '';
    if (leaf.text === '(' && CALLS.has(leaf.astNode.$type) && prev.astNode === leaf.astNode) return '';
    if (prev.astNode.$type === 'UnaryExpr' && firstTokenOffset(prev.astNode) === prev.offset) return '';
    return ' ';
}

function insideBraces(node: AstNode, offset: number): boolean {
    const brace = GrammarUtils.findNodeForKeyword(node.$cstNode, '{');
    return brace !== undefined && brace.offset < offset;
}

function firstToken(node: AstNode): LeafCstNode | undefined {
    return CstUtils.flattenCst(node.$cstNode!).find(l => !l.hidden && l.tokenType.name !== 'WS');
}

function firstTokenOffset(node: AstNode): number | undefined {
    return firstToken(node)?.offset;
}

function sameLine(a: LeafCstNode, b: LeafCstNode): boolean {
    return a.range.end.line === b.range.start.line;
}

function hasBlankLine(a: LeafCstNode, b: LeafCstNode): boolean {
    const startsModule = isModel(b.astNode.$container) && b.offset === firstTokenOffset(b.astNode);
    return b.range.start.line - a.range.end.line > 1 || (startsModule && !a.hidden);
}
