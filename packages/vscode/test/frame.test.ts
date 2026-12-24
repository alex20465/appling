import { expect, test } from 'vitest';
import { clientUrl, DARK_TOKENS, panelAction, panelHtml, THEME_TOKENS } from '../src/frame.js';

test('requests of the inspector client stay inside the project', () => {
    expect(panelAction('/w/shop', { type: 'openSource', uri: 'file:///w/shop/m/sales.appling', start: 3, end: 9 })).toEqual({ type: 'source', path: '/w/shop/m/sales.appling', start: 3, end: 9 });
    expect(panelAction('/w/shop', { type: 'openSource', uri: 'file:///etc/passwd.appling', start: 0, end: 0 })).toBeUndefined();
    expect(panelAction('/w/shop', { type: 'openSource', uri: 'file:///w/shop/notes.txt', start: 0, end: 0 })).toBeUndefined();
    expect(panelAction('/w/shop', { type: 'openTextDiff', path: 'sales.appling', rev: 'HEAD~1', line: 2 })).toEqual({ type: 'diff', path: '/w/shop/sales.appling', before: '/w/shop/sales.appling', rev: 'HEAD~1', line: 2 });
    expect(panelAction('/w/shop', { type: 'openTextDiff', path: 'sales.appling', rev: '--output=x' })).toBeUndefined();
    expect(panelAction('/w/shop', 'openCode')).toBeUndefined();
});

test('the tab embeds the client of the server it reaches, and allows only that frame', () => {
    const src = clientUrl('http://localhost:41234');
    expect(src).toBe('http://localhost:41234/?host=frame');
    const html = panelHtml(src, 'n0nce');
    expect(html).toContain("frame-src http://localhost:41234; script-src 'nonce-n0nce'");
    expect(html).toContain('src="http://localhost:41234/?host=frame"');
    expect(html).toContain('if (event.origin === origin) vscode.postMessage(event.data);');
});

test('the client hands its panel state to the extension and which panel to show, nothing that writes', () => {
    const state = { snapshot: { graph: { nodes: [], edges: [] } } };
    expect(panelAction('/repo', { type: 'panels', state })).toEqual({ type: 'panels', state });
    expect(panelAction('/repo', { type: 'panels', state: 'x' })).toBeUndefined();
    expect(panelAction('/repo', { type: 'showPanel', name: 'changes' })).toEqual({ type: 'showPanel', name: 'changes' });
    expect(panelAction('/repo', { type: 'showPanel', name: 'workbench.action.quit' })).toBeUndefined();
    for (const type of ['error', 'chooseStack', 'edit', 'openCode', 'focusSession']) expect(panelAction('/repo', { type, message: 'x', operation: { op: 'remove', target: 'sales.Order' } })).toBeUndefined();
});

test("the tab sends VS Code's theme to the inspector: its colours and fonts for its theme tokens", () => {
    const html = panelHtml('http://127.0.0.1:4410/?host=frame', 'nonce');
    expect(html).toContain(JSON.stringify(THEME_TOKENS));
    expect(html).toContain('vscode-light');
    expect(Object.keys(THEME_TOKENS).every(token => token.startsWith('--appling-'))).toBe(true);
});

test('a dark theme also gives the inspector its accents and canvas tones, a light one keeps those of the inspector', () => {
    const script = /<script[^>]*>([\s\S]*)<\/script>/.exec(panelHtml('http://127.0.0.1:4410/?host=frame', 'nonce'))![1];
    const sent = (kind: string) => {
        const messages: { kind: string, tokens: Record<string, string> }[] = [];
        let load = () => {};
        const frame = { contentWindow: { postMessage: (message: typeof messages[number]) => messages.push(message) }, addEventListener: (_: string, listener: () => void) => load = listener };
        const document = { getElementById: () => frame, documentElement: {}, body: { classList: { contains: (name: string) => name === kind } } };
        const style = { getPropertyValue: (name: string) => name === '--vscode-charts-blue' ? '' : ` ${name} ` };
        new Function('acquireVsCodeApi', 'document', 'addEventListener', 'getComputedStyle', 'MutationObserver', script)(() => ({}), document, () => {}, () => style, class { observe() {} });
        load();
        return messages[0];
    };
    expect(sent('vscode-light')).toEqual({ type: 'theme', kind: 'light', tokens: THEME_TOKENS });
    const { '--appling-info': _, ...dark } = DARK_TOKENS;
    expect(sent('vscode-dark')).toEqual({ type: 'theme', kind: 'dark', tokens: { ...THEME_TOKENS, ...dark } });
});
