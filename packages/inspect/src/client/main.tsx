// first: the hooks of a host that embeds the inspector in an iframe must exist before the pages read them
import './host/frame-host.js';
import { createRoot } from 'react-dom/client';
import { createBrowserHistory, parseHref } from '@tanstack/history';
import { createRouter, RouterProvider } from '@tanstack/react-router';
import '@appling/viz/canvas.css';
import { routeTree } from './routeTree.gen.js';
import './styles.css';

// the hash carries the page: the server serves only files, and the client also runs in a webview and under /inspect/.
// The query of the address itself (`?host=frame`, a cache buster) is no part of the page: createHashHistory would append it to the page's search
const history = createBrowserHistory({
    parseLocation: () => parseHref(location.hash.slice(1) || '/', window.history.state),
    createHref: href => `${location.pathname}${location.search}#${href}`
});
const router = createRouter({ routeTree, history });

declare module '@tanstack/react-router' {
    interface Register {
        router: typeof router;
    }
}

createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
