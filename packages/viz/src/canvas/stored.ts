/** A choice of the canvas kept in the browser's storage; a host without storage keeps it for this page only. */
export function storedFlag(key: string, fallback: boolean): boolean {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : value === 'on';
    } catch {
        return fallback;
    }
}

export function storeFlag(key: string, on: boolean): void {
    try {
        localStorage.setItem(key, on ? 'on' : 'off');
    } catch { /* kept for this page only */ }
}
