import { createFileRoute, Outlet } from '@tanstack/react-router';
import { Workbench } from '../app/Workbench.js';

/** The layout of the views of the model: each is a page in the workbench. */
export const Route = createFileRoute('/_workbench')({
    component: () => <Workbench><Outlet /></Workbench>
});
