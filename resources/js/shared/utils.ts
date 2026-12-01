const SUBMAP_URL_RE = /^\/weathermap\/maps\/(\d+)\/?$/;
const BACKOFF_SCHEDULE_SECONDS = [5, 10, 20, 30] as const;

export function parseSubmapId(url: string | null | undefined): string | null {
    if (!url) return null;
    const match = SUBMAP_URL_RE.exec(url.trim());
    return match?.[1] ?? null;
}

export function isSafeNavigateUrl(url: string | null | undefined): boolean {
    if (!url) return false;
    const trimmed = url.trim();
    if (trimmed === '') return false;
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
        return true;
    }
    return /^https?:\/\//i.test(trimmed);
}

export async function copyText(text: string, container?: HTMLElement | null): Promise<boolean> {
    if (!text) return false;
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // Fall through to execCommand fallback (e.g. plain HTTP LAN or blocked permission)
        }
    }

    if (typeof document === 'undefined') return false;
    const host = container ?? document.body;
    if (!host) return false;

    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    host.appendChild(ta);
    ta.focus();
    ta.select();

    let ok = false;
    try {
        ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    } catch {
        ok = false;
    } finally {
        host.removeChild(ta);
    }

    return ok;
}

export function computeBackoffSeconds(consecutiveFailures: number): number {
    if (consecutiveFailures <= 0) return 0;
    const idx = Math.min(BACKOFF_SCHEDULE_SECONDS.length - 1, consecutiveFailures - 1);
    return BACKOFF_SCHEDULE_SECONDS[idx]!;
}
