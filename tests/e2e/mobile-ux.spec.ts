import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR;

async function maybeShot(page: Page, filename: string) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.evaluate(() => document.fonts?.ready);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false });
}

function attachErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

async function registerFreshUser(
  page: Page,
  context: BrowserContext,
  ipOctet: number,
  displayName = 'Alex',
): Promise<void> {
  await context.route('**/api/**', async (route) => {
    const headers = { ...route.request().headers(), 'cf-connecting-ip': `198.51.100.${ipOctet}` };
    await route.continue({ headers });
  });
  const unique = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const email = `e2e-${unique}@example.com`;
  const password = 'UmamiTestPassword!2026';

  await page.goto('/');
  await expect(page.locator('main')).toBeVisible();
  await expect(page).toHaveTitle(/Sign in/i);
  if (ipOctet < 70) await maybeShot(page, "auth.png");

  await page.getByRole('button', { name: /New here\? Create an account/i }).click();
  await expect(page).toHaveTitle(/Create account/i);

  await page.getByLabel(/Your name/i).fill(displayName);
  await page.getByLabel(/Email address/i).fill(email);
  await page.getByLabel(/^Password/i).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page.locator('nav[aria-label="Primary"]')).toBeVisible();
  await expect(page.locator('main#main-content')).toBeVisible();

  const skipBtn = page.getByRole('button', { name: 'Skip for now' });
  await skipBtn.waitFor({ state: 'visible', timeout: 5000 });
  await expect(page.getByRole('progressbar', { name: 'Taste quiz progress' })).toBeVisible();
  await skipBtn.click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
}

async function deleteCurrentAccount(page: Page): Promise<void> {
  try {
    const origin = page.url().startsWith('http') ? new URL(page.url()).origin : 'http://127.0.0.1:4173';
    await page.request.delete(`${origin}/api/auth/account`, {
      headers: { Origin: origin },
    });
  } catch {
    // Best-effort cleanup; ignore if account was already removed or context closed.
  }
}

async function assertNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const result = await page.evaluate(() => {
    const docEl = document.documentElement;
    const scrollWidth = docEl.scrollWidth;
    const clientWidth = docEl.clientWidth;
    const offenders: string[] = [];
    if (scrollWidth > clientWidth) {
      const vw = clientWidth;
      for (const el of Array.from(document.querySelectorAll('*'))) {
        if (!(el instanceof HTMLElement)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.right > vw + 1) {
          offenders.push(
            `${el.tagName.toLowerCase()}.${(el.className || '').toString().slice(0, 60)} right=${Math.round(rect.right)}>${vw}`,
          );
          if (offenders.length >= 6) break;
        }
      }
    }
    return { scrollWidth, clientWidth, offenders };
  });
  expect(
    result.scrollWidth,
    `Horizontal overflow on ${label}: scrollWidth=${result.scrollWidth} > clientWidth=${result.clientWidth}. Offenders: ${result.offenders.join(' | ')}`,
  ).toBeLessThanOrEqual(result.clientWidth);
}

async function assertMinTouchTargets(page: Page, label: string): Promise<void> {
  const violations = await page.evaluate(() => {
    const issues: string[] = [];
    const selector = [
      'header button',
      'header a',
      'nav button',
      'nav a',
      'main button',
      'main select',
      'main a.u-btn-primary',
      'main a.u-btn-secondary',
      'main input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not(.sr-only)',
    ].join(',');

    for (const el of Array.from(document.querySelectorAll(selector))) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.classList.contains('u-skip-link') || el.classList.contains('sr-only')) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.height < 43.5) {
        issues.push(
          `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.innerText || '').trim().slice(0, 40)}" h=${rect.height.toFixed(1)}`,
        );
      }
    }
    return issues;
  });
  expect(violations, `Sub-44px touch targets on ${label}: ${violations.join(', ')}`).toEqual([]);
}

async function clickBottomTab(page: Page, tabLabel: string): Promise<void> {
  await page.locator('nav').getByRole('button', { name: tabLabel, exact: true }).click();
}

test('1. mobile shell, landmarks, dynamic titles, touch targets, IME guard & 320px/390px overflow', async ({
  page,
  context,
}) => {
  const errors = attachErrorCollector(page);
  const ipOctet = 20 + Math.floor(Math.random() * 50);

  try {
    await registerFreshUser(page, context, ipOctet);

    const skipLink = page.locator('a.u-skip-link[href="#main-content"]');
    await expect(skipLink).toHaveCount(1);
    await expect(page.locator('nav')).toHaveAttribute('aria-label', 'Primary');

    const tabs: Array<{ label: string; titlePattern: RegExp }> = [
      { label: 'Discover', titlePattern: /Discover — Umami/ },
      { label: 'Ask AI', titlePattern: /Ask AI — Umami/ },
      { label: 'Scan', titlePattern: /Scan — Umami/ },
      { label: 'Diary', titlePattern: /Diary — Umami/ },
      { label: 'My Taste', titlePattern: /My Taste — Umami/ },
    ];

    for (const tab of tabs) {
      await page.setViewportSize({ width: 390, height: 844 });
      await clickBottomTab(page, tab.label);
      await expect(page).toHaveTitle(tab.titlePattern);
      await expect(page.locator('h1:visible')).toHaveCount(1);
      await assertNoHorizontalOverflow(page, `${tab.label} @390px`);
      await assertMinTouchTargets(page, `${tab.label} @390px`);
      await maybeShot(page, `page-${tab.label}.png`);

      await page.setViewportSize({ width: 320, height: 568 });
      await assertNoHorizontalOverflow(page, `${tab.label} @320px`);
      await page.emulateMedia({ colorScheme: 'dark' });
      await maybeShot(page, `small-${tab.label}.png`);
      await page.emulateMedia({ colorScheme: 'light' });
      if (tab.label === 'Diary') {
        await expect(page.getByRole('search')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Log Meal' })).toBeInViewport();
        const scanMenu = page.getByRole('button', { name: 'Scan a menu' });
        const navBounds = await page.locator('nav').boundingBox();
        const scanBounds = await scanMenu.boundingBox();
        expect(scanBounds!.y + scanBounds!.height).toBeLessThanOrEqual(navBounds!.y);
        await page.emulateMedia({ colorScheme: 'dark' });
        await maybeShot(page, 'diary-empty.png');
        await page.emulateMedia({ colorScheme: 'light' });
        await page.getByRole('button', { name: 'Log Meal' }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
      }
    }

    // IME-safe Enter submit guard on Ask AI (Japanese / Korean / Vietnamese keyboards)
    await page.setViewportSize({ width: 390, height: 844 });
    await clickBottomTab(page, 'Ask AI');
    let askRequests = 0;
    page.on('request', (req) => {
      if (req.url().includes('/api/ask')) askRequests += 1;
    });

    const input = page.locator('#ask-input');
    await page.emulateMedia({ colorScheme: 'dark' });
    await maybeShot(page, 'ask-dark.png');
    await page.getByRole('button', { name: 'Context', exact: true }).click();
    await expect(page.locator('#ask-context')).toBeVisible();
    await page.getByRole('button', { name: 'More suggestions' }).click();
    await page.setViewportSize({ width: 320, height: 568 });
    const lastPrompt = page.getByRole('button', { name: /order my top pick in Japanese/ });
    await lastPrompt.scrollIntoViewIfNeeded();
    await expect(lastPrompt).toBeInViewport({ ratio: 0.99 });
    await input.fill('line one\nline two\nline three');
    await expect(input).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator('nav')).toBeInViewport({ ratio: 0.99 });
    await maybeShot(page, 'ask-expanded.png');
    await page.setViewportSize({ width: 390, height: 844 });
    await input.fill('칼국수 추천해 주세요');
    await input.dispatchEvent('compositionstart');
    await input.evaluate((el) => {
      el.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          keyCode: 229,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    // Keep the IME commit and its Enter in the same task, inside the 50 ms guard.
    await input.evaluate((el) => {
      el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      el.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await expect(input).toHaveValue('칼국수 추천해 주세요');
    expect(askRequests).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await deleteCurrentAccount(page);
  }
});

test('2. South Korea (kr_seoul) dev fixture, Naver/Kakao links & Korean Waiter Card modal', async ({
  page,
  context,
}) => {
  const errors = attachErrorCollector(page);
  const ipOctet = 75 + Math.floor(Math.random() * 50);

  try {
    await registerFreshUser(page, context, ipOctet);

    await page.emulateMedia({ colorScheme: 'dark' });
    await maybeShot(page, 'scan-dark.png');
    await page.setViewportSize({ width: 320, height: 568 });
    const detail = page.getByRole('switch', { name: 'High detail' });
    await detail.click();
    await expect(detail).toBeChecked();
    await expect(page.getByText(/small print or low light/)).toBeVisible();
    await detail.click();
    await expect(detail).not.toBeChecked();
    await maybeShot(page, 'scan-small.png');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light' });
    await maybeShot(page, 'scan-light.png');
    await page.getByRole('button', { name: 'Seoul BBQ' }).click();
    await expect(page.getByText('DEV FIXTURE:', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('명동 손칼국수').first()).toBeVisible();
    await expect(page.getByText(/₩/).first()).toBeVisible();

    await expect(page.getByText('Try a sample menu')).toBeHidden();
    await page.getByRole('button', { name: 'New scan' }).click();
    await expect(page.getByText('Try a sample menu')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.locator('#recent-scans-select')).toHaveValue(/.+/);
    const dishImage = page.locator('article img[src="/dishes/kalguksu.webp"]').first();
    await expect(dishImage).toHaveAttribute('alt', /Example photo.*Kalguksu/);
    await dishImage.scrollIntoViewIfNeeded();
    await expect.poll(() => dishImage.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(200);
    await maybeShot(page, 'kalguksu.png');

    const naverLink = page.getByRole('link', { name: 'Open in Naver Map' });
    const kakaoLink = page.getByRole('link', { name: 'Open in KakaoMap' });
    await expect(naverLink).toBeVisible();
    await expect(kakaoLink).toBeVisible();
    await expect(page.getByRole('link', { name: /^Directions$/ })).toHaveCount(0);

    await assertNoHorizontalOverflow(page, 'Scan KR fixture @390px');
    await assertMinTouchTargets(page, 'Scan KR fixture @390px');

    // Verify Tailwind v4 pl-9 utility applies cleanly on search input (no icon overlap)
    const scanSearchPadLeft = await page
      .getByPlaceholder('Search dishes or ingredients…')
      .evaluate((el) => parseFloat(window.getComputedStyle(el).paddingLeft));
    expect(scanSearchPadLeft).toBeGreaterThanOrEqual(34);

    // Capture top recommendations viewport shot cleanly
    await page.getByRole('heading', { name: 'Top Recommendations' }).scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -76));
    await maybeShot(page, '01-scan-kr-light.png');

    // Open Waiter Card on the first dish
    await page.getByRole('button', { name: 'Waiter Card' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(page.locator('h1:visible')).toHaveCount(1);
    await expect(dialog.locator('h2')).toContainText('Show to Waiter');

    const koChip = dialog.getByRole('button', { name: '한국어' });
    await expect(koChip).toHaveAttribute('data-active', 'true');
    await expect(dialog.getByText(/부탁드립니다|주세요/)).toBeVisible();

    await dialog.getByRole('button', { name: 'Increase quantity' }).click();
    await expect(dialog.locator('.tabular-nums', { hasText: '2' })).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Korean Waiter Card modal @390px');
    await maybeShot(page, '02-waiter-kr-modal.png');

    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await deleteCurrentAccount(page);
  }
});

test('3. Family Meal Planner, independent allergy isolation, dark mode & adaptive taste learning', async ({
  page,
  context,
}) => {
  const errors = attachErrorCollector(page);
  const ipOctet = 130 + Math.floor(Math.random() * 50);

  try {
    await registerFreshUser(page, context, ipOctet, 'Minseo');

    // Add child profile "Minji" with strict shellfish allergy
    await clickBottomTab(page, 'My Taste');
    await page.getByRole('button', { name: 'Add Member' }).click();
    const memberDialog = page.getByRole('dialog');
    await memberDialog.locator('#member-name').fill('Minji');
    await memberDialog.locator('#member-role').selectOption('child');
    await memberDialog.getByRole('button', { name: 'Add Profile' }).click();
    await expect(memberDialog).not.toBeVisible();

    await expect(page.getByRole('heading', { name: 'Minji', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Edit tastes' }).click();
    const onboardDialog = page.getByRole('dialog');
    await onboardDialog.getByRole('button', { name: 'Quick Editor' }).click();
    await page.setViewportSize({ width: 320, height: 568 });
    const sliders = onboardDialog.getByRole('slider');
    await expect(sliders).toHaveCount(5);
    await sliders.first().press('Home');
    await expect(sliders.first()).toHaveValue('1');
    await sliders.first().press('End');
    await expect(sliders.first()).toHaveValue('5');
    expect(await onboardDialog.locator('.overflow-y-auto').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await onboardDialog.getByRole('button', { name: 'Shellfish', exact: true }).click();
    await onboardDialog.getByRole('button', { name: 'Save Preferences' }).click();
    await expect(onboardDialog).not.toBeVisible();

    // Load Seoul dev fixture, select both profiles, switch to Family Match
    await clickBottomTab(page, 'Scan');
    await page.getByRole('button', { name: 'Seoul BBQ' }).click();
    await expect(page.getByText('명동 손칼국수').first()).toBeVisible();

    await page.getByRole('button', { name: /Minji \(child\)/i }).click();
    await page.getByRole('button', { name: 'Family Match', exact: true }).click();

    const familySection = page.locator('section', { hasText: 'Family Recommendation Summary' });
    await expect(familySection).toBeVisible();
    await expect(familySection.getByText('Per-person top picks')).toBeVisible();
    await expect(familySection.getByText('Suggested À La Carte Table Plan')).toBeVisible();
    await expect(familySection.getByText(/not a bundled set menu|à la carte/i).first()).toBeVisible();

    // Verify shellfish pancake (해물파전) is NOT placed inside the safe à la carte table plan
    const tablePlanList = familySection
      .getByText('Suggested À La Carte Table Plan')
      .locator('xpath=ancestor::div[2]//ul');
    await expect(tablePlanList).not.toContainText('해물파전');
    await expect(page.getByText('Strict exclusion conflict').first()).toBeVisible();

    // Toggle Dark Mode via header theme button
    await page.getByRole('button', { name: /Switch to dark mode/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await assertNoHorizontalOverflow(page, 'Family Match dark mode @390px');
    await familySection.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -76));
    await maybeShot(page, '03-family-dark.png');

    // Rate Jeju Black Pork Belly BBQ 2★ + Too fatty (0 AI calls)
    const porkCard = page.locator('article', { hasText: '제주 흑돼지 삼겹살 구이' }).first();
    await porkCard.getByRole('button', { name: 'Rate' }).click();
    const rateDialog = page.getByRole('dialog');
    await rateDialog.getByRole('button', { name: '2 stars' }).click();
    await rateDialog.getByRole('button', { name: 'Too fatty', exact: true }).click();
    await rateDialog.getByRole('button', { name: 'Save Rating' }).click();
    await expect(rateDialog).not.toBeVisible();

    // Verify entry appears in Food Diary
    await clickBottomTab(page, 'Diary');
    await expect(page.getByText(/Jeju Black Pork|제주 흑돼지 삼겹살 구이/).first()).toBeVisible();

    await maybeShot(page, 'diary-meal.png');
    await page.getByRole('button', { name: 'Filters' }).click();
    await page.getByRole('button', { name: /Favorites/ }).click();
    await expect(page.getByText('No meals match your filters.')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.locator('article')).toHaveCount(1);
    await page.getByRole('button', { name: 'Export' }).click();
    await expect(page.getByRole('link', { name: 'CSV' })).toHaveAttribute('href', /format=csv/);
    await expect(page.getByRole('link', { name: 'JSON' })).toHaveAttribute('href', /format=json/);
    await assertMinTouchTargets(page, 'Diary with meal');
    await assertNoHorizontalOverflow(page, 'Diary with meal');

    // Switch back to parent profile on My Taste and verify learned negative fatty/rich signal
    await clickBottomTab(page, 'My Taste');
    await page.locator('section[aria-label="Household profiles"]').getByRole('button', { name: /Minseo/i }).click();
    await expect(page.getByText(/fatty|rich/i).first()).toBeVisible();
    await expect(page.getByText(/-\d+\.\d{2}/).first()).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await deleteCurrentAccount(page);
  }
});

test('4. Discover Place-ID-less Korean branch (Naver Map URL) + Vietnamese UI toggle', async ({
  page,
  context,
}) => {
  const errors = attachErrorCollector(page);
  const ipOctet = 185 + Math.floor(Math.random() * 50);

  try {
    await registerFreshUser(page, context, ipOctet);

    await clickBottomTab(page, 'Discover');
    const filters = page.getByRole('button', { name: 'Filters' });
    await expect(page.locator('#discover-price')).toBeHidden();
    await maybeShot(page, 'discover-light.png');
    await page.emulateMedia({ colorScheme: 'dark' });
    await maybeShot(page, 'discover-dark.png');
    await filters.click();
    await page.getByRole('button', { name: 'Open now' }).click();
    await page.locator('#discover-price').selectOption('PRICE_LEVEL_MODERATE');
    await page.setViewportSize({ width: 320, height: 568 });
    await assertNoHorizontalOverflow(page, 'Discover filters');
    await assertMinTouchTargets(page, 'Discover filters');
    await maybeShot(page, 'filters.png');
    await filters.click();
    await expect(filters).toContainText('2');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Add Branch' }).click();
    const addDialog = page.getByRole('dialog');
    await addDialog.locator('#discover-map-url').fill('https://map.naver.com/p/entry/place/1234567890');
    await addDialog.getByRole('button', { name: 'Parse Branch URL' }).click();
    await expect(addDialog.locator('#discover-add-country')).toHaveValue('KR');

    await addDialog.locator('#discover-add-name').fill('Myeongdong Kyoja Test Branch');
    await addDialog.locator('#discover-add-native').fill('명동교자 본점');
    await addDialog.locator('#discover-add-city').fill('Seoul');
    await addDialog.getByRole('button', { name: /Confirm & Save Branch/i }).click();
    await expect(addDialog).not.toBeVisible();

    const branchCard = page.locator('article', { hasText: 'Myeongdong Kyoja Test Branch' });
    await expect(branchCard).toBeVisible();
    await expect(branchCard.getByRole('link', { name: 'Open in Naver Map' })).toBeVisible();
    await expect(branchCard.getByRole('link', { name: 'Open in KakaoMap' })).toBeVisible();
    await expect(branchCard.getByRole('link', { name: /^Directions$/ })).toHaveCount(0);

    // Verify Preferences & Privacy defaults to English with no interface language selector
    await clickBottomTab(page, 'My Taste');
    const history = page.locator('details').filter({ hasText: 'Version history' });
    await history.locator('summary').click();
    const links = history.getByRole('link');
    await expect(links).toHaveCount(10);
    await expect(links.first()).toHaveAttribute('href', /^https:\/\/github\.com\/stagius24-cell\/umami\/commit\/[a-f0-9]{40}$/);
    await expect(page.locator('#pref-ui-lang')).toHaveCount(0);
    await expect(page.locator('#pref-trans-lang')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('nav')).toHaveAttribute('aria-label', 'Primary');

    await clickBottomTab(page, 'Discover');
    await page.evaluate(() => window.scrollTo(0, 0));
    const discoverSearchPadLeft = await page
      .locator('main input[type="search"], main input.pl-9')
      .first()
      .evaluate((el) => parseFloat(window.getComputedStyle(el).paddingLeft));
    expect(discoverSearchPadLeft).toBeGreaterThanOrEqual(34);
    await assertNoHorizontalOverflow(page, 'Discover EN @390px');
    await maybeShot(page, '04-discover-vi.png');

    await page.setViewportSize({ width: 320, height: 568 });
    await assertNoHorizontalOverflow(page, 'Discover EN @320px');
    expect(errors).toEqual([]);
  } finally {
    await deleteCurrentAccount(page);
  }
});

test('5. Labeled dev fixture crops a matching photo from the second uploaded page', async ({ page, context }) => {
  try {
    await registerFreshUser(page, context, 241);
    const origin = new URL(page.url()).origin;
    const response = await page.request.post('/api/menus/dev-fixture', {
      headers: { Origin: origin },
      data: { preset: 'kr_seoul', targetLanguage: 'en' },
    });
    expect(response.ok()).toBeTruthy();
    const fixture = await response.json();
    expect(fixture.menu.isDevFixture).toBe(true);
    fixture.menu.pageCount = 2;
    Object.assign(fixture.menu.dishes[0], { sourceImageRef: 'page-2', imageRegion: [0, 500, 500, 1000] });
    await page.route('**/api/menus/scan', route => route.fulfill({ json: fixture }));

    const images = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 400;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = 'red';
      ctx.fillRect(0, 0, 800, 400);
      const first = canvas.toDataURL();
      ctx.fillStyle = 'blue';
      ctx.fillRect(400, 0, 400, 200);
      return [first, canvas.toDataURL()];
    });
    await page.locator('input[type=file][multiple]').setInputFiles(images.map((url, i) => ({
      name: `page-${i}.png`, mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64'),
    })));
    await expect(page.getByAltText('Menu page 2')).toBeVisible();
    await page.getByRole('button', { name: 'Analyze Menu' }).click();
    await expect(page.getByText('DEV FIXTURE:', { exact: true }).first()).toBeVisible();
    const photo = page.locator('figure').filter({ hasText: 'Menu photo' }).locator('img').first();
    await expect(photo).toHaveAttribute('alt', fixture.menu.dishes[0].translatedName);
    await photo.scrollIntoViewIfNeeded();
    const blue = await photo.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.drawImage(img, 0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data[2];
    });
    expect(blue).toBeGreaterThan(240);
    await page.setViewportSize({ width: 320, height: 568 });
    await assertNoHorizontalOverflow(page, 'Menu photo @320px');
  } finally {
    await deleteCurrentAccount(page);
  }
});
