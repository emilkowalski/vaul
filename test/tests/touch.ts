import type { CDPSession, Page } from '@playwright/test';

export async function touchSwipe(
  page: Page,
  from: { x: number; y: number },
  dy: number,
  { ms = 200, release = true, client }: { ms?: number; release?: boolean; client?: CDPSession } = {},
) {
  const cdp = client ?? (await page.context().newCDPSession(page));
  // CDP can take several frames to acknowledge each move. Preserve the
  // requested finger velocity even when other browsers are running.
  const start = Date.now();
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', elapsed: number, y?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      timestamp: (start + elapsed) / 1000,
      touchPoints: y === undefined ? [] : [{ x: Math.round(from.x), y: Math.round(y) }],
    });
  await send('touchStart', 0, from.y);
  const steps = Math.max(4, Math.round(ms / 16));
  for (let step = 1; step <= steps; step++) {
    const elapsed = (ms * step) / steps;
    const remaining = start + elapsed - Date.now();
    if (remaining > 0) await page.waitForTimeout(remaining);
    await send('touchMove', elapsed, from.y + (dy * step) / steps);
  }
  if (release) await send('touchEnd', ms + 1);
  return cdp;
}
