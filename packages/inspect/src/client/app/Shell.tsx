import type { ReactNode } from 'react';
import { Header } from './Header.js';
import { ViewRail } from './ViewRail.js';
import { WorkspaceProvider } from './workspace.js';

/** The frame of every page: the bar on top, the view rail at the left unless the host lists the views itself and the page beside it. */
export function Shell({ children }: { children: ReactNode }) {
    return (
        <WorkspaceProvider>
            <div className="app">
                <Header />
                <div className="workbench">
                    {!window.applingHost?.panels && <ViewRail />}
                    {children}
                </div>
            </div>
        </WorkspaceProvider>
    );
}
