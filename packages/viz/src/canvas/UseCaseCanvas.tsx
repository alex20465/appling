import { createElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { iconFor } from '../icons.js';
import { layoutUseCases, type UseCaseChip } from '../layout.js';
import type { UseCaseDiagram } from '../views.js';
import { Glyph } from './Glyph.js';
import { scaled, type Camera } from './ModelCanvas.js';
import { Tip } from './Tip.js';

interface UseCaseProps {
    diagram: UseCaseDiagram;
    /** The name of the system boundary. */
    name: string;
    /** The icons of the view settings, by qualified name or kind. */
    icons?: Record<string, string>;
    selected?: string;
    /** The actor whose part of the diagram is drawn; without one only the list of actors stands. */
    actor?: string;
    onActor?(actor: string): void;
    onSelect(qn: string): void;
}

/** Where the texts of a chip start, right of the cell that holds its icon, as on the level canvas. */
const CELL = 48;

/**
 * A use case diagram in the chips of the level canvas: the actors as a list, and of the chosen one what it starts and
 * runs. Click an actor to choose it, and an actor, a use case or an action to select it and light its lines.
 */
export function UseCaseCanvas({ diagram, name, icons, selected, actor, onActor, onSelect }: UseCaseProps) {
    /** A drag counts after 4px, so a press on a chip still selects it. */
    const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, k: 1 });
    const box = useRef<HTMLDivElement>(null);
    const drag = useRef<{ x: number, y: number, moved: boolean }>(undefined);
    const [panning, setPanning] = useState(false);
    const lift = () => {
        setPanning(false);
        // after the click handler read `moved`
        setTimeout(() => { drag.current = undefined; });
    };
    const placed = useMemo(() => layoutUseCases(diagram), [diagram]);
    const size = useRef(placed);
    size.current = placed;
    /** The whole diagram in view, never larger than drawn. */
    const fit = () => {
        const { clientWidth, clientHeight } = box.current!;
        const k = Math.min(1, (clientWidth - 48) / size.current.width, (clientHeight - 48) / size.current.height);
        setCamera({ k, x: (clientWidth - size.current.width * k) / 2, y: Math.max(24, (clientHeight - size.current.height * k) / 2) });
    };
    // another actor is another picture
    useLayoutEffect(fit, [actor]);
    /** Wheel zoom around the pointer; React's wheel listener is passive, so the page would scroll too. */
    useEffect(() => {
        const element = box.current!;
        const wheel = (event: WheelEvent) => {
            event.preventDefault();
            const rect = element.getBoundingClientRect();
            setCamera(c => scaled(c, Math.exp(-event.deltaY * 0.0015), event.clientX - rect.left, event.clientY - rect.top));
        };
        element.addEventListener('wheel', wheel, { passive: false });
        return () => element.removeEventListener('wheel', wheel);
    }, []);
    const zoom = (factor: number) => setCamera(c => scaled(c, factor, box.current!.clientWidth / 2, box.current!.clientHeight / 2));
    // the lines first and the labels over them, so no line of another use case runs through a label
    const joins = [...placed.includes, ...placed.offers];
    const lit = (...qns: string[]) => selected !== undefined && qns.includes(selected) ? ' lit' : '';
    /** The intro: the boundary, the actors and the use cases from the top, then the lines between those that stand. */
    const at = useMemo(() => new Map([
        ...placed.actors.map((a, i) => [a.qn, 200 + i * 140] as const),
        ...placed.useCases.map((u, i) => [u.qn, 260 + i * 90] as const)
    ]), [placed]);
    const delay = (...qns: string[]) => ({ '--delay': `${Math.max(...qns.map(q => at.get(q) ?? 0)) + (qns.length > 1 ? 260 : 0)}ms` }) as CSSProperties;
    const press = (qn: string, kind: keyof typeof KIND) => {
        if (kind === 'Actor') onActor?.(qn);
        onSelect(qn);
    };
    const chip = (c: UseCaseChip, kind: 'Actor' | 'UseCase' | 'Action', layer: string, enter: string) => (
        <g key={c.qn} className={`uc-chip layer-${layer}${c.qn === selected ? ' selected' : ''}${kind === 'Actor' && actor && c.qn !== actor ? ' idle' : ''}`} transform={`translate(${c.x} ${c.y})`} role="button" tabIndex={0}
            aria-label={`${c.label}, ${KIND[kind]}`} aria-pressed={kind === 'Actor' ? c.qn === actor : undefined} onClick={() => press(c.qn, kind)}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); press(c.qn, kind); } }}>
            <g className={enter} style={delay(c.qn)}>
                <title>{c.qn}</title>
                <rect className="ring" x={-c.w} y={-c.h} width={2 * c.w} height={2 * c.h} rx={12} />
                <rect className="cell" x={6 - c.w} y={6 - c.h} width={2 * c.h - 12} height={2 * c.h - 12} rx={6} />
                <g className="icon" transform={`translate(${c.h - c.w - 9} -9) scale(0.75)`}>
                    {(iconFor(icons, c.qn, kind) ?? []).map(([tag, attributes], i) => createElement(tag, { key: i, ...attributes }))}
                </g>
                <text className="name" x={CELL - c.w + 10} y={-3}>{c.label}</text>
                <text className="kind" x={CELL - c.w + 10} y={12}>{KIND[kind]}</text>
            </g>
        </g>
    );
    return (
        <div className={`flow usecases${panning ? ' panning' : ''}`} ref={box}
            onPointerDown={event => { if (event.button === 0) drag.current = { x: event.clientX, y: event.clientY, moved: false }; }}
            onPointerMove={event => {
                const start = drag.current;
                if (!start) return;
                const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
                if (!start.moved && Math.hypot(dx, dy) < 4) return;
                drag.current = { x: event.clientX, y: event.clientY, moved: true };
                setPanning(true);
                setCamera(c => ({ ...c, x: c.x + dx, y: c.y + dy }));
            }}
            onPointerUp={lift} onPointerCancel={lift} onPointerLeave={lift}
            onClickCapture={event => { if (drag.current?.moved) event.stopPropagation(); }}>
            <svg width={placed.width} height={placed.height} role="img" aria-label="Use case diagram" style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.k})` }}>
                <defs>
                    {['include', 'offer'].map(kind => (
                        <marker key={kind} id={`${kind}-arrow`} className={kind} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                            <path d="M 0 0 L 10 5 L 0 10 z" />
                        </marker>
                    ))}
                </defs>
                {actor ? <>
                    <rect className="uc-boundary fade" x={placed.boundary.x} y={placed.boundary.y} width={placed.boundary.width} height={placed.boundary.height} rx={24} />
                    <text className="uc-system fade" x={placed.boundary.x + 12} y={placed.boundary.y - 8}>{name}</text>
                </> : <text className="uc-hint fade" x={placed.boundary.x} y={placed.actors[0]?.y}>Select an actor to see what it starts and runs.</text>}
                {placed.associations.map(a => <path key={`${a.actor} ${a.useCase}`} className={`uc-association draw${lit(a.actor, a.useCase)}`} d={a.path} pathLength={1} style={delay(a.actor, a.useCase)} />)}
                {joins.map(j => <path key={`${j.from} ${j.to} ${j.text}`} className={`uc-join fade${j.flow ? ' offer' : ''}${lit(j.from, j.to)}`} d={j.path} markerEnd={`url(#${j.flow ? 'offer' : 'include'}-arrow)`} style={delay(j.from, j.to)} />)}
                {joins.map(j => (
                    <g key={`${j.from} ${j.to} ${j.text}`} className={`uc-label fade${j.flow ? ' offer' : ''}${lit(j.from, j.to)}`} transform={`translate(${j.label[0]} ${j.label[1]})`} style={delay(j.from, j.to)}>
                        {j.flow && <title>{`${j.flow.qn}: a page of this flow offers the action`}</title>}
                        <rect x={-j.half} y={-9} width={2 * j.half} height={18} rx={9} />
                        <text y={3.5}>{j.text}</text>
                    </g>
                ))}
                {placed.useCases.map(u => chip(u, u.subfunction ? 'Action' : 'UseCase', u.subfunction ? 'behavior' : 'application', 'pop'))}
                {placed.actors.map(a => chip(a, 'Actor', 'experience', 'step-in'))}
            </svg>
            <div className="tree-bottom" role="toolbar" aria-label="Canvas" onPointerDown={event => event.stopPropagation()}>
                <div className="tool-group">
                    <Tip text="Zoom out"><button onClick={() => zoom(1 / 1.25)} aria-label="Zoom out"><Glyph name="minus" /></button></Tip>
                    <span className="zoom">{Math.round(camera.k * 100)}%</span>
                    <Tip text="Zoom in"><button onClick={() => zoom(1.25)} aria-label="Zoom in"><Glyph name="plus" /></button></Tip>
                    <Tip text="Fit everything into view"><button onClick={fit} aria-label="Fit"><Glyph name="maximize" /></button></Tip>
                </div>
            </div>
        </div>
    );
}

const KIND = { Actor: 'actor', UseCase: 'use case', Action: 'action' };
