import { join } from 'node:path';
import type { PanelAction, PanelName, PanelState } from '@appling/inspect/panels';
import { GraphIndex } from '@appling/viz/views';
import {
    commands, EventEmitter, FileDecoration, ThemeColor, ThemeIcon, TreeItem, TreeItemCheckboxState, TreeItemCollapsibleState, Uri, ViewColumn, window, workspace, type Disposable, type TextDocumentContentProvider, type TreeDataProvider, type TreeView
} from 'vscode';
import { changesTree, diffSummary, filterTree, type ChangeStatus, type PanelNode, type Run } from './panel-trees.js';

/** What the panels need from the inspector tabs. */
export interface PanelsHost {
    /** Sends an action to the project's inspector client. */
    post(root: string, event: { type: 'panel', action: PanelAction }): void;
}

const BASELINE = 'appling-baseline';
/** The scheme of the panel's items: their file icons, and the change decorations below instead of git's. */
const ITEM = 'appling-panel';
/** How Source Control marks a change: its letter and colour. */
const DECORATIONS: Record<ChangeStatus, [string, string]> = {
    added: ['A', 'gitDecoration.addedResourceForeground'], changed: ['M', 'gitDecoration.modifiedResourceForeground'],
    modified: ['M', 'gitDecoration.modifiedResourceForeground'], removed: ['D', 'gitDecoration.deletedResourceForeground'],
    deleted: ['D', 'gitDecoration.deletedResourceForeground'], renamed: ['R', 'gitDecoration.renamedResourceForeground'],
    untracked: ['U', 'gitDecoration.untrackedResourceForeground']
};

/**
 * The inspector's Changes panel and its filters as native views in the Appling sidebar (`appling.changes`,
 * `appling.filter`), showing the inspector tab last active: its client sends the state, the trees come from
 * `panel-trees.ts`, and what the user does goes back to the client as an action, or happens here (opening diffs).
 */
export class Panels implements Disposable {
    private readonly states = new Map<string, { state: PanelState, index: GraphIndex }>();
    private readonly view: TreeView<PanelNode>;
    private readonly changed = new EventEmitter<void>();
    private readonly disposables: Disposable[] = [];
    private active?: string;

    constructor(private readonly host: PanelsHost) {
        const provider: TreeDataProvider<PanelNode> = {
            onDidChangeTreeData: this.changed.event,
            getChildren: node => node ? node.children ?? [] : this.build(),
            getTreeItem: node => treeItem(node)
        };
        this.view = window.createTreeView('appling.changes', { treeDataProvider: provider, showCollapseAll: true });
        const current = () => this.current();
        const filters = window.createTreeView<PanelNode>('appling.filter', {
            manageCheckboxStateManually: true,
            treeDataProvider: {
                onDidChangeTreeData: this.changed.event,
                getChildren: node => node ? node.children ?? [] : current() ? filterTree(current()!.state, current()!.index) : [],
                getTreeItem: node => treeItem(node)
            }
        });
        const baseline: TextDocumentContentProvider = { provideTextDocumentContent: uri => this.baseline(uri) };
        this.disposables.push(
            this.view, this.changed, filters,
            filters.onDidChangeCheckboxState(event => {
                for (const [node] of event.items) if (node.run) void this.run(node.run);
                // a tick the filter does not take, such as on the relevance already set, goes back
                this.changed.fire();
            }),
            workspace.registerTextDocumentContentProvider(BASELINE, baseline),
            window.registerFileDecorationProvider({
                provideFileDecoration: uri => {
                    const decoration = uri.scheme === ITEM && DECORATIONS[uri.query as ChangeStatus];
                    return decoration ? new FileDecoration(decoration[0], uri.query, new ThemeColor(decoration[1])) : undefined;
                }
            }),
            commands.registerCommand('appling.panel.run', (run: Run) => this.run(run))
        );
    }

    /** The client of the project's inspector tab sent its state. */
    update(root: string, state: PanelState): void {
        const previous = this.states.get(root);
        const index = previous && previous.state.snapshot.graph === state.snapshot.graph ? previous.index : new GraphIndex(state.snapshot.graph);
        this.states.set(root, { state, index });
        this.active ??= root;
        if (root === this.active) this.refresh();
    }

    /** The inspector tab of the project became active: the panel shows it. */
    activate(root: string): void {
        if (this.active === root) return;
        this.active = root;
        this.refresh();
    }

    /** The project's inspector tab closed. */
    remove(root: string): void {
        this.states.delete(root);
        if (this.active === root) this.active = this.states.keys().next().value;
        this.refresh();
    }

    show(name: PanelName): void {
        if (name === 'changes') void commands.executeCommand('appling.changes.focus');
    }

    dispose(): void {
        for (const disposable of this.disposables) disposable.dispose();
    }

    private current(): { root: string, state: PanelState, index: GraphIndex } | undefined {
        const entry = this.active ? this.states.get(this.active) : undefined;
        return entry && { root: this.active!, ...entry };
    }

    private build(): PanelNode[] {
        const current = this.current();
        return current ? changesTree(current.state, current.index) : [];
    }

    private refresh(): void {
        void commands.executeCommand('setContext', 'appling.inspect', this.states.size > 0);
        this.changed.fire();
        const live = this.current()?.state.live;
        const count = live?.files.length ?? 0;
        this.view.badge = count ? { value: count, tooltip: `${count} changed model files` } : undefined;
        this.view.description = live && count ? diffSummary(live.diff) : undefined;
    }

    private async run(run: Run): Promise<void> {
        const current = this.current();
        if (!current) return;
        const { root, state } = current;
        if (run.type === 'action') return this.host.post(root, { type: 'panel', action: run.action });
        const file = state.live?.files.find(f => f.path === run.path);
        if (!file) return;
        const before = Uri.from({ scheme: BASELINE, path: join(root, file.path), query: 'before' });
        const after = file.after === null ? Uri.from({ scheme: BASELINE, path: join(root, file.path), query: 'after' }) : Uri.file(join(root, file.path));
        try {
            await commands.executeCommand('vscode.diff', before, after, `${file.path} (changed)`, { viewColumn: ViewColumn.Beside });
        } catch (error) {
            window.showErrorMessage(`Appling: ${(error as Error).message}`);
        }
    }

    /** A live changed file's text at the baseline (`?before`), or an empty text for a deleted one (`?after`). */
    private baseline(uri: Uri): string {
        if (uri.query !== 'before') return '';
        for (const [root, { state }] of this.states) {
            const file = state.live?.files.find(f => join(root, f.path) === uri.path);
            if (file) return file.before ?? '';
        }
        return '';
    }
}

/** A node of `panel-trees.ts` as VS Code's tree item; a click runs `command` with the node's `run` after `args`. */
export function treeItem(node: PanelNode, command = 'appling.panel.run', ...args: unknown[]): TreeItem {
    const collapse = node.children?.length ? node.expanded ? TreeItemCollapsibleState.Expanded : TreeItemCollapsibleState.Collapsed : TreeItemCollapsibleState.None;
    const item = new TreeItem(node.label, collapse);
    item.id = node.id;
    item.description = node.description;
    item.tooltip = node.tooltip;
    if (node.file || node.status) item.resourceUri = Uri.from({ scheme: ITEM, path: `/${node.file ?? node.id}`, query: node.status ?? '' });
    if (node.icon) item.iconPath = new ThemeIcon(node.icon);
    if (node.checked !== undefined) item.checkboxState = node.checked ? TreeItemCheckboxState.Checked : TreeItemCheckboxState.Unchecked;
    else if (node.run) item.command = { command, title: node.label, arguments: [...args, node.run] };
    return item;
}
