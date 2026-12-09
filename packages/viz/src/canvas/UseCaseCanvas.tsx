import { createElement, useMemo, useRef, useState, type CSSProperties } from 'react';
import { iconFor } from '../icons.js';
import { layoutUseCases, type UseCaseChip } from '../layout.js';
import type { UseCaseDiagram } from '../views.js';

interface UseCaseProps {
    diagram: UseCaseDiagram;
    /** The name of the system boundary. */
    name: string;
    /** The icons of the view settings, by qualified name or kind. */
    icons?: Record<string, string>;
    selected?: string;
    onSelect(qn: string): void;
}

/** Where the texts of a chip start, right of the cell that holds its icon, as on the level canvas. */
const CELL = 48;

/** A use case diagram in the chips of the level canvas: click an actor or a use case to select it and light its lines. */
export function UseCaseCanvas({ diagram, name, icons, selected, onSelect }: UseCaseProps) {
    /** How far the diagram is dragged or wheeled away from its place; a drag counts after 4px, so a press on a chip still selects it. */
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const drag = useRef<{ x: number, y: number, moved: boolean }>(undefined);
    const [panning, setPanning] = useState(false);
    const shift = (dx: number, dy: number) => setPan(now => ({ x: now.x + dx, y: now.y + dy }));
    const lift = () => {
        setPanning(false);
        // after the click handler read `moved`
        setTimeout(() => { drag.current = undefined; });
    };
    const placed = useMemo(() => layoutUseCases(diagram), [diagram]);
    const lit = (...qns: string[]) => selected !== undefined && qns.includes(selected) ? ' lit' : '';
    /** The intro: the boundary, the actors and the use cases from the top, then the lines between those that stand. */
    const at = useMemo(() => new Map([
        ...placed.actors.map((a, i) => [a.qn, 200 + i * 140] as const),
        ...placed.useCases.map((u, i) => [u.qn, 260 + i * 90] as const)
    ]), [placed]);
    const delay = (...qns: string[]) => ({ '--delay': `${Math.max(...qns.map(q => at.get(q) ?? 0)) + (qns.length > 1 ? 260 : 0)}ms` }) as CSSProperties;
    const chip = (c: UseCaseChip, kind: 'Actor' | 'UseCase' | 'Action', layer: string, enter: string) => (
        <g key={c.qn} className={`uc-chip layer-${layer}${c.qn === selected ? ' selected' : ''}`} transform={`translate(${c.x} ${c.y})`} role="button" tabIndex={0}
            aria-label={`${c.label}, ${KIND[kind]}`} onClick={() => onSelect(c.qn)}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(c.qn); } }}>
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
        <div className={`flow usecases${panning ? ' panning' : ''}`}
            onPointerDown={event => { if (event.button === 0) drag.current = { x: event.clientX, y: event.clientY, moved: false }; }}
            onPointerMove={event => {
                const start = drag.current;
                if (!start) return;
                const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
                if (!start.moved && Math.hypot(dx, dy) < 4) return;
                drag.current = { x: event.clientX, y: event.clientY, moved: true };
                setPanning(true);
                shift(dx, dy);
            }}
            onPointerUp={lift} onPointerCancel={lift} onPointerLeave={lift}
            onClickCapture={event => { if (drag.current?.moved) event.stopPropagation(); }}
            onWheel={event => shift(-event.deltaX, -event.deltaY)}>
            <svg width={placed.width} height={placed.height} role="img" aria-label="Use case diagram" style={{ translate: `${pan.x}px ${pan.y}px` }}>
                <defs>
                    <marker id="include-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                        <path d="M 0 0 L 10 5 L 0 10 z" />
                    </marker>
                </defs>
                <rect className="uc-boundary fade" x={placed.boundary.x} y={placed.boundary.y} width={placed.boundary.width} height={placed.boundary.height} rx={24} />
                <text className="uc-system fade" x={placed.boundary.x + 12} y={placed.boundary.y - 8}>{name}</text>
                {placed.associations.map(a => <path key={`${a.actor} ${a.useCase}`} className={`uc-association draw${lit(a.actor, a.useCase)}`} d={a.path} pathLength={1} style={delay(a.actor, a.useCase)} />)}
                {placed.includes.map(i => (
                    <g key={`${i.from} ${i.to}`} className={`uc-include fade${lit(i.from, i.to)}`} style={delay(i.from, i.to)}>
                        <path d={i.path} markerEnd="url(#include-arrow)" />
                        <g transform={`translate(${i.label[0]} ${i.label[1]})`}>
                            <rect x={-28} y={-9} width={56} height={18} rx={9} />
                            <text y={3.5}>include</text>
                        </g>
                    </g>
                ))}
                {placed.useCases.map(u => chip(u, u.subfunction ? 'Action' : 'UseCase', u.subfunction ? 'behavior' : 'application', 'pop'))}
                {placed.actors.map(a => chip(a, 'Actor', 'experience', 'step-in'))}
            </svg>
        </div>
    );
}

const KIND = { Actor: 'actor', UseCase: 'use case', Action: 'action' };
