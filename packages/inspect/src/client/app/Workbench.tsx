import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Drawer } from '@base-ui/react/drawer';
import { Glyph } from '@appling/viz/canvas';
import { AgentCanvas, AgentStrip } from '../agents/AgentView.js';
import { DiagramDrawer, diagramOf } from '../diagrams/DiagramDrawer.js';
import { Inspector, type InspectorProps } from '../inspector/Inspector.js';
import { StackDrawer } from './StackDrawer.js';
import { useWorkspace } from './workspace.js';

/** What lies over the canvas: a press on it is no press outside a drawer. */
const OVER = '.drawer-stack, [role=toolbar], .levels, .agent-strip, .task-board';

/** The least width of the view left of the drawers at which it is still worth working in: below it the drawers are a carousel over a backdrop. */
const ROOM = 280;

/** How long a drawer takes to slide in or out (`--drawer-motion` in inspector.css), with a margin. */
const MOTION = 420;

/** The width up to which the drawers are pages of a sheet (the phone block of inspector.css). */
const PHONE = '(max-width: 720px)';

/** The items plus the ones that just went, marked as leaving for as long as they take to slide out. */
function useLingering<T extends { key: string }>(items: T[]): (T & { leaving?: boolean })[] {
    const [gone, setGone] = useState<T[]>([]);
    const before = useRef(items);
    const here = (was: T) => items.some(item => item.key === was.key);
    // what went in this very render stays drawn, or it would unmount before it could slide out
    const left = before.current.filter(was => !here(was) && !gone.includes(was));
    useEffect(() => {
        before.current = items;
        if (!left.length) return;
        setGone(gone => [...gone, ...left]);
        setTimeout(() => setGone(gone => gone.filter(item => !left.includes(item))), MOTION);
    });
    return [...items, ...[...gone, ...left].filter(was => !here(was)).map(item => ({ ...item, leaving: true }))];
}

/** What the inspectors of the stack do, the same functions for every render: they read the workspace of the latest one. */
interface StackActions {
    open(at: number, qn: string): void;
    close(at: number): void;
    openSource?(qn: string): void;
}

/** The inspector at a place of the stack, drawn again only when what it shows changes, so a new drawer leaves the others as they are. */
const StackInspector = memo(function StackInspector({ at, actions, ...props }: Omit<InspectorProps, 'onSelect' | 'onClose' | 'onOpenSource'> & { at: number, actions: StackActions }) {
    return <Inspector {...props} onSelect={picked => actions.open(at, picked)} onClose={() => actions.close(at)} onOpenSource={actions.openSource} />;
});

/**
 * The area of every view: the view itself, or the view of an agent session while the user watches one, with the
 * stack of drawers at its right over it. The stack starts with the inspector of the selected element. A link in an
 * inspector or an element of a diagram opens its inspector right of it, and the tab at the right edge of the
 * inspector of a use case or a machine opens its diagram between the two. The stack scrolls once it is wider than
 * the area. A drawer grows out of nothing and shrinks back into it, so the ones beside it glide aside.
 */
export function Workbench({ children }: { children: ReactNode }) {
    const w = useWorkspace();
    const latest = useRef(w);
    latest.current = w;
    const sources = !!w.openSource;
    const actions = useMemo((): StackActions => ({
        open: (at, qn) => latest.current.open(at, qn),
        close: at => latest.current.close(at, false),
        openSource: sources ? qn => latest.current.openSource?.(qn) : undefined
    }), [sources]);
    /** The canvas area and in it the stack, in which the drawers lie. */
    const [area, setArea] = useState<HTMLElement | null>(null);
    const [stack, setStack] = useState<HTMLElement | null>(null);
    const last = w.chain.length - 1;
    /** Whether the drawers leave too little of the view to work in, which depends on the width of the window. */
    const [crowded, setCrowded] = useState(false);
    useEffect(() => {
        if (!area || !stack) return;
        const measure = new ResizeObserver(() => setCrowded(area.clientWidth - stack.clientWidth < ROOM));
        measure.observe(area);
        measure.observe(stack);
        return () => measure.disconnect();
    }, [area, stack]);
    // a new inspector comes in at the right end: the stack stays at that end while the drawer grows
    useEffect(() => {
        if (!stack) return;
        const until = performance.now() + 2 * MOTION;
        let frame = requestAnimationFrame(function follow(now) {
            stack.scrollLeft = stack.scrollWidth;
            if (now < until) frame = requestAnimationFrame(follow);
        });
        return () => cancelAnimationFrame(frame);
    }, [stack, w.chain.map(entry => entry.raw).join(' ')]);
    // on a phone the drawers are pages: the inspector the stack rests at is the one the canvas shows
    useEffect(() => {
        if (!stack) return;
        let rest: ReturnType<typeof setTimeout>;
        const paged = () => {
            clearTimeout(rest);
            rest = setTimeout(() => {
                if (!matchMedia(PHONE).matches) return;
                const middle = stack.getBoundingClientRect().left + stack.clientWidth / 2;
                const on = [...stack.querySelectorAll<HTMLElement>('.inspector-drawer')].find(drawer => { const box = drawer.getBoundingClientRect(); return box.left <= middle && middle < box.right; });
                if (on) latest.current.page(Number(on.dataset.at));
            }, 120);
        };
        stack.addEventListener('scroll', paged);
        return () => { clearTimeout(rest); stack.removeEventListener('scroll', paged); };
    }, [stack]);
    /**
     * A drawer closes by its own controls. A press on the canvas closes every drawer but the first inspector, one on another drawer, a
     * toolbar or the header closes nothing, and Escape closes only the drawer at the right end.
     */
    const closing = (close: () => void, end: boolean): Drawer.Root.Props['onOpenChange'] => (next, details) => {
        const target = details.event.target as Element | null;
        const aside = details.reason === 'outside-press' && !(target && area?.contains(target) && !target.closest(OVER));
        // focus that moves on, into another drawer or the header, closes nothing either
        if (aside || details.reason === 'focus-out' || (details.reason === 'escape-key' && !end)) details.cancel();
        else if (details.reason === 'outside-press') w.collapse();
        else if (!next) close();
    };
    const drawers = useLingering(w.chain.flatMap(({ raw, qn, anchor }, at) => {
        const tab = diagramOf(w.index, qn);
        const drawn = !!tab && w.diagrams.includes(at);
        const entry = { at, qn, anchor, tab, drawn, next: w.chain[at + 1], end: at === last };
        return [
            ...w.inspecting || tab ? [{ ...entry, key: `inspector ${at} ${raw}`, diagram: false }] : [],
            ...drawn ? [{ ...entry, key: `diagram ${at} ${raw}`, diagram: true }] : []
        ];
    }));
    return (
        <main className="canvas-area" ref={setArea}>
            {w.watched?.show
                ? <AgentCanvas key={w.watched.session} index={w.canvasIndex} view={w.watched} session={w.sessions.find(s => s.id === w.watched!.session)} settings={w.view} selected={w.element} changes={w.canvasChanges} at={w.step} onStep={w.setStep} onSelect={w.select} onClose={() => w.watch()} onOpenFile={w.openFile} />
                : children}
            <AgentStrip views={Object.values(w.agentViews)} sessions={w.sessions} watching={w.watching} onWatch={w.watch} />
            {w.inspecting && <div className="inspector-space" />}
            {/* drawers that crowd the view out are a carousel over a backdrop, and a press on the backdrop closes all but the first */}
            <div className="drawer-backdrop" data-on={(crowded && w.chain.length + w.diagrams.length > 1) || undefined} onClick={w.collapse} />
            <div className="drawer-stack" ref={setStack} />
            {drawers.map(({ key, diagram, at, qn, anchor, tab, drawn, next, end, leaving }) => diagram
                ? <DiagramDrawer key={key} open={!leaving} index={w.index} qn={qn} stack={stack} at={at} selected={next?.qn} onOpenChange={closing(() => w.close(at, true), end)} onSelect={picked => w.open(at, picked)} />
                : (
                    <StackDrawer key={key} open={!leaving} stack={stack} onOpenChange={closing(() => w.close(at, false), end && !drawn)}>
                            <Drawer.Popup className="inspector-drawer" aria-label="Inspector" data-at={at} style={{ order: 2 * at }}>
                                {w.inspecting && <StackInspector index={w.index} qn={qn} anchor={anchor} linked={next?.raw} change={end ? w.selectedChange : undefined} at={at} actions={actions} />}
                                {tab && (
                                    <button className="diagram-tab" aria-expanded={drawn} onClick={() => w.toggleDiagram(at)}>
                                        <Glyph name={drawn ? 'chevrons-left' : 'chevrons-right'} size={18} />
                                        <span>{tab.label}</span>
                                    </button>
                                )}
                            </Drawer.Popup>
                    </StackDrawer>
                ))}
        </main>
    );
}
