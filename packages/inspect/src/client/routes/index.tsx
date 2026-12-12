import { createFileRoute, Navigate } from '@tanstack/react-router';
import { useWorkspace } from '../app/workspace.js';

/** The bare address opens the view shown last, kept in the view settings. */
export const Route = createFileRoute('/')({
    component: function LastView() {
        const { view } = useWorkspace();
        return <Navigate to={`/${view.view ?? 'levels'}`} search replace />;
    }
});
