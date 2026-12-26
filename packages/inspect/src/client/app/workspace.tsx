import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import type { AgentSession } from '@appling/ai';
import { DEFAULT_VIEW, type ClientReport, type SessionAct, type Snapshot, type ViewSettings } from '../../shared/snapshot.js';
import { withRemoved } from '@appling/model/diff';
import { anchorOwner, isAnchorAddress } from '@appling/model/anchors';
import { elementTextDiff, type Review, type Revision } from '../../shared/review.js';
import type { PanelAction } from '../../shared/panels.js';
import { openTextDiff } from '../host/hooks.js';
import type { AgentView, LiveChanges } from '../../shared/live.js';
import { loadRelease, loadReview, loadRevisions, loadSnapshot, loadView, onEvents, saveView } from '../host/api.js';
import { elementAt, GraphIndex, revealSettings, type ModelView, type SessionMark } from '@appling/viz/views';
import { MODEL_VIEWS } from '../diagrams/Diagrams.js';
import { hasDiagram } from '../diagrams/DiagramDrawer.js';

/** The hooks of the page that embeds the inspector (`hooks.ts`), such as VS Code's; absent in a plain browser. */
const host = window.applingHost;

/**
 * What every page of the inspector shares: the model as the server pushes it, the view settings, the selection of the
 * address, the agent sessions and their views, the review of the host's panels. Undefined until the model is loaded.
 */
function useWorkspaceState() {
    const [snapshot, setSnapshot] = useState<Snapshot>();
    const navigate = useNavigate();
    const search: { select?: string, trail?: string[], diagrams?: number[] } = useSearch({ strict: false });
    const path = useLocation({ select: location => location.pathname });
    /** The selected element stands in the address, so a link or a reload shows it again. */
    const selected = search.select;
    const setSelected = useCallback((qn?: string) => void navigate({ to: '.', search: prev => ({ ...prev, select: qn, trail: undefined, diagrams: undefined }), replace: true }), [navigate]);
    const [ready, setReady] = useState(false);
    /** The views of the rail: without layout support there is no Layout view. */
    const views = useMemo(() => MODEL_VIEWS.filter(v => v.id !== 'layout' || snapshot?.layouts !== false), [snapshot?.layouts]);
    const modelView = views.find(v => path === `/${v.id}`)?.id ?? 'levels';
    const [release, setRelease] = useState<{ version: string } | null>(null);
    const [view, setView] = useState<ViewSettings>(DEFAULT_VIEW);
    const [sessions, setSessions] = useState<AgentSession[]>([]);
    /** The elements each agent session highlighted with ide_act. */
    const [highlights, setHighlights] = useState<Record<string, string[]>>({});
    const report = useRef<(report: ClientReport) => void>(() => undefined);
    const act = useRef<(act: SessionAct) => void>(() => undefined);
    /** The review of the host's Review panel: it loads once the panel turns it on, then follows every snapshot and revision change. */
    const [reviewing, setReviewing] = useState(false);
    const [rev, setRev] = useState('HEAD');
    const [review, setReview] = useState<Review>();
    const [revisions, setRevisions] = useState<Revision[]>([]);
    const [marked, setMarked] = useState(true);
    /** Whether the task board lies over the canvas. */
    const [board, setBoard] = useState(false);
    /** The actor of the Screens and Use cases views, kept here so it outlives a visit to another view. */
    const [actor, setActor] = useState<string>();

    const locations = useRef<Snapshot['locations']>({});
    locations.current = snapshot?.locations ?? {};

    // the cursor in a `.appling` editor of the host selects the element there
    useEffect(() => host?.onCodeCursor?.((uri, offset) => {
        const qn = elementAt(locations.current, uri, offset);
        if (qn) setSelected(qn);
    }), []);
    /** Every model change against the baseline, marked live on the canvas. */
    const [live, setLive] = useState<LiveChanges>();
    /** What each agent session shows with the visual tools, and the session whose view the canvas shows. */
    const [agentViews, setAgentViews] = useState<Record<string, AgentView>>({});
    const [watching, setWatching] = useState<string>();
    /** The bubble of the watched view on screen: the step of a playbook. */
    const [step, setStep] = useState(0);
    const watch = (session?: string, at = 0) => { setWatching(session); setStep(at); };

    useEffect(() => {
        loadSnapshot().then(setSnapshot);
        loadRelease().then(setRelease);
        loadView().then(stored => { setView(stored); setReady(true); });
        const events = onEvents({
            snapshot: setSnapshot, sessions: setSessions, act: a => act.current(a), live: setLive,
            agentView: (next, ended) => setAgentViews(current => {
                const { [next.session]: _, ...rest } = current;
                return ended ? rest : { ...rest, [next.session]: next };
            })
        });
        report.current = events.report;
        return () => events.close();
    }, []);

    // What the canvas shows, for the agent sessions' ide_context.
    useEffect(() => {
        report.current({ selection: selected, view: { ...view, view: modelView }, watching });
    }, [selected, view, modelView, watching]);

    // The view of a session that ended closes.
    useEffect(() => { if (watching && !agentViews[watching]?.show) setWatching(undefined); }, [agentViews, watching]);

    // A new view of the watched session starts at its first bubble.
    const shown = watching && JSON.stringify(agentViews[watching]?.show);
    const before = useRef({ watching, shown });
    useEffect(() => {
        if (before.current.watching === watching && before.current.shown !== shown) setStep(0);
        before.current = { watching, shown };
    }, [watching, shown]);

    useEffect(() => {
        if (!reviewing || !snapshot) return;
        let current = true;
        loadReview(rev).then(next => current && setReview(next));
        loadRevisions().then(next => current && setRevisions(next));
        return () => { current = false; };
    }, [reviewing, rev, snapshot]);

    const index = useMemo(() => snapshot && new GraphIndex(snapshot.graph), [snapshot]);
    /** While the review marks the canvas, it draws the working tree with the removed elements put back, ghosted. */
    const marking = reviewing && marked && review?.ok ? review : undefined;
    /** Otherwise the live changes are marked, with the removed elements ghosted; marks never move the camera. */
    const liveMarks = !marking && live?.files.length ? live : undefined;
    const canvasIndex = useMemo(() => {
        if (!snapshot) return undefined;
        if (marking) return new GraphIndex(withRemoved(marking.before.graph, snapshot.graph, marking.diff));
        if (liveMarks?.ghosts.nodes.length) return new GraphIndex({ nodes: [...snapshot.graph.nodes, ...liveMarks.ghosts.nodes], edges: [...snapshot.graph.edges, ...liveMarks.ghosts.edges] });
        return index;
    }, [index, marking, liveMarks]);
    const canvasChanges = marking?.diff ?? liveMarks?.diff;
    /** The selected element: a selected sub-anchor (a use case step, a `requires`…) shows its element on the canvas. */
    const element = selected && !index?.nodes.has(selected) && isAnchorAddress(selected) ? anchorOwner(selected) : selected;
    const anchor = selected && element !== selected ? selected : undefined;
    /**
     * The open drawers from left to right: the elements that led to the selected one, then the selected one. Each has
     * its inspector, and the ones in `diagrams` their diagram right of it.
     */
    const chain = (selected ? [...search.trail ?? [], selected] : []).map(raw => {
        const qn = !index?.nodes.has(raw) && isAnchorAddress(raw) ? anchorOwner(raw) : raw;
        return { raw, qn, anchor: qn === raw ? undefined : raw };
    }).filter(entry => index?.nodes.has(entry.qn));
    const diagrams = (search.diagrams ?? []).filter(at => at < chain.length && index && hasDiagram(index, chain[at].qn));
    /** The inspector a phone has on screen, where the drawers are pages: the canvas shows its element. It holds for the chain it was set in. */
    const [paged, setPaged] = useState<{ chain: string, at: number }>();
    const pages = chain.map(entry => entry.raw).join(' ');
    const onPage = (paged?.chain === pages && chain[paged.at]?.qn) || element;
    const page = (at: number) => {
        if (!chain[at] || chain[at].qn === onPage) return;
        // the level canvas draws it, as for a link; the view stays
        const next = revealSettings(index!, view, chain[at].qn);
        setView(next);
        saveView(next);
        setPaged({ chain: pages, at });
    };
    const selectedChange = element ? canvasChanges?.changes.find(c => c.qn === element) : undefined;

    /** A changed element the host's panels ask for: its text diff in the host's diff view (#12). */
    const textDiff = (qn: string) => {
        const change = canvasChanges?.changes.find(c => c.qn === qn);
        if (!change || !snapshot) return;
        // live changes compare with the baseline, not a chosen commit: the host's Changes panel shows that file's diff
        if (marking) openTextDiff(elementTextDiff(change, marking, snapshot).request);
        else host?.showPanel?.('changes');
    };

    const select = useCallback((qn: string) => setSelected(qn), []);
    const go = (entries: string[], open: number[], to = '.') => void navigate({ to, search: prev => ({ ...prev, trail: entries.length > 1 ? entries.slice(0, -1) : undefined, select: entries.at(-1), diagrams: open.length ? open : undefined }), replace: true });
    const raws = chain.map(entry => entry.raw);
    /** A link in the inspector or an element of the diagram at this place of the chain opens right of it; what stood there goes. */
    const open = (at: number, qn: string) => {
        if (qn === chain[at + 1]?.raw) return;
        const next = revealSettings(index!, view, qn);
        setView(next);
        saveView(next);
        go([...raws.slice(0, at + 1), qn], diagrams.filter(i => i <= at), next.view && next.view !== modelView ? `/${next.view}` : '.');
    };
    /** Closes the diagram at this place of the chain, or its inspector with everything right of it. */
    const close = (at: number, diagram: boolean) => diagram ? go(raws, diagrams.filter(i => i !== at)) : go(raws.slice(0, at), diagrams.filter(i => i < at));
    /** Closes every drawer but the inspector of the element selected first, which stays selected. */
    const collapse = () => { if (chain.length > 1 || diagrams.length) go(raws.slice(0, 1), []); };
    const toggleDiagram = (at: number) => diagrams.includes(at) ? close(at, true) : go(raws, [...diagrams, at]);

    /** Selects an element under the settings that draw it on the level canvas: the level of its kind unfolds to it. */
    const reveal = (qn: string, settings = view) => {
        const next = revealSettings(index!, settings, !index!.nodes.has(qn) && isAnchorAddress(qn) ? anchorOwner(qn) : qn);
        setView(next);
        saveView(next);
        void navigate({ to: next.view && next.view !== modelView ? `/${next.view}` : '.', search: prev => ({ ...prev, select: qn, trail: undefined, diagrams: undefined }), replace: true });
    };

    /** An element found by the search shows on the level canvas. */
    const find = (qn: string) => {
        watch();
        reveal(qn, { ...view, view: 'levels' });
    };

    /** Counts the resets of the level canvas: each mounts it anew, with nothing selected, unfolded or filtered. */
    const [resets, setResets] = useState(0);
    const resetCanvas = async () => {
        // the selection goes first, or the new canvas would unfold to it
        await navigate({ to: '.', search: prev => ({ ...prev, select: undefined, trail: undefined, diagrams: undefined }), replace: true });
        const next = { ...DEFAULT_VIEW, view: view.view };
        setView(next);
        saveView(next);
        setBoard(false);
        setResets(count => count + 1);
    };

    /** The view of the model on screen is the page of the address; the one shown last is kept with the view settings. */
    const showView = (next: ModelView) => {
        const settings = { ...view, view: next };
        setView(settings);
        saveView(settings);
        void navigate({ to: `/${next}`, search: true });
    };
    const showRef = useRef(showView);
    showRef.current = showView;
    const viewsRef = useRef(views);
    viewsRef.current = views;
    // the keys 1 to 3 switch the view, except while typing or choosing in a field
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement;
            const next = viewsRef.current[Number(event.key) - 1];
            if (!next || event.ctrlKey || event.metaKey || event.altKey || target.closest('input, select, textarea, [contenteditable]')) return;
            showRef.current(next.id);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    /** Opens an element's source in the host's editor (on the user's request; the canvas selection stays here). */
    const openSource = host?.openSource && ((qn: string) => {
        const location = snapshot?.locations[qn];
        if (location) host.openSource!(location);
    });

    /** Opens a model file at a line in the host's editor, where it offers one. */
    const openFile = (path: string, line?: number) => {
        const file = snapshot?.files.find(f => f.path === path);
        if (!file || !host?.openSource) return;
        const offset = line ? lineOffset(file.text, line) : 0;
        host.openSource({ uri: file.uri, start: offset, end: offset });
    };

    // the Appling extension's CodeLens: from code back to its element
    const selectRef = useRef(select);
    selectRef.current = select;
    useEffect(() => { host?.onCodeElement?.(qn => selectRef.current(qn)); }, []);

    // The actions of agent sessions (ide_act): open and reveal select, highlight marks elements on the canvas.
    act.current = (a: SessionAct) => {
        if (a.action === 'highlight') setHighlights(current => ({ ...current, [a.session]: a.elements ?? [] }));
        if ((a.action === 'open' || a.action === 'reveal') && a.elements?.[0]) select(a.elements[0]);
        else if (a.action === 'open' && a.file) openFile(a.file, a.line);
    };

    const sessionMarks = useMemo(() => {
        const repo = snapshot && decodeURIComponent(snapshot.root.replace('file://', ''));
        return sessions.filter(s => s.repo === repo).flatMap(s => [...s.claims.elements, ...highlights[s.id] ?? []].map((element): SessionMark => ({ element, color: s.color, label: s.label ?? s.name, session: s.id })));
    }, [sessions, highlights, snapshot]);

    // The host's side panels: what they show, sent after the changes settle, and what they ask.
    useEffect(() => {
        if (!snapshot || !host?.panels) return;
        const timer = setTimeout(() => host.panels!({
            snapshot: { ...snapshot, files: snapshot.files.map(({ uri, path }) => ({ uri, path })) },
            selected, live, sessions, view, modelView,
            review: { on: reviewing, rev, marked, revisions, result: review && (review.ok ? { ok: true, commit: review.commit, diff: review.diff, files: review.files } : review) }
        }), 50);
        return () => clearTimeout(timer);
    }, [snapshot, selected, live, sessions, view, modelView, reviewing, rev, marked, revisions, review]);
    const panelAction = useRef<(action: PanelAction) => void>(() => undefined);
    /** What the host asked for before the model was there. */
    const early = useRef<PanelAction>(undefined);
    const loaded = !!index && ready;
    panelAction.current = action => {
        if (!loaded) return void (early.current = action);
        switch (action.type) {
            case 'select': return select(action.qn);
            case 'reveal': return reveal(action.qn);
            case 'show': return showView(action.view);
            case 'filter': {
                const next = { ...view, hidden: action.hidden };
                setView(next);
                return void saveView(next);
            }
            case 'search': return void window.dispatchEvent(new Event('appling-search'));
            case 'textDiff': return textDiff(action.qn);
            case 'review':
                if (action.on !== undefined) setReviewing(action.on);
                if (action.rev !== undefined && action.rev !== rev) { setReview(undefined); setRev(action.rev); }
                if (action.marked !== undefined) setMarked(action.marked);
        }
    };
    useEffect(() => { host?.onPanelAction?.(action => panelAction.current(action)); }, []);
    useEffect(() => {
        if (loaded && early.current) panelAction.current(early.current);
        early.current = undefined;
    }, [loaded]);

    if (!snapshot || !index || !canvasIndex || !ready) return undefined;
    const block = release && `since_v${release.version.replaceAll('.', '_')}`;
    const pending = block ? snapshot.graph.nodes.filter(n => n.kind === 'Migration' && n.qn.endsWith(`.${block}`)) : [];
    const steps = pending.reduce((count, m) => count + ((m.props.steps as string[] | undefined)?.length ?? 0), 0);
    const watched = watching ? agentViews[watching] : undefined;
    const inspecting = !!element;
    const openTasks = snapshot.tasks.filter(t => t.status !== 'done').length;
    const name = decodeURIComponent(snapshot.root).split('/').pop() ?? 'model';
    return {
        snapshot, index, canvasIndex, canvasChanges, view, views, modelView, name, release, pending, steps, sessions, sessionMarks, openTasks,
        selected, element, onPage, page, anchor, selectedChange, inspecting, chain, diagrams, board, watched, watching, agentViews, step,
        actor, setActor, select, open, close, collapse, toggleDiagram, setSelected, setBoard, setStep, watch, find, showView, openSource, openFile,
        resets, resetCanvas,
        changeView: (next: ViewSettings) => { setView(next); saveView(next); }
    };
}

export type Workspace = NonNullable<ReturnType<typeof useWorkspaceState>>;

const WorkspaceContext = createContext<Workspace | undefined>(undefined);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
    const workspace = useWorkspaceState();
    if (!workspace) return <div className="loading">Loading the model</div>;
    return <WorkspaceContext value={workspace}>{children}</WorkspaceContext>;
}

export function useWorkspace(): Workspace {
    return use(WorkspaceContext)!;
}

function lineOffset(text: string, line: number): number {
    let offset = 0;
    for (let i = 1; i < line && offset >= 0; i++) offset = text.indexOf('\n', offset) + 1 || text.length;
    return offset;
}
