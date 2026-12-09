import type { ReactNode } from 'react';
import { Header } from './Header.js';
import { ViewRail } from './ViewRail.js';
import { WorkspaceProvider } from './workspace.js';

/** The frame of every page: the bar on top, the view rail at the left unless the host lists the views itself, the page beside it, the foot below. */
export function Shell({ children }: { children: ReactNode }) {
    return (
        <WorkspaceProvider>
            <div className="app">
                <Header />
                <div className="workbench">
                    {!window.applingHost?.panels && <ViewRail />}
                    {children}
                </div>
                <footer className="foot">
                    <span className="sponsor">sponsored by <a href="https://www.techthos.net/" target="_blank" rel="noopener">Techthos.net</a></span>
                </footer>
            </div>
        </WorkspaceProvider>
    );
}
