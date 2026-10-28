// Landing card check: every card must read clearly in BOTH themes and at
// every width. Exists because the pratiche card once shipped with brand-fill
// on brand-strong — navy on navy in light mode, invisible, and no assertion
// anywhere would have said so. Since the 2026-10-28 restyle (design.md §
// Landing voice) it also guards the two-row grid against horizontal overflow.
import { test, expect } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

const SHOTS = process.env.BACHECA_SHOTS_DIR ?? 'pratiche-shots';
const LARGHEZZE = [
  ['desktop', 1440, 1000],
  ['tablet', 820, 1180],
  ['telefono', 375, 812],
] as const;

for (const theme of ['light', 'dark'] as const) {
  test(`landing — ${theme}`, async ({ page }) => {
    await loginAsAdmin(page);
    await page.evaluate((t) => localStorage.setItem('pvpdash.theme', t), theme);
    for (const [nome, width, height] of LARGHEZZE) {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('link', { name: /Procedure concorsuali/ })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `${SHOTS}/landing-${theme}-${nome}.png`, fullPage: true });
    }
  });
}
