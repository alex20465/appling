import { memo, useCallback, useEffect, useMemo, useRef, useState, createElement } from 'react';
import { FRAME, ROW, bandsOf, layoutTree, type Placed } from '../layout.js';
import { tierOf } from '@appling/model/tier';
import type { Bubble } from '../protocol.js';
import type { ImplementationState } from '@appling/model/implementation';
import { anchorOf, changeMarks, modelPulse, growTree, hiddenModules, IMPLEMENTATION_LABELS, implementationMarks, sessionMarks, kindLabel, LENSES, modulesOf, plural, levelId, peers, revealPath, revealSettings, sideId, trailOf, updatedDeclarations, type GraphIndex, type Lens, type MarkedChanges, type SessionMark, type Side, type TreeNode, type ViewSettings } from '../views.js';
import { BubbleView, LooseBubbles, memberOf, type BubbleStep } from './Bubble.js';
import { iconFor, iconOf, type Icon } from '../icons.js';
import { Checkbox } from '@base-ui/react/checkbox';
import { Drawer } from '@base-ui/react/drawer';
import { Popover } from '@base-ui/react/popover';
import { Switch } from '@base-ui/react/switch';
import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { Glyph } from './Glyph.js';
import { Tip } from './Tip.js';
import { joins, pathOf, sproutDelays, traces } from './plant.js';
import { play, setSound, soundOn } from './sound.js';
import { storedFlag, storeFlag } from './stored.js';

interface CanvasProps {
    index: GraphIndex;
    /** The seed's label, such as the workspace folder. */
    name?: string;
    /** Elements or modules to draw one after another, each unfolded in place; when given, the tree draws only their trails. */
    focus?: string[];
    /** The focused elements stay folded: only their trails, without what uses them. */
    folded?: boolean;
    selected?: string;
    settings: ViewSettings;
    bubbles?: Bubble[];
    /** Elements added, changed and removed, such as since the session started or a model diff; their declarations are marked, removed ones (when the index has them, see `withRemoved` in `@appling/model/diff`) ghosted. */
    changes?: MarkedChanges;
    /** Elements agent sessions claimed or highlighted: their declarations get a ring in the session's colour. */
    sessions?: SessionMark[];
    /** How far each element is implemented (`@appling/model/implementation`): declarations and modules get a dot and a tag in the colour of their rolled up state. */
    implementation?: Record<string, { state: ImplementationState }>;
    /** The place of the shown bubble among all, for its back and next buttons. */
    step?: BubbleStep;
    /** More buttons in the bottom bar, such as one that opens a panel over the canvas (`pressed` while it is open). */
    buttons?: { label: string, icon?: string, pressed?: boolean, run(): void }[];
    onSelect(qn: string): void;
    onSettings(settings: ViewSettings): void;
    onOpenFile?(file: string, line: number): void;
}

export interface Camera {
    x: number;
    y: number;
    k: number;
}

/** The farthest zoom: a phone stays where the names on the chips can still be read. */
const least = () => matchMedia(PHONE).matches ? 0.6 : 0.15;

/** The camera zoomed by a factor, within its limits, around a point of the canvas that stays where it is. */
export function scaled(c: Camera, factor: number, px: number, py: number): Camera {
    const k = Math.min(2.5, Math.max(least(), c.k * factor));
    return { k, x: px - (px - c.x) * (k / c.k), y: py - (py - c.y) * (k / c.k) };
}

/** Half the height of the chip of each node type: every node of a type has one size, the tier shows in its outline. */
const HALF: Record<TreeNode['type'], number> = { seed: 34, module: 26, element: 48 };
/** Half the height of the head of an element's chip, with its icon and texts; its level buttons stand below it. */
const HEAD = 26;
/** A chip from its left to its right, around the node's place where the traces meet it: a cell of `CELL` on the left for the icon, the texts right of it. Inside the slots of `layout.ts`. */
const WIDE: Record<TreeNode['type'], number> = { seed: 34, module: 116, element: 116 };
const CELL = 48;
/** The corner radius of a chip. */
const CORNER = 12;
/** How far the icon cell and the level buttons stand inside the outline; their corners are round by `CORNER - INSET`, so they run along it. */
const INSET = 6;

function radius(node: TreeNode): number {
    return HALF[node.type];
}
/** The widest a bubble grows, and how long the camera takes to glide to a new place. */
const BUBBLE = 520;
const GLIDE = 500;

/** Below this zoom the texts of a chip are too small to read: chips are drawn without them, their icon and level buttons. */
const FAR = 0.4;

/** The part of the plane the scene draws, in its coordinates, and whether it is drawn from far. */
interface Reach { left: number, right: number, top: number, bottom: number, far: boolean }

/**
 * The reach for this camera on a canvas of this size: the view and half a view on every side. It stays while the
 * view is inside it and it is not far more than the view, so a pan redraws the scene only now and then.
 */
function reaching(reach: Reach | undefined, c: Camera, width: number, height: number): Reach | undefined {
    if (!width || !height) return reach;
    const [left, top, right, bottom] = [-c.x / c.k, -c.y / c.k, (width - c.x) / c.k, (height - c.y) / c.k];
    const far = c.k < FAR;
    const [w, h] = [right - left, bottom - top];
    if (reach && reach.far === far && left >= reach.left && right <= reach.right && top >= reach.top && bottom <= reach.bottom && reach.right - reach.left < 4 * w) return reach;
    return { left: left - w / 2, right: right + w / 2, top: top - h / 2, bottom: bottom + h / 2, far };
}

/**
 * From so many nodes on, the plant stands still: no sprouting, settling or shrinking. Chrome lays out the whole SVG on
 * every frame of a moving chip, which a large pyramid cannot afford.
 */
const STILL = 150;
/** How long the camera rests before the drawing follows it; until then the compositor moves the drawn picture. */
const SETTLE = 150;

/** While updates are followed, how long the canvas stays on one updated declaration before it moves to the next. */
const VISIT = 1600;
const FOLLOW_KEY = 'appling.canvas.follow';
/** The zoom a visited declaration is framed at, close enough to read its chip at a glance. */
const CLOSE = 1.5;
/** The widths at which the canvas is laid out for a phone (canvas.css). */
const PHONE = '(max-width: 720px)';

/** How long a folded node takes to shrink back into the node it hangs from (`.leaving` in canvas.css). */
const FOLD = 380;

type Drawn = Placed & { leaving?: boolean };

/** A wave of rings around a node: it opened, folded, was added or changed. */
interface Ripple {
    key: number;
    id: string;
    kind: 'unfold' | 'fold' | 'touch' | 'added' | 'changed';
}

/** The levels from the top of the pyramid down, each with its number. */
/** How much of the model the canvas draws, by tier: the tier, its label and what it adds. */
const TIER_CHOICES = [['core', 'Core', 'What the business runs on'], ['supporting', 'Supporting', 'And what it needs'], ['peripheral', 'Peripheral', 'And housekeeping'], ['internal', 'Everything', 'And internals']] as const;

const LEVELS = (Object.keys(LENSES) as Lens[]).map((lens, i) => ({ lens, level: i + 1 })).reverse();
/** What the level rail takes on the left of the canvas. */
const RAIL = 72;
/** How far a module's frame reaches above and below the middle of its band. */
const FRAME_HALF = 66;

/**
 * The outline of a node: a box with round corners around the node's place. Its icon cell and level buttons are
 * drawn inside it, never as lines of the outline, so a dashed or thick outline stays one even line.
 */
function outline(node: Pick<TreeNode, 'type'>): string {
    const [h, w] = [HALF[node.type], WIDE[node.type]];
    const r = CORNER;
    const arc = `A ${r} ${r} 0 0 1`;
    return `M ${r - w} ${-h} H ${w - r} ${arc} ${w} ${r - h} V ${h - r} ${arc} ${w - r} ${h} H ${r - w} ${arc} ${-w} ${h - r} V ${r - h} ${arc} ${r - w} ${-h} Z`;
}

/** The sides of a declaration, the upper one first, as its level buttons stand. */
const SIDES: Side[] = ['up', 'down'];

/**
 * The nodes placed now plus those placed before and no more, moved onto the nearest of their ancestors that stays.
 * All in one list in the order drawn before: React remounts a node that changes lists and moves one met out of
 * order, and either way its transition is lost.
 */
function folding(before: Placed[], now: Map<string, Placed>): Drawn[] {
    const kept = before.flatMap((p): Drawn[] => {
        if (now.has(p.node.id)) return [now.get(p.node.id)!];
        let stays = p.parent;
        while (stays && !now.has(stays.node.id)) stays = stays.parent;
        const to = stays && now.get(stays.node.id)!;
        return to ? [{ ...p, x: to.x, y: to.y, parent: to, leaving: true }] : [];
    });
    const drawn = new Set(before.map(p => p.node.id));
    return [...kept, ...[...now.values()].filter(p => !drawn.has(p.node.id))];
}

/** The letter of a change on its circle, as Source Control marks files. */
const CHANGE_LETTERS: Record<string, string> = { added: 'A', changed: 'M', removed: 'D' };

/**
 * The model as a pyramid of five bands, one per level: the modules frame the declarations of the entry level, and
 * every declaration unfolds upwards to what rests on it and downwards to what it rests on. Only what you unfold is drawn.
 */
export function ModelCanvas({ index, name, focus, folded, selected, settings, bubbles = [], changes, sessions, implementation, buttons = [], onSelect, onSettings, onOpenFile, step }: CanvasProps) {
    const box = useRef<HTMLDivElement>(null);
    const drag = useRef<{ x: number, y: number, moved: boolean }>(undefined);
    /** The pointers that are down, for the pinch of two fingers. */
    const fingers = useRef(new Map<number, { x: number, y: number }>());
    const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, k: 1 });
    const seen = useRef(camera);
    seen.current = camera;
    const [size, setSize] = useState({ width: 0, height: 0 });
    useEffect(() => {
        const element = box.current!;
        const measure = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
        measure.observe(element);
        return () => measure.disconnect();
    }, []);
    const glide = useRef<number>(undefined);
    const [current, setCurrent] = useState('~');
    const [start] = useState(() => initial(index, settings, focus, folded));
    const [unfolded, setUnfolded] = useState(start.unfolded);
    const [trail, setTrail] = useState(start.trail);
    const [fitting, setFitting] = useState(true);
    /** Whether the drawer with the tools of the canvas is open, which a phone has for its toolbar. */
    const [tools, setTools] = useState(false);
    /** The node a press on a phone selected, kept in the middle of the canvas while the inspector's sheet takes its room. */
    const centred = useRef<string>(undefined);
    /** Counts the presses, so one on the node that is current already centres it again. */
    const [pressed, setPressed] = useState(0);
    /** The node whose children just grew, to bring into view once they are placed. */
    const [follow, setFollow] = useState<{ id: string, close?: boolean } | undefined>(start.last ? { id: start.last } : undefined);

    const hidden = settings.hidden ?? [];
    const modules = useMemo(() => modulesOf(index), [index]);
    const out = useMemo(() => hiddenModules(index, settings), [index, settings]);
    /** How many filters hold something back: the hidden kinds and modules and a tier below everything. */
    const filtered = hidden.length + out.length + ((settings.tier ?? 'internal') === 'internal' ? 0 : 1);
    const tree = useMemo(() => growTree(index, settings, unfolded, name, trail), [index, settings, unfolded, name, trail]);
    const entry = LEVELS.find(l => l.lens === settings.lens)!.level;
    const placed = useMemo(() => layoutTree(tree, entry), [tree, entry]);
    const still = placed.length > STILL;
    /** The camera a still plant was painted for: it is too much to paint per step of the camera, so while the camera moves the svg is moved as a picture (`moving`), and Chrome paints it anew only once the camera rests. */
    const [rested, setRested] = useState(camera);
    useEffect(() => {
        if (!still || camera === rested) return;
        const rest = setTimeout(() => setRested(camera), SETTLE);
        return () => clearTimeout(rest);
    }, [still, camera, rested]);
    const painted = still ? rested : camera;
    const ratio = camera.k / painted.k;
    const moving = camera === painted ? undefined : { transform: `translate(${camera.x - painted.x * ratio}px, ${camera.y - painted.y * ratio}px) scale(${ratio})` };
    const [reach, setReach] = useState<Reach>();
    // a zoom keeps what is drawn until the camera rests, a pan draws what comes into reach as it goes
    const next = camera.k === painted.k ? reaching(reach, camera, size.width, size.height) : reach;
    if (next !== reach) setReach(next);
    const byId = useMemo(() => new Map(placed.map(p => [p.node.id, p])), [placed]);
    const bands = useMemo(() => new Map(bandsOf(placed).map(band => [band.level, band])), [placed, entry]);
    // folded nodes shrink back into the nearest node that stays, then go (same keys, so the transition runs)
    const previous = useRef<Placed[]>([]);
    const [settled, setSettled] = useState(placed);
    const folds = useMemo(() => folding(previous.current, byId), [placed]);
    const leaving = folds.some(p => p.leaving);
    useEffect(() => {
        previous.current = placed;
        if (!leaving) return;
        const timer = setTimeout(() => setSettled(placed), FOLD);
        return () => clearTimeout(timer);
    }, [placed]);
    const drawing: Drawn[] = leaving && settled !== placed ? folds : placed;
    const sprouted = useRef(new Map<string, number>());
    const delays = useMemo(() => sproutDelays(placed, sprouted.current), [placed]);
    useEffect(() => { sprouted.current = delays; }, [delays]);
    const [ripples, setRipples] = useState<Ripple[]>([]);
    const wave = (waves: Omit<Ripple, 'key'>[]) => setRipples(now => [...now, ...waves.map((w, i) => ({ ...w, key: (now.at(-1)?.key ?? 0) + 1 + i }))].slice(-12));
    const [sound, setSoundOn] = useState(soundOn);
    /** Whether the canvas selects what a model update added or changed, one declaration after another (`visits`, every `VISIT` ms). */
    const [following, setFollowing] = useState(() => storedFlag(FOLLOW_KEY, false));
    const visits = useRef<string[]>([]);
    /** The declaration the last visit selected, which the camera frames close enough to read. */
    const visited = useRef<string>(undefined);
    const visiting = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(visiting.current), []);

    /** A new model sends a wave from every drawn element it added or changed, with one soft sound for all. */
    const known = useRef(index);
    useEffect(() => {
        const before = known.current;
        known.current = index;
        if (before === index) return;
        if (following) {
            visits.current.push(...updatedDeclarations(before, index).filter(qn => !visits.current.includes(qn)));
            if (!visiting.current) visit();
        }
        const pulse = modelPulse(before, index, placed.flatMap(p => p.node.qn ? [p.node.qn] : []));
        if (!pulse.size) return;
        wave(placed.flatMap(p => pulse.has(p.node.qn!) ? [{ id: p.node.id, kind: pulse.get(p.node.qn!)! }] : []));
        play([...pulse.values()].includes('added') ? 'added' : 'changed');
    }, [index]);
    const chosen = selected && index.declaration(selected);
    const related = useMemo(() => new Set(chosen && index.nodes.has(chosen) ? peers(index, chosen) : []), [index, chosen]);
    const counts = useMemo(() => Map.groupBy(index.graph.nodes.filter(n => index.declaration(n.qn) === n.qn), n => n.kind), [index]);
    const marks = useMemo(() => changes ? changeMarks(index, changes, true) : new Map<string, string>(), [index, changes]);
    const claimed = useMemo(() => sessions?.length ? sessionMarks(index, sessions) : new Map<string, SessionMark>(), [index, sessions]);
    const implemented = useMemo(() => implementation ? implementationMarks(index, implementation) : new Map<string, ImplementationState>(), [index, implementation]);

    const replant = () => {
        const next = initial(index, settings, focus, folded);
        setUnfolded(next.unfolded);
        setTrail(next.trail);
        setCurrent(next.last ?? '~');
        // the shown bubble places the camera itself
        if (next.last && !bubbles.length) setFollow({ id: next.last });
        else if (!next.last) setFitting(true);
    };

    // while rendering, so no frame draws the new lens or focus with the old tree
    const planted = useRef({ lens: settings.lens, focus });
    if (planted.current.lens !== settings.lens || planted.current.focus !== focus) {
        planted.current = { lens: settings.lens, focus };
        replant();
    }

    /** A selection from the text, the search or the inspector unfolds the tree to its declaration when the lens has it. */
    useEffect(() => {
        if (!selected || focus || byId.get(current)?.node.qn === chosen) return;
        const path = revealPath(index, settings, selected);
        if (!path.length) return;
        const next = new Set([...unfolded, ...path]);
        const found = find(growTree(index, settings, next, name), node => node.type !== 'seed' && node.qn === chosen);
        setUnfolded(next);
        if (found) {
            setCurrent(found.id);
            // a phone centres it, unless a press on the canvas itself led here (it closes the inspectors right of the first)
            const phone = matchMedia(PHONE).matches;
            centred.current = phone && !drag.current ? found.id : undefined;
            if (!phone) setFollow({ id: found.id, close: visited.current === chosen });
        }
    }, [selected, settings.lens, settings.tier, settings.hidden, settings.hiddenModules]);

    /** Moves the camera there smoothly, so the eye can follow; a pan or zoom by hand stops it. */
    const move = useCallback((to: Camera) => {
        cancelAnimationFrame(glide.current!);
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setCamera(to);
        const [from, start] = [seen.current, performance.now()];
        const step = (now: number) => {
            const t = Math.min(1, (now - start) / GLIDE);
            const e = 1 - (1 - t) ** 3;
            setCamera({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k + (to.k - from.k) * e });
            if (t < 1) glide.current = requestAnimationFrame(step);
        };
        glide.current = requestAnimationFrame(step);
    }, []);

    /** Frames these nodes between the toolbars and right of the level rail, never closer than `most`. */
    const frame = useCallback((nodes: Placed[], most: number) => {
        const element = box.current;
        if (!element || !nodes.length) return;
        const xs = nodes.flatMap(p => [p.x - WIDE[p.node.type] - 8, p.x + WIDE[p.node.type] + 8]);
        const ys = nodes.flatMap(p => [p.y - radius(p.node) - 16, p.y + radius(p.node) + (p.node.type === 'seed' ? 80 : 24)]);
        const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        const [width, height] = [element.clientWidth - RAIL, element.clientHeight - 80];
        const k = Math.max(matchMedia(PHONE).matches ? least() : 0, Math.min(most, (width / (right - left)) * 0.94, (height / (bottom - top)) * 0.94));
        move({ k, x: RAIL + width / 2 - ((left + right) / 2) * k, y: 30 + height / 2 - ((top + bottom) / 2) * k });
    }, []);

    const fit = useCallback(() => frame(placed, 1.1), [frame, placed]);

    useEffect(() => {
        if (!fitting) return;
        setFitting(false);
        fit();
    }, [fitting, fit]);

    useEffect(() => {
        const node = centred.current && byId.get(centred.current);
        if (!node || !size.width) return;
        // a declaration comes as close as its chip is readable at, or stays as close as it is
        const k = node.node.type === 'element' ? Math.max(seen.current.k, Math.min(1, (size.width - 32) / (2 * WIDE.element))) : seen.current.k;
        move({ k, x: size.width / 2 - node.x * k, y: size.height / 2 - node.y * k });
    }, [current, pressed, size.width, size.height]);

    /**
     * After a node grew or folded, keep it and its children in view: pan to them, and zoom out only when they do not fit.
     */
    useEffect(() => {
        // a follow set while the tree changes waits for the layout that places its node
        const node = follow && byId.get(follow.id);
        const element = box.current;
        if (!node || !element) return;
        setFollow(undefined);
        if (follow.close) return frame([node], CLOSE);
        const group = [node, ...placed.filter(p => p.parent === node)];
        const inside = group.every(p => {
            const [x, y] = [camera.x + p.x * camera.k, camera.y + p.y * camera.k];
            return x - 120 * camera.k > RAIL && x + 120 * camera.k < element.clientWidth - 20 && y > 40 && y < element.clientHeight - 50;
        });
        if (!inside) frame(group, camera.k);
    }, [follow, placed]);

    /** Wheel zoom around the pointer; React's wheel listener is passive, so the page would scroll too. */
    useEffect(() => {
        const element = box.current!;
        const wheel = (event: WheelEvent) => {
            event.preventDefault();
            cancelAnimationFrame(glide.current!);
            const rect = element.getBoundingClientRect();
            const [px, py] = [event.clientX - rect.left, event.clientY - rect.top];
            setCamera(c => scaled(c, Math.exp(-event.deltaY * 0.0015), px, py));
        };
        element.addEventListener('wheel', wheel, { passive: false });
        return () => element.removeEventListener('wheel', wheel);
    }, []);

    const zoom = (factor: number) => setCamera(c => scaled(c, factor, box.current!.clientWidth / 2, box.current!.clientHeight / 2));

    /** A finger or the button left: the finger that stays pans on from where it is, and never clicks. */
    const lift = (event: React.PointerEvent) => {
        fingers.current.delete(event.pointerId);
        const [rest] = fingers.current.values();
        if (rest) drag.current = { ...rest, moved: true };
        else setTimeout(() => { drag.current = undefined; });
    };

    /** Folds what these ids opened and everything under these nodes. */
    const fold = (keys: string[], under: string[], stay: string[] = []) => {
        const below = (id: string) => under.some(node => id.startsWith(`${node}/`) || id.startsWith(`${node}^`));
        setUnfolded(new Set([...[...unfolded].filter(id => !keys.includes(id) && !below(id)), ...stay]));
        setTrail(new Set([...trail].filter(id => !(keys.includes(id) && id.includes('^')) && !below(id))));
    };

    /** A click selects the node, so the inspector shows it; on a module it also unfolds or folds its frame. */
    const press = (node: TreeNode) => {
        if (drag.current?.moved) return;
        setCurrent(node.id);
        centred.current = matchMedia(PHONE).matches ? node.id : undefined;
        setPressed(pressed + 1);
        onSelect(node.qn!);
        if (node.type !== 'module' || node.count === 0) return wave([{ id: node.id, kind: 'touch' }]);
        setFollow({ id: node.id });
        if (node.children) fold([node.id], [node.id]);
        else setUnfolded(new Set([...unfolded, node.id]));
        const kind = node.children ? 'fold' : 'unfold';
        wave([{ id: node.id, kind }]);
        play(kind, { count: node.count, depth: 1, gesture: true });
    };

    /** A click on a level button unfolds what the declaration leads to on that level, or folds it again; the other levels of that side stay as they are. */
    const grow = (node: TreeNode, side: Side, level: number) => {
        if (drag.current?.moved) return;
        centred.current = undefined;
        setCurrent(node.id);
        setFollow({ id: node.id });
        const choices = node.choices![side]!;
        const choice = choices.find(c => c.level === level)!;
        const rest = choices.filter(c => c.open && c !== choice).map(c => levelId(node.id, side, c.level));
        if (choice.open) fold([levelId(node.id, side, level), ...rest.length ? [] : [sideId(node.id, side)]], (node.children ?? []).filter(child => child.side === side && child.level === level).map(child => child.id), rest);
        else setUnfolded(new Set([...unfolded, sideId(node.id, side), ...rest, levelId(node.id, side, level)]));
        const kind = choice.open ? 'fold' : 'unfold';
        wave([{ id: node.id, kind }]);
        play(kind, { count: choice.count, depth: node.id.split('/').length - 1, gesture: true });
    };

    /** Selects the next updated declaration that still exists, drawn where it is or revealed like a search finds it, then waits before the one after. */
    const visit = () => {
        let qn = visits.current.shift();
        while (qn && !index.nodes.has(qn)) qn = visits.current.shift();
        visiting.current = qn ? setTimeout(() => handlers.current.visit(), VISIT) : undefined;
        visited.current = qn;
        if (!qn) return;
        const shown = drawn.get(qn);
        const reveal = revealSettings(index, settings, qn);
        if (shown) {
            setCurrent(shown.node.id);
            setFollow({ id: shown.node.id, close: true });
        } else if (reveal.lens !== settings.lens || reveal.tier !== settings.tier || reveal.hidden !== settings.hidden || reveal.hiddenModules !== settings.hiddenModules) onSettings(reveal);
        onSelect(qn);
    };

    const followUpdates = (on: boolean) => {
        storeFlag(FOLLOW_KEY, on);
        setFollowing(on);
        visits.current = [];
        clearTimeout(visiting.current);
        visiting.current = undefined;
    };

    // the scene is drawn once per change of the tree or the marks, never per frame of the camera: its handlers read the latest state through a ref
    const handlers = useRef({ press, grow, visit });
    handlers.current = { press, grow, visit };
    const onPress = useCallback((node: TreeNode) => handlers.current.press(node), []);
    const onGrow = useCallback((node: TreeNode, side: Side, level: number) => handlers.current.grow(node, side, level), []);

    const drawn = useMemo(() => new Map(placed.filter(p => p.node.type !== 'seed').reverse().map(p => [p.node.qn!, p])), [placed]);
    const anchored = useMemo(() => {
        const qns = new Set(drawn.keys());
        return bubbles.map(bubble => ({ bubble, anchor: index.nodes.has(bubble.target) ? anchorOf(index, bubble.target, qns) : undefined }));
    }, [bubbles, drawn, index]);

    /** The shown bubble makes the node it points at the current one; the camera glides only when the node or the room for its bubble below is out of view. */
    useEffect(() => {
        const anchor = anchored[0]?.anchor;
        const element = box.current;
        if (!anchor || !element) return;
        const p = drawn.get(anchor)!;
        setCurrent(p.node.id);
        const { x, y, k } = seen.current;
        const [left, top] = [x + p.x * k, y + p.y * k];
        if (k >= 0.6 && left > 60 && left < element.clientWidth - 60 && top > 110 && top < element.clientHeight - 280) return;
        const zoom = Math.max(k, 0.6);
        move({ k: zoom, x: element.clientWidth / 2 - p.x * zoom, y: Math.max(140, element.clientHeight * 0.35) - p.y * zoom });
    }, [bubbles[0], anchored[0]?.anchor]);

    /** The side of a level's block in the rail: a square as high as one row on screen, within what stays readable and out of the way. */
    const block = Math.max(28, Math.min(72, ROW * camera.k));
    const routed = useMemo(() => traces(drawing, radius), [drawing]);
    const joined = useMemo(() => joins(placed), [placed]);
    /** The nodes new in this layout: only they sprout, so a node that comes into reach again stands there at once. */
    const fresh = useMemo(() => new Set(placed.filter(p => !sprouted.current.has(p.node.id)).map(p => p.node.id)), [placed]);
    const extent = useMemo(() => placed.reduce(([lo, hi], p) => [Math.min(lo, p.x - p.width), Math.max(hi, p.x + p.width)], [0, 0]), [placed]);
    const scene = useMemo(() => {
        const within = (xs: number[], ys: number[]) => !reach || (Math.max(...xs) >= reach.left && Math.min(...xs) <= reach.right && Math.max(...ys) >= reach.top && Math.min(...ys) <= reach.bottom);
        const shown = (p: Drawn) => p.leaving || p.node.id === current || within([p.x - p.width / 2, p.x + p.width / 2], [p.y - FRAME_HALF, p.y + FRAME_HALF]);
        const seen = (points: [number, number][]) => within(points.map(([x]) => x), points.map(([, y]) => y));
        const here = byId.get(current) ?? byId.get('~')!;
        const lit = new Set(lineage(here).map(p => p.node.id));
        /** With a drawn declaration selected, what it is connected to stands out and the rest fades: the nodes its traces and joins lead to and those of its own level it belongs together with. */
        const picked = placed.find(p => p.node.type === 'element' && p.node.qn === chosen);
        const touches = (a: string, b: string) => !!picked && (a === picked.node.id || b === picked.node.id);
        const near = new Set(picked ? [
            picked.node.id,
            ...placed.filter(p => p.node.type === 'element' && p.parent?.node.type === 'element' && touches(p.node.id, p.parent.node.id)).flatMap(p => [p.node.id, p.parent!.node.id]),
            ...joined.filter(join => touches(join.from, join.to)).flatMap(join => [join.from, join.to]),
            ...placed.filter(p => related.has(p.node.qn!)).map(p => p.node.id)
        ] : []);
        const shade = (on: boolean) => picked ? on ? 'lit' : 'dim' : '';
        const stems = drawing.filter(p => routed.has(p.node.id)).map(p => ({ p, curve: routed.get(p.node.id)!, state: p.leaving ? 'leaving' : picked ? shade(touches(p.node.id, p.parent!.node.id)) : lit.has(p.node.id) ? 'lit' : '' }));
        return (
            <>
                {LEVELS.map(({ lens, level }) => <rect key={lens} className={`band${level === entry ? ' entry' : ''}`} x={extent[0] - 20000} width={extent[1] - extent[0] + 40000} y={bands.get(level)!.top} height={bands.get(level)!.bottom - bands.get(level)!.top} />)}
                {joined.filter(join => seen(join.points)).map(join => <path key={join.id} className={`branch join layer-${byId.get(join.from)?.node.layer} ${picked ? shade(touches(join.from, join.to)) : join.from === current || join.to === current ? 'lit' : ''}`} style={{ d: `path("${pathOf(join.points)}")`, strokeWidth: picked && touches(join.from, join.to) ? 2.4 : 1.4 } as React.CSSProperties} />)}
                {stems.filter(({ p, curve }) => p.leaving || seen(curve)).map(({ p, curve, state }) => (
                    <path key={`branch ${p.node.id}`} className={`branch layer-${p.parent!.node.layer} ${state}${fresh.has(p.node.id) ? '' : ' grown'}`} style={{ d: `path("${pathOf(curve)}")`, '--seedling': `path("${pathOf(curve.map(() => curve[0]))}")`, strokeWidth: state === 'lit' ? 2.4 : 1.4, animationDelay: `${delays.get(p.node.id) ?? 0}ms` } as React.CSSProperties} />
                ))}
                {ripples.map(ripple => {
                    const at = byId.get(ripple.id);
                    return at && (
                        <g key={ripple.key} className={`ripple ${ripple.kind}${at.node.layer ? ` layer-${at.node.layer}` : ''}`} style={{ transform: `translate(${at.x}px, ${at.y}px)` }}>
                            {[0, 1].map(i => <rect key={i} x={-WIDE[at.node.type] - 3} y={-radius(at.node) - 3} width={2 * WIDE[at.node.type] + 6} height={2 * radius(at.node) + 6} rx={CORNER + 3} onAnimationEnd={i ? () => setRipples(now => now.filter(r => r.key !== ripple.key)) : undefined} />)}
                        </g>
                    );
                })}
                {drawing.filter(p => p.node.type !== 'seed' && shown(p)).map(p => p.leaving ? <TreeItem key={p.node.id} placed={p} current={false} chosen={false} leaving onPress={ignore} onGrow={ignore} /> : (
                    <TreeItem key={p.node.id} placed={p} delay={delays.get(p.node.id)} grown={!fresh.has(p.node.id)} far={!!reach?.far} current={p.node.id === current} chosen={!!chosen && p.node.qn === chosen} related={related.has(p.node.qn!)} dim={!!picked && p.node.type === 'element' && !near.has(p.node.id)} icon={iconFor(settings.icons, p.node.qn, p.node.kind)} mark={p.node.qn && marks.get(p.node.qn) && [marks.get(p.node.qn)].join(' ')} session={p.node.qn ? claimed.get(p.node.qn) : undefined} implementation={p.node.qn ? implemented.get(p.node.qn) : undefined} onPress={onPress} onGrow={onGrow} />
                ))}
            </>
        );
    }, [placed, drawing, routed, joined, fresh, extent, reach, byId, bands, entry, delays, ripples, current, chosen, related, settings.icons, marks, claimed, implemented, onPress, onGrow]);

    /** The filter and the view settings, in their panels of the toolbar and in the drawer of a phone. */
    const filters = (
        <>
            <div>
                <b>Tier</b>
                <ToggleGroup aria-label="Tier" value={[settings.tier ?? 'internal']} onValueChange={([level]) => { if (level) onSettings({ ...settings, tier: level }); }}>
                    {TIER_CHOICES.map(([level, label, hint]) => <Toggle key={level} value={level} title={hint}>{label}</Toggle>)}
                </ToggleGroup>
            </div>
            {LEVELS.map(({ lens, level }) => (
                <div key={lens} role="group" aria-label={LENSES[lens].label}>
                    <b>L{level} {LENSES[lens].label}</b>
                    {LENSES[lens].kinds.map(kind => (
                        <Toggle key={kind} className="kind" pressed={!hidden.includes(kind)} title={`${hidden.includes(kind) ? 'Show' : 'Hide'} the ${plural(kind).toLowerCase()}`} onPressedChange={shown => onSettings({ ...settings, hidden: shown ? hidden.filter(k => k !== kind) : [...hidden, kind] })}>
                            {plural(kind)} <small>{counts.get(kind)?.length ?? 0}</small>
                        </Toggle>
                    ))}
                </div>
            ))}
            {modules.length > 1 && (
                <div role="group" aria-label="Modules">
                    <b>Modules</b>
                    {modules.map(module => (
                        <Toggle key={module} className="kind" pressed={!out.includes(module)} title={`${out.includes(module) ? 'Show' : 'Hide'} the module ${module}`} onPressedChange={shown => onSettings({ ...settings, hiddenModules: shown ? out.filter(m => m !== module) : [...out, module] })}>
                            {module}
                        </Toggle>
                    ))}
                </div>
            )}
        </>
    );
    const sounds = <label><span><b>Sound</b><small>Soft sounds when the model unfolds, folds or changes</small></span><Switch.Root className="switch" checked={sound} onCheckedChange={on => { setSound(on); setSoundOn(on); if (on) play('unfold', { count: 3, gesture: true }); }}><Switch.Thumb /></Switch.Root></label>;

    return (
        <div
            className="tree-canvas"
            ref={box}
            onPointerDown={event => {
                fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
                if (event.button === 0) drag.current = { x: event.clientX, y: event.clientY, moved: fingers.current.size > 1 };
            }}
            onPointerMove={event => {
                if (fingers.current.size === 2 && fingers.current.has(event.pointerId)) {
                    const before = [...fingers.current.values()];
                    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
                    const [a, b] = [...fingers.current.values()];
                    const rect = box.current!.getBoundingClientRect();
                    const middle = (p: typeof a, q: typeof a) => [(p.x + q.x) / 2 - rect.left, (p.y + q.y) / 2 - rect.top];
                    const [fx, fy] = middle(before[0], before[1]);
                    const [tx, ty] = middle(a, b);
                    const factor = Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, Math.hypot(before[0].x - before[1].x, before[0].y - before[1].y));
                    cancelAnimationFrame(glide.current!);
                    setCamera(c => { const to = scaled(c, factor, fx, fy); return { ...to, x: to.x + tx - fx, y: to.y + ty - fy }; });
                    return;
                }
                const start = drag.current;
                if (!start || !(event.buttons & 1)) return;
                const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
                if (!start.moved && Math.hypot(dx, dy) < 4) return;
                start.moved = true;
                centred.current = undefined;
                drag.current = { x: event.clientX, y: event.clientY, moved: true };
                cancelAnimationFrame(glide.current!);
                setCamera(c => ({ ...c, x: c.x + dx, y: c.y + dy }));
            }}
            onPointerUp={lift}
            onPointerCancel={lift}
        >
            <svg className={`tree${still ? ' still' : ''}`} role="tree" aria-label={`Pyramid from ${LENSES[settings.lens].label}`} style={moving}>
                <g transform={`translate(${painted.x} ${painted.y}) scale(${painted.k})`}>
                    {scene}
                </g>
            </svg>
            {anchored.filter(a => a.anchor).map(({ bubble, anchor }, i) => {
                const p = drawn.get(anchor!)!;
                // Below the node, where its own branch runs, and never past the edges of the canvas.
                const x = camera.x + p.x * camera.k;
                const width = box.current ? bubbleWidth(box.current) : BUBBLE;
                const left = Math.max(8, Math.min(x - 24, (box.current?.clientWidth ?? 0) - width - 8));
                const style = { position: 'absolute', left, maxWidth: width, top: camera.y + (p.y + radius(p.node)) * camera.k + 10, '--tail': `${Math.max(10, x - left)}px` } as React.CSSProperties;
                return <BubbleView key={`${i} ${bubble.target} ${bubble.text}`} bubble={bubble} member={memberOf(bubble, anchor!)} style={style} tail="up" step={step} onOpenFile={onOpenFile} />;
            })}
            <LooseBubbles bubbles={anchored.filter(a => !a.anchor).map(a => a.bubble)} step={step} onOpenFile={onOpenFile} />
            <nav className="levels" aria-label="Entry level">
                {LEVELS.map(({ lens, level }) => (
                    <Tip key={lens} side="right" text={<><b>{LENSES[lens].about}</b>{LENSES[lens].label} · {LENSES[lens].kinds.reduce((all, kind) => all + (counts.get(kind)?.length ?? 0), 0)} declarations</>}>
                    <button className={lens === settings.lens ? 'active' : ''} style={{ top: camera.y + (bands.get(level)!.top + bands.get(level)!.bottom) / 2 * camera.k - block / 2, width: block, height: block, fontSize: block * 0.36 }} aria-pressed={lens === settings.lens} aria-label={`L${level} ${LENSES[lens].label}: ${LENSES[lens].about}`} onClick={() => onSettings({ ...settings, lens })}>
                        L{level}
                    </button>
                    </Tip>
                ))}
            </nav>
            <div className="tree-bottom" role="toolbar" aria-label="Canvas">
                <div className="tool-group">
                    <Tip text="Zoom out"><button onClick={() => zoom(1 / 1.25)} aria-label="Zoom out"><Glyph name="minus" /></button></Tip>
                    <span className="zoom">{Math.round(camera.k * 100)}%</span>
                    <Tip text="Zoom in"><button onClick={() => zoom(1.25)} aria-label="Zoom in"><Glyph name="plus" /></button></Tip>
                    <Tip text="Fit everything into view"><button onClick={fit} aria-label="Fit"><Glyph name="maximize" /></button></Tip>
                </div>
                <Tip text="Select what an update adds or changes, one declaration after another">
                    <label className="tool-group follow">
                        <Checkbox.Root className="check" checked={following} onCheckedChange={followUpdates}><Checkbox.Indicator><Glyph name="check" size={12} /></Checkbox.Indicator></Checkbox.Root>
                        Follow updates
                    </label>
                </Tip>
                <div className="tool-group">
                    {buttons.map(b => <Toggle key={b.label} className="labelled" pressed={!!b.pressed} onPressedChange={b.run}>{b.icon && <Glyph name={b.icon} />}{b.label}</Toggle>)}
                    <Panel tip="Filter by tier, kind and module" popup="tree-filter" label="Filter" trigger={<button className={`labelled${filtered ? ' filtered' : ''}`}><Glyph name="funnel" />Filter{filtered > 0 && <span className="count">{filtered}</span>}</button>}>
                        {filters}
                    </Panel>
                    <Panel tip="Legend" popup="tree-legend" label="Legend" trigger={<button aria-label="Legend"><Glyph name="info" /></button>}><Legend /></Panel>
                    <Panel tip="View settings" popup="tree-settings" label="View settings" trigger={<button aria-label="View settings"><Glyph name="sliders-horizontal" /></button>}>
                        {sounds}
                    </Panel>
                </div>
                <Drawer.Root open={tools} onOpenChange={setTools} swipeDirection="right">
                    <Drawer.Trigger className="tool-group tools-toggle" aria-label="Canvas tools"><Glyph name="sliders-horizontal" size={18} />{filtered > 0 && <span className="count">{filtered}</span>}</Drawer.Trigger>
                    <Drawer.Portal>
                        <Drawer.Backdrop className="tools-backdrop" />
                        <Drawer.Viewport className="tools-viewport">
                        <Drawer.Popup className="tools-drawer" aria-label="Canvas tools">
                            <header><Drawer.Title>Filter</Drawer.Title><Drawer.Close className="tools-close" aria-label="Close the tools">×</Drawer.Close></header>
                            <div className="tree-filter">{filters}</div>
                            <h2>View settings</h2>
                            <div className="tree-settings">{sounds}</div>
                            <h2>Legend</h2>
                            <div className="tree-legend"><Legend /></div>
                        </Drawer.Popup>
                        </Drawer.Viewport>
                    </Drawer.Portal>
                </Drawer.Root>
            </div>
        </div>
    );
}

const ignore = () => {};

const TreeItem = memo(function TreeItem({ placed, delay = 0, grown, far, current, chosen, related, dim, icon, mark, session, implementation, leaving, onPress, onGrow }: { placed: Placed, delay?: number, grown?: boolean, far?: boolean, current: boolean, chosen: boolean, related?: boolean, dim?: boolean, icon?: Icon, mark?: string, session?: SessionMark, implementation?: ImplementationState, leaving?: boolean, onPress(node: TreeNode): void, onGrow(node: TreeNode, side: Side, level: number): void }) {
    const { node, x, y, parent } = placed;
    const r = radius(node);
    // a new node comes out of the bud of the node it unfolds from
    const from = parent?.node.type === 'element' ? parent.y + (node.side === 'down' ? r : -r) - y : 0;
    const sprout = { animationDelay: `${delay}ms`, '--from-x': `${parent ? parent.x - x : 0}px`, '--from-y': `${from}px` } as React.CSSProperties;
    const framed = node.type === 'module' && !!node.children;
    const classes = ['tree-item', node.type, tierOf(node.score), node.layer && `layer-${node.layer}`, current && 'current', chosen && 'chosen', related && 'related', dim && 'dim', framed && 'open', implementation && `code-${implementation}`, leaving && 'leaving', grown && 'grown', mark];
    /** From far an element is its outline and its cell: texts, icon and buttons would be too small to read. */
    const bare = far && node.type === 'element';
    const change = mark?.split(' ').find(c => c in CHANGE_LETTERS);
    const glyph = icon;
    const choices = node.type === 'element' && !leaving && !bare ? SIDES.flatMap(side => (node.choices?.[side] ?? []).map(choice => ({ side, choice }))) : [];
    /** An element that leads nowhere has no lower part: its head fills the chip. */
    const plain = node.type !== 'element' || !choices.length;
    // the level buttons fill the lower part: one or two side by side, from three on in two rows, an odd last one over the full width
    const rows = choices.length > 2 ? 2 : 1;
    const high = (2 * (r - HEAD) - 2 * INSET - (rows - 1) * 4) / rows;
    const span = (i: number) => choices.length === 1 || (choices.length === 3 && i === 2) ? 2 * w - 12 : w - 8;
    // the icon stands in the middle of the cell
    const w = WIDE[node.type];
    const side = 2 * HEAD - 2 * INSET;
    const cell = INSET + side / 2 - w;
    const text = CELL - w + 10;
    const half = (placed.width - FRAME) / 2;
    return (
        <g
            className={classes.filter(Boolean).join(' ')}
            style={{ transform: `translate(${x}px, ${y}px)` }}
            role="treeitem"
            aria-expanded={node.type === 'module' && node.count > 0 ? framed : undefined}
            aria-label={`${node.label}${node.type === 'element' ? `, ${kindLabel(node.kind!)}` : ''}${node.fact ? `, ${node.fact}` : ''}`}
            tabIndex={0}
            onClick={() => onPress(node)}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onPress(node); } }}
        >
            {framed ? (
                <g className="grow" style={sprout}>
                    <title>{`module ${node.qn}\n${node.fact}`}</title>
                    <rect className="frame" x={-half} y={-FRAME_HALF} width={2 * half} height={2 * FRAME_HALF} rx={16} />
                    <text className="frame-name" x={12 - half} y={-FRAME_HALF - 6}>{node.label}</text>
                </g>
            ) : (
                <g className="grow" style={sprout}>
                    <title>{node.qn}{node.type === 'element' ? `\n${kindLabel(node.kind!)}, ${tierOf(node.score)}` : ''}{node.fact ? `\n${node.fact}` : ''}{session ? `\nClaimed by ${session.label}` : ''}{implementation ? `\nCode: ${IMPLEMENTATION_LABELS[implementation]}` : ''}</title>
                    {session && <rect className="session-ring" x={-w - 5} y={-r - 5} width={2 * w + 10} height={2 * r + 10} rx={CORNER + 5} style={{ stroke: session.color }}><title>{`Claimed by ${session.label}`}</title></rect>}
                    {change && <rect className="change-halo" x={-w - 8} y={-r - 8} width={2 * w + 16} height={2 * r + 16} rx={CORNER + 8} />}
                    <path className="ring" d={outline(node)} />
                    {node.type !== 'seed' && <rect className="cell" x={INSET - w} y={INSET - r} width={side} height={plain ? 2 * r - 2 * INSET : side} rx={CORNER - INSET} />}
                    {!plain && <line className="divider" x1={INSET - w} x2={w - INSET} y1={2 * HEAD - r} y2={2 * HEAD - r} />}
                    {change && (
                        <g className="change-badge" transform={`translate(${-w} ${-r})`}>
                            <circle r={8} />
                            <text y={3.5}>{CHANGE_LETTERS[change]}</text>
                        </g>
                    )}
                    {bare ? null : plain && node.type !== 'element'
                        ? <>
                            <text className="name" x={text} y={-3}>{clip(node.label, 20)}</text>
                            <text className="fact" x={text} y={12}>{clip(node.fact, 25)}</text>
                        </>
                        : <g transform={`translate(0 ${plain ? 0 : HEAD - r})`}>
                            <text className="name" x={text} y={-10}>{clip(node.label, 20)}</text>
                            <text className="kind" x={text} y={2}>{kindLabel(node.kind!)}</text>
                            {node.fact && <text className="fact" x={text} y={15}>{clip(node.fact, 25)}</text>}
                        </g>}
                    {node.note && !bare && (
                        <g className="note-badge" transform={`translate(${w} ${-r})`}>
                            <title>{`${node.note.keyword}: ${node.note.text}`}</title>
                            <circle r={8} />
                            <g transform="translate(-5 -5) scale(0.42)">{NOTE.map(([tag, attributes], i) => createElement(tag, { key: i, ...attributes }))}</g>
                        </g>
                    )}
                    {glyph && !bare && <g className="icon" transform={`translate(${cell - 9} ${(plain ? 0 : HEAD - r) - 9}) scale(0.75)`}>{glyph.map(([tag, attributes], i) => createElement(tag, { key: i, ...attributes }))}</g>}
                    {choices.map(({ side, choice }, i) => (
                        <g key={choice.level} className={`level-button${choice.open ? ' open' : ''}`} transform={`translate(${i % 2 ? 2 : INSET - w} ${2 * HEAD - r + INSET + Math.floor(i / 2) * (high + 4)})`} role="button" tabIndex={0} aria-pressed={!!choice.open}
                            aria-label={`${choice.open ? 'Fold' : 'Unfold'} the ${choice.count} on L${choice.level} ${side === 'up' ? 'above' : 'below'} ${node.label}: ${choice.label}`}
                            onClick={event => { event.stopPropagation(); onGrow(node, side, choice.level); }}
                            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onGrow(node, side, choice.level); } }}>
                            <title>{`${choice.count} on L${choice.level}, ${side === 'up' ? 'what rests on it' : 'what it rests on'}`}</title>
                            <rect width={span(i)} height={high} rx={CORNER - INSET} />
                            <text className="level-tag" x={8} y={high / 2 + 3.5}>L{choice.level}</text>
                            <text className="level-name" x={27} y={high / 2 + 3.5}>{clip(choice.label, span(i) > w ? 26 : 11)}</text>
                            <text className="level-count" x={span(i) - 8} y={high / 2 + 3.5}>{choice.count}</text>
                        </g>
                    ))}
                </g>
            )}
        </g>
    );
});


const NOTE = iconOf('sticky-note')!;

/** What every mark on the canvas means. */
/** A button of the toolbar that opens a panel over it, with a tip while the panel is closed. */
function Panel({ tip, label, popup, trigger, children }: { tip: string, label: string, popup: string, trigger: React.ReactElement<Record<string, unknown>>, children: React.ReactNode }) {
    const [open, setOpen] = useState(false);
    return (
        <Popover.Root open={open} onOpenChange={setOpen}>
            <Tip text={tip} disabled={open}><Popover.Trigger render={trigger} /></Tip>
            <Popover.Portal>
                <Popover.Positioner className="panel-positioner" side="top" align="end" sideOffset={12}>
                    <Popover.Popup className={popup} aria-label={label}>{children}</Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}

function Legend() {
    const dot = (state: string, text: string) => <li key={state}><svg width="18" height="14" viewBox="-9 -7 18 14"><rect className={`legend-ring code-${state}`} x={-8} y={-5} width={16} height={10} rx={2} /></svg>{text}</li>;
    const badge = (change: string, text: string) => <li key={change} className={change}><svg width="18" height="18" viewBox="-9 -9 18 18"><g className="change-badge"><circle r={8} /><text y={3.5}>{CHANGE_LETTERS[change]}</text></g></svg>{text}</li>;
    return (
        <>
            <h4>Code</h4>
            <ul>
                {(Object.keys(IMPLEMENTATION_LABELS) as ImplementationState[]).map(state => dot(state, IMPLEMENTATION_LABELS[state]))}
            </ul>
            <h4>Changes</h4>
            <ul>
                {badge('added', 'added')}
                {badge('changed', 'changed')}
                {badge('removed', 'removed')}
            </ul>
            <h4>Levels</h4>
            <ul>
                {LEVELS.map(({ lens, level }) => <li key={lens}><b>L{level}</b> {LENSES[lens].label}: {LENSES[lens].about}</li>)}
            </ul>
            <h4>Pyramid</h4>
            <ul>
                <li><span className="legend-glyph">▭</span>buttons under a name: unfold what it leads to on that level, or fold it again</li>
                <li><span className="legend-glyph">✥</span>drag to pan, scroll to zoom</li>
                <li><span className="legend-glyph">┄</span>dashed outline: belongs to the selected one on its own level</li>
                <li><svg width="18" height="18" viewBox="-9 -9 18 18"><circle className="legend-ring session" r={7} /></svg>ring in a session's colour: claimed by that agent session</li>
                <li><svg width="18" height="18" viewBox="-9 -9 18 18"><g className="note-badge"><circle r={8} /><g transform="translate(-5 -5) scale(0.42)">{NOTE.map(([tag, attributes], i) => createElement(tag, { key: i, ...attributes }))}</g></g></svg>note: an annotation, work the code has to do that the model does not state</li>
                <li><span className="legend-glyph">▭</span>bolder outline: core; faded: peripheral</li>
            </ul>
        </>
    );
}

/** The trails of the focus with the last focused node; without a focus the seed, unfolded to the module when there is only one. */
function initial(index: GraphIndex, settings: ViewSettings, focus?: string[], folded?: boolean): { unfolded: Set<string>, trail: Set<string>, last?: string } {
    if (focus) {
        const { unfolded, trail, ids } = trailOf(index, settings, focus, folded);
        return { unfolded, trail, last: ids.findLast(id => id !== undefined) };
    }
    const open = new Set(['~']);
    const modules = growTree(index, settings, open).children ?? [];
    if (modules.length <= 3) for (const module of modules) open.add(module.id);
    return { unfolded: open, trail: new Set() };
}

function bubbleWidth(canvas: HTMLElement): number {
    return Math.min(BUBBLE, canvas.clientWidth - 16);
}

/** The first node of the tree, depth first, that passes the test. */
function find(node: TreeNode, test: (node: TreeNode) => boolean): TreeNode | undefined {
    if (test(node)) return node;
    for (const child of node.children ?? []) {
        const found = find(child, test);
        if (found) return found;
    }
}

function lineage(placed: Placed): Placed[] {
    const path: Placed[] = [];
    for (let p: Placed | undefined = placed; p; p = p.parent) path.unshift(p);
    return path;
}

function clip(text: string, length: number): string {
    return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}
