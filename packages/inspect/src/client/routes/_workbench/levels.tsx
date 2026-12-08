import { createFileRoute } from '@tanstack/react-router';
import { ModelCanvas } from '@appling/viz/canvas';
import { useWorkspace } from '../../app/workspace.js';
import { TaskBoard } from '../../tasks/TaskBoard.js';

/** Levels: the model canvas, with the task board over it. */
export const Route = createFileRoute('/_workbench/levels')({
    component: function Levels() {
        const w = useWorkspace();
        return (
            <>
                <ModelCanvas index={w.canvasIndex} changes={w.canvasChanges} name={w.name} selected={w.element} settings={w.view} sessions={w.sessionMarks} onSession={window.applingHost?.focusSession} implementation={w.snapshot.implementation} buttons={[{ label: w.openTasks ? `Tasks ${w.openTasks}` : 'Tasks', icon: 'list-checks', pressed: w.board, run: () => w.setBoard(!w.board) }]} onSelect={w.select} onSettings={w.changeView} />
                <TaskBoard tasks={w.snapshot.tasks} sessions={w.sessions} selected={w.element} open={w.board} onSelect={w.select} onClose={() => w.setBoard(false)} />
            </>
        );
    }
});
