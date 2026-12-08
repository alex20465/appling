import { createElement, useMemo, type CSSProperties, type KeyboardEvent } from 'react';
import { iconOf } from '../icons.js';
import { layoutProcess, POOL_HEADER, type ProcessShape } from '../layout.js';
import type { Process } from '../views.js';
import { Edge } from './FlowCanvas.js';

interface ProcessProps {
    process: Process;
    selected?: string;
    onSelect(qn: string): void;
}

/** The marker of a task in its top left corner, and the sign inside an event. */
const ICON: Partial<Record<ProcessShape['type'], string>> = { service: 'cog', manual: 'hand', message: 'mail', timer: 'clock', error: 'zap', gateway: 'pentagon' };

/** A use case as a BPMN process: click a task, an awaited event or an error to select what it stands for. */
export function ProcessCanvas({ process, selected, onSelect }: ProcessProps) {
    const placed = useMemo(() => layoutProcess(process), [process]);
    const { box, pool } = placed;
    /** The intro: the shapes from left to right, each flow drawn once the shape it leaves stands. */
    const at = useMemo(() => new Map([...placed.shapes].sort((a, b) => a.x - b.x).map((s, i) => [s.id, 160 + i * 90])), [placed]);
    const delay = (id: string, after = 0) => ({ '--delay': `${(at.get(id) ?? 0) + after}ms` }) as CSSProperties;
    const icon = (name: string, x: number, y: number, size: number) => (
        <g className="icon" transform={`translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`}>
            {(iconOf(name) ?? []).map(([tag, attributes], i) => createElement(tag, { key: i, ...attributes }))}
        </g>
    );
    /** What makes a shape that stands for an element a button. */
    const button = (qn?: string) => qn ? {
        role: 'button', tabIndex: 0, onClick: () => onSelect(qn),
        onKeyDown: (event: KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(qn); } }
    } : {};
    const chosen = (qn?: string) => qn && qn === selected ? ' selected' : '';
    const task = (s: ProcessShape) => (
        <g key={s.id} className={`flow-node process-task ${s.type}${chosen(s.qn)}`} transform={`translate(${s.x - s.width / 2} ${s.y - s.height / 2})`} {...button(s.qn)}>
            <g className="pop" style={delay(s.id)}>
                <title>{s.qn ?? s.label}</title>
                <rect width={s.width} height={s.height} rx={10} />
                {ICON[s.type] && icon(ICON[s.type]!, 13, 13, 13)}
                {s.type === 'call' && icon('square-plus', s.width / 2, s.height - 9, 12)}
                {s.lines!.map((line, i) => <text key={i} className="flow-label" x={s.width / 2} y={s.height / 2 + 4 + (i - (s.lines!.length - (s.note ? 0 : 1)) / 2) * 14}>{line}</text>)}
                {s.note && <text className="flow-note" x={s.width / 2} y={s.height / 2 + 3 + s.lines!.length * 7}>{s.note}</text>}
            </g>
        </g>
    );
    const event = (s: ProcessShape) => {
        const r = s.width / 2;
        return (
            <g key={s.id} className={`process-event ${s.type}${chosen(s.qn)}`} transform={`translate(${s.x} ${s.y})`} {...button(s.qn)}>
                <g className="pop" style={delay(s.id)}>
                    {s.qn && <title>{s.qn}</title>}
                    {s.type === 'gateway' ? <path className="diamond" d={`M 0 ${-r} L ${r} 0 L 0 ${r} L ${-r} 0 Z`} /> : <circle r={r} />}
                    {s.type !== 'start' && s.type !== 'end' && <circle r={s.type === 'gateway' ? r - 8 : r - 3} />}
                    {ICON[s.type] && icon(ICON[s.type]!, 0, 0, s.type === 'error' ? 10 : s.type === 'gateway' ? 11 : 16)}
                    {s.label && <text y={r + 15}>{s.label}</text>}
                </g>
            </g>
        );
    };
    return (
        <div className="flow process">
            <svg width={box.width} height={box.height} viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} role="img" aria-label={`Process of ${process.label}`}>
                <defs>
                    <marker id="process-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                        <path d="M 0 0 L 10 5 L 0 10 z" />
                    </marker>
                </defs>
                <g className="fade">
                    <rect className="process-pool" x={pool.x} y={pool.y} width={pool.width} height={pool.height} rx={6} />
                    <line className="process-pool" x1={pool.x + POOL_HEADER} x2={pool.x + POOL_HEADER} y1={pool.y} y2={pool.y + pool.height} />
                    <text className="process-name" transform={`translate(${pool.x + POOL_HEADER / 2 + 4} ${pool.y + pool.height / 2}) rotate(-90)`}>{process.label}</text>
                </g>
                {placed.flows.map((f, i) => <Edge key={i} d={f.path} marker="process-arrow" style={delay(f.from, 240)} />)}
                {placed.shapes.map(s => ['service', 'call', 'manual'].includes(s.type) ? task(s) : event(s))}
                {placed.flows.filter(f => f.label).map(f => (
                    <g key={f.from} className={`flow-edge-label start${chosen(f.qn)}`} transform={`translate(${f.x} ${f.y})`} {...button(f.qn)}>
                        <g className="fade" style={delay(f.from, 620)}><text>{f.label}</text></g>
                    </g>
                ))}
            </svg>
        </div>
    );
}
