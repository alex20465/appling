import { useEffect, useMemo, useRef } from 'react';
import { Drawer } from '@base-ui/react/drawer';
import { StackDrawer } from '../app/StackDrawer.js';
import { FlowCanvas, ProcessCanvas } from '@appling/viz/canvas';
import { flowView, processView, type GraphIndex } from '@appling/viz/views';

/** The kinds with a diagram of their own, by the name of its tab and the question it answers. */
const DIAGRAMS: Record<string, { label: string, question: string }> = {
    UseCase: { label: 'Process', question: 'How does it run?' },
    Machine: { label: 'States', question: 'How does it change?' }
};

export function diagramOf(index: GraphIndex, qn: string): { label: string, question: string } | undefined {
    return DIAGRAMS[index.nodes.get(qn)?.kind ?? ''];
}

export function hasDiagram(index: GraphIndex, qn: string): boolean {
    return !!diagramOf(index, qn);
}

/**
 * The diagram of a use case (its BPMN process) or a machine (its state diagram) as a drawer in the stack, right of
 * the inspector of its element. It is not modal: the drawers and the canvas beside it stay usable.
 */
export function DiagramDrawer({ index, qn, stack, at, open, selected, onOpenChange, onSelect }: { index: GraphIndex, open: boolean, qn: string, stack: HTMLElement | null, at: number, selected?: string, onOpenChange: Drawer.Root.Props['onOpenChange'], onSelect(qn: string): void }) {
    const kind = index.nodes.get(qn)?.kind ?? '';
    const process = useMemo(() => kind === 'UseCase' ? processView(index, qn) : undefined, [index, qn, kind]);
    const flow = useMemo(() => kind === 'Machine' ? flowView(index, 'machine', [qn]) : undefined, [index, qn, kind]);
    const popup = useRef<HTMLDivElement>(null);
    // an opened diagram comes into view once it has grown, without moving the stack further than it has to. The stack
    // itself scrolls: scrollIntoView would also scroll a page that embeds the inspector in a frame
    useEffect(() => {
        const timer = setTimeout(() => {
            if (!popup.current || !stack) return;
            const [own, within] = [popup.current.getBoundingClientRect(), stack.getBoundingClientRect()];
            stack.scrollBy({ left: own.left < within.left ? own.left - within.left : Math.max(0, own.right - within.right), behavior: 'smooth' });
        }, 400);
        return () => clearTimeout(timer);
    }, [stack]);
    const diagram = DIAGRAMS[kind];
    if (!diagram) return null;
    return (
        <StackDrawer open={open} stack={stack} onOpenChange={onOpenChange}>
                <Drawer.Popup ref={popup} className="diagram-drawer" data-at={at} style={{ order: 2 * at + 1 }}>
                    <header>
                        <Drawer.Title>{diagram.label}</Drawer.Title>
                        <code>{qn}</code>
                        <Drawer.Description className="muted">{diagram.question}</Drawer.Description>
                        <Drawer.Close className="inspector-close" aria-label="Close the diagram">×</Drawer.Close>
                    </header>
                    {process ? <ProcessCanvas process={process} selected={selected} onSelect={onSelect} />
                        : flow && <FlowCanvas index={index} flow={flow} selected={selected} states onSelect={onSelect} />}
                </Drawer.Popup>
        </StackDrawer>
    );
}
