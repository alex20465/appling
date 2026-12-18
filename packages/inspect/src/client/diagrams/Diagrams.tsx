import { useMemo, type ReactNode } from 'react';
import { LayoutCanvas, qualifiedOptions, ScreenCanvas, Select, UseCaseCanvas } from '@appling/viz/canvas';
import { byRelevance, layoutViews, reachedBy, screenFlow, useCaseDiagram, type GraphIndex, type ModelView, type ViewSettings } from '@appling/viz/views';

/** The views of the model in the order of the rail, each with the question it answers; a new view is one more entry. */
export const MODEL_VIEWS: { id: ModelView, label: string, question: string, icon: string }[] = [
    { id: 'levels', label: 'Levels', question: 'What rests on what?', icon: 'pyramid' },
    { id: 'usecases', label: 'Use cases', question: 'Who does what?', icon: 'person-standing' },
    { id: 'screens', label: 'Screens', question: 'What does it look like?', icon: 'app-window' },
    { id: 'layout', label: 'Layout', question: 'How is it arranged?', icon: 'layout-dashboard' }
];

interface DiagramProps {
    index: GraphIndex;
    name: string;
    /** The least relevance level the view draws. */
    level?: ViewSettings['relevance'];
    icons?: Record<string, string>;
    selected?: string;
    onSelect(qn: string): void;
    /** The actor whose screens the Screens view shows and whose part the Use cases view draws, held by the workspace. */
    actor?: string;
    onActor?(actor: string): void;
    /** Whether the project has layout support: without it the screens stand in no layout. */
    layouts?: boolean;
}

/** One of the views beside the level canvas. */
export function Diagram({ view, ...props }: DiagramProps & { view: Exclude<ModelView, 'levels'> }) {
    const View = { usecases: UseCases, screens: Screens, layout: Layouts }[view];
    return <div className="diagrams"><View {...props} /></div>;
}

/** What a view shows when the model has nothing for it: the declarations that would fill it. */
function Empty({ children }: { children: ReactNode }) {
    return <p className="diagram-empty">{children}</p>;
}

/** Why a view is empty: nothing of that kind is declared, or nothing of it is relevant enough for the level shown. */
function hidden(index: GraphIndex, kind: string, level: DiagramProps['level']): boolean {
    return !!level && level !== 'internal' && index.graph.nodes.some(n => n.kind === kind);
}

const WIDEN = <>Nothing here is relevant enough for the level shown. Pick a wider level under <b>Show</b> at the top.</>;

function UseCases({ index, name, level, icons, selected, onSelect, actor: picked, onActor }: DiagramProps) {
    const whole = useMemo(() => useCaseDiagram(index, level), [index, level]);
    const actor = whole.actors.find(a => a.qn === picked)?.qn;
    // only what the chosen actor reaches is drawn; without one the actors stand alone
    const diagram = useMemo(() => reachedBy(whole, actor ?? ''), [whole, actor]);
    if (!whole.useCases.length) return <Empty>{hidden(index, 'UseCase', level) ? WIDEN : <>No use cases yet. Declare a <code>usecase</code> that names the <code>actor</code> who starts it with <code>by</code>.</>}</Empty>;
    return <UseCaseCanvas diagram={diagram} name={name} icons={icons} selected={selected} actor={actor} onActor={onActor} onSelect={onSelect} />;
}

function Screens({ index, name, level, selected, onSelect, actor: picked, onActor: setPicked = () => undefined, layouts }: DiagramProps) {
    const actors = useMemo(() => byRelevance(index, 'Actor'), [index]);
    const actor = actors.find(a => a.qn === picked) ?? actors[0];
    const flow = useMemo(() => actor && screenFlow(index, actor.qn, level, layouts), [index, actor, level, layouts]);
    if (!actor || !flow) return <Empty>No actors yet. Declare an <code>actor</code> to see the screens it reaches.</Empty>;
    if (!flow.screens.length) return (
        <>
            <Picker label="Actor" value={actor.qn} options={actors.map(a => a.qn)} onChange={setPicked} />
            <Empty>{hidden(index, 'Page', level) ? WIDEN : <>{actor.qn} reaches no screen. Declare a <code>page</code> whose queries or actions its policies allow, and a <code>navigation</code> that leads to it.</>}</Empty>
        </>
    );
    return <ScreenCanvas key={actor.qn} flow={flow} name={name} actor={actor.qn} actors={actors.map(a => a.qn)} selected={selected} onActor={setPicked} onSelect={onSelect} />;
}

function Layouts({ index, selected, onSelect }: DiagramProps) {
    const layouts = useMemo(() => layoutViews(index), [index]);
    if (!layouts.length) return <Empty>No layouts yet. Declare a <code>layout</code> with the areas around its pages, such as <code>area menu as navigation</code> and <code>area page as main</code>.</Empty>;
    return <LayoutCanvas layouts={layouts} selected={selected} onSelect={onSelect} />;
}

/** A chip over the top left of the view that picks what it draws. */
function Picker({ label, value, options, onChange }: { label: string, value: string, options: string[], onChange(value: string): void }) {
    return <Select className="diagram-picker" value={value} options={qualifiedOptions(options)} label={label} showLabel onChange={onChange} />;
}
