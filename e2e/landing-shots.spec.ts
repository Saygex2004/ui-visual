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

// Each view card plays its own scene on hover (design.md § Landing voice).
// Asserted on the running animation, not on pixels: a renamed keyframe or a
// lost selector would otherwise ship a card that silently does nothing.
test('landing — each card animates on hover', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loginAsAdmin(page);
  await page.goto('/');
  const scene = {
    'Cluster Immobiliari': 'landing-casa',
    'Cluster Crediti': 'landing-soldi',
    'Pratiche cartacee': 'landing-posta',
    'Procedure concorsuali': 'landing-valigetta',
    'Carta intestata': 'landing-carta',
    'Ricerche Sister': 'landing-lente',
  } as const;
  for (const [nome, keyframes] of Object.entries(scene)) {
    const card = page.getByRole('link', { name: new RegExp(nome) });
    await card.hover();
    await expect(card.locator('.landing-option-emoji')).toHaveCSS('animation-name', keyframes);
    if (keyframes === 'landing-lente') {
      // The lens also finds something: a sparkle, which is its own animation.
      const scintilla = await card
        .locator('.landing-option-emoji')
        .evaluate((el) => getComputedStyle(el, '::after').animationName);
      expect(scintilla).toBe('landing-lente-scintilla');
    }
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${SHOTS}/landing-hover-${keyframes}.png`,
      clip: (await card.boundingBox()) ?? undefined,
    });
  }
});
