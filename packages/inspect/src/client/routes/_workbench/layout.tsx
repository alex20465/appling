import { createFileRoute } from '@tanstack/react-router';
import { useWorkspace } from '../../app/workspace.js';
import { Diagram } from '../../diagrams/Diagrams.js';

export const Route = createFileRoute('/_workbench/layout')({
    component: function View() {
        const w = useWorkspace();
        return <Diagram view="layout" index={w.index} name={w.name} level={w.view.relevance} icons={w.view.icons} selected={w.element} onSelect={w.select} />;
    }
});
