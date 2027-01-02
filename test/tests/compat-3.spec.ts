import { expect, test, type Page } from '@playwright/test';
import { pointerFor, swipe, waitForRest } from '../../packages/conformance/src/gestures';
import { openDrawer } from './helpers';

const log = (page: Page) => page.getByTestId('log').locator('li').allTextContents();

test.beforeEach(async ({ page }) => {
  await page.goto('/compat-3');
});

test('one outside press runs onPointerDownOutside once, with the pressed element as target', async ({ page }) => {
  await openDrawer(page, 'press-trigger', 'press-content');
  await page.mouse.click(10, 10);
  await page.waitForTimeout(300);
  expect(await log(page)).toEqual(['outside:press-overlay']);
  // Prevented on pointerdown, so the rest of the press doesn't close it either.
  await expect(page.getByTestId('press-content')).toBeVisible();
});

test('a drawer anchored with right-0 sits against the right edge', async ({ page }) => {
  await openDrawer(page, 'corner-trigger', 'corner-content');
  const content = page.getByTestId('corner-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  expect(Math.round(box.x + box.width)).toBe(page.viewportSize()!.width);
});

test('an inline bottom inset becomes one gap, not two', async ({ page }) => {
  await openDrawer(page, 'inline-trigger', 'inline-content');
  const content = page.getByTestId('inline-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  expect(Math.round(page.viewportSize()!.height - (box.y + box.height))).toBe(32);
});

test('resizing while open keeps animations inside the drawer running', async ({ page }) => {
  await openDrawer(page, 'animated-trigger', 'animated-content');
  await page.waitForTimeout(1000);
  const time = () => page.getByTestId('animated').evaluate((el) => Number(el.getAnimations()[0]?.currentTime ?? 0));
  const before = await time();
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: viewport.width - 40, height: viewport.height - 40 });
  await page.waitForTimeout(300);
  expect(await time()).toBeGreaterThan(before);
  // The offsets still apply at the new size.
  const box = (await page.getByTestId('animated-content').boundingBox())!;
  expect(Math.round(viewport.height - 40 - (box.y + box.height))).toBe(16);
});

test('autoFocus skips hidden fields and inert subtrees', async ({ page }) => {
  await openDrawer(page, 'autofocus-trigger', 'autofocus-content');
  await expect(page.getByTestId('autofocus-visible')).toBeFocused();
});

test("a non-modal drawer's onOpenAutoFocus can focus the page", async ({ page }) => {
  await openDrawer(page, 'page-focus-trigger', 'page-focus-content');
  await page.waitForTimeout(300);
  await expect(page.getByTestId('page-button')).toBeFocused();
});

test('onCloseAutoFocus runs when an open drawer is unmounted', async ({ page }) => {
  await openDrawer(page, 'unmount-trigger', 'unmount-content');
  await page.getByTestId('unmount-now').click();
  await expect.poll(() => log(page)).toEqual(['closeAutoFocus']);
});

test('a decorative handle calls its onClick', async ({ page }) => {
  await openDrawer(page, 'handle-trigger', 'handle-content');
  await page.getByTestId('handle').click({ force: true });
  await expect.poll(() => log(page)).toEqual(['handle']);
});

test("Portal container={null} renders into body, over the root's container", async ({ page }) => {
  await openDrawer(page, 'null-trigger', 'null-content');
  expect(await page.getByTestId('null-content').evaluate((el) => !!el.closest('[data-testid=box]'))).toBe(false);
});

test.describe('In a shadow root', () => {
  test('presses and focus inside the drawer are not outside', async ({ page }) => {
    await page.getByTestId('shadow-trigger').click();
    await waitForRest(page.getByTestId('shadow-content'));
    await page.getByTestId('shadow-button').click();
    await page.getByTestId('shadow-button').focus();
    await page.waitForTimeout(200);
    expect(await log(page)).toEqual([]);
  });

  test('a handleOnly drawer drags by its handle', async ({ page }, testInfo) => {
    // UI SDK's touch listener reads `event.target` on the document, which is the shadow host.
    test.fixme(pointerFor(testInfo) === 'touch', 'Touch drags inside shadow roots need a UI SDK fix');
    await page.getByTestId('shadow-trigger').click();
    const content = page.getByTestId('shadow-content');
    await waitForRest(content);
    const height = (await content.boundingBox())!.height;
    await swipe(page, page.getByTestId('shadow-handle'), { dy: height * 0.8, pointer: pointerFor(testInfo) });
    await expect(content).toBeHidden();
  });
});

test.describe('A web component inside the drawer', () => {
  test('a drag on its no-drag area keeps the drawer open', async ({ page }, testInfo) => {
    test.skip(
      pointerFor(testInfo) === 'touch',
      'UI SDK reads touch targets at the document, see the shadow-root fixme',
    );
    await openDrawer(page, 'component-trigger', 'component-content');
    const content = page.getByTestId('component-content');
    await waitForRest(content);
    const pad = (await page.getByTestId('pad').boundingBox())!;
    await page.mouse.move(pad.x + pad.width / 2, pad.y + 10);
    await page.mouse.down();
    for (let step = 1; step <= 10; step++) await page.mouse.move(pad.x + pad.width / 2, pad.y + 10 + step * 40);
    await page.mouse.up();
    await page.waitForTimeout(600);
    await expect(content).toBeVisible();
  });

  test('pressing and focusing inside it are not outside', async ({ page }) => {
    await openDrawer(page, 'component-trigger', 'component-content');
    await page.getByTestId('pad-button').click();
    await page.waitForTimeout(200);
    expect(await log(page)).toEqual([]);
  });

  test('focus inside it counts as inside the drawer, on open and on close', async ({ page }) => {
    // The element is defined once the page hydrates.
    await page.waitForFunction(() => !!customElements.get('vaul-test-pad'));
    await page.getByTestId('component-trigger').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('component-content')).toBeVisible();
    await expect(page.getByTestId('pad-button')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect.poll(() => log(page)).toEqual(['component:close']);
    await expect(page.getByTestId('component-trigger')).toBeFocused();
  });
});

test('a drawer mounted open calls onCloseAutoFocus once, on close', async ({ page }) => {
  await page.getByTestId('mount-open').click();
  const content = page.getByTestId('mounted-open-content');
  await waitForRest(content);
  await page.waitForTimeout(200);
  expect(await log(page)).toEqual([]);
  await page.getByTestId('mounted-open-close').click();
  await expect(content).toBeHidden();
  await expect.poll(() => log(page)).toEqual(['mountedOpen:closeAutoFocus']);
});

test("v1's unitless snap points are pixels", async ({ page }) => {
  await openDrawer(page, 'unitless-trigger', 'unitless-content');
  const content = page.getByTestId('unitless-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  expect(Math.round(page.viewportSize()!.height - box.y)).toBe(200);
  await expect(page.getByTestId('unitless-snap')).toHaveText('200');
});

test('a percentage bottom inset is a share of the screen height', async ({ page }) => {
  await openDrawer(page, 'percent-trigger', 'percent-content');
  const content = page.getByTestId('percent-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  const height = page.viewportSize()!.height;
  expect(Math.abs(height - (box.y + box.height) - height * 0.1)).toBeLessThan(1.5);
});

test('a percentage bottom inset inside a container is a share of the container', async ({ page }) => {
  await page.getByTestId('percent-box').scrollIntoViewIfNeeded();
  await openDrawer(page, 'percent-box-trigger', 'percent-box-content');
  const content = page.getByTestId('percent-box-content');
  await waitForRest(content);
  const frame = (await page.getByTestId('percent-box').boundingBox())!;
  const box = (await content.boundingBox())!;
  expect(Math.abs(frame.y + frame.height - (box.y + box.height) - 40)).toBeLessThan(1.5);
});

test('autoFocus skips fields in a disabled fieldset, and onOpenAutoFocus targets the content', async ({ page }) => {
  await openDrawer(page, 'fieldset-trigger', 'fieldset-content');
  await expect(page.getByTestId('fieldset-enabled')).toBeFocused();
  await expect.poll(() => log(page)).toEqual(['openAutoFocus:fieldset-content']);
});

test("styles written against the content's id keep its offsets", async ({ page }) => {
  await openDrawer(page, 'id-trigger', 'id-content');
  const content = page.getByTestId('id-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(Math.round(viewport.height - (box.y + box.height))).toBe(40);
  expect(Math.round(viewport.width - (box.x + box.width))).toBe(40);
});

test('a percentage inside calc() is a share of the screen height', async ({ page }) => {
  await openDrawer(page, 'calc-trigger', 'calc-content');
  const content = page.getByTestId('calc-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  const height = page.viewportSize()!.height;
  expect(Math.abs(height - (box.y + box.height) - (height * 0.1 + 24))).toBeLessThan(1.5);
});

test('removing open content runs onCloseAutoFocus on it and returns focus to the trigger', async ({ page }) => {
  await page.getByTestId('content-off-trigger').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('content-off-content')).toBeVisible();
  await page.getByTestId('content-off-now').click();
  await expect.poll(() => log(page)).toEqual(['contentOff:content-off-content']);
  await expect(page.getByTestId('content-off-trigger')).toBeFocused();
});

test('a quote in the content id does not break focus return', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.getByTestId('quote-trigger').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('quote-content')).toBeVisible();
  await page.getByTestId('quote-close').click();
  await expect.poll(() => log(page)).toEqual(['quote:close']);
  await expect(page.getByTestId('quote-trigger')).toBeFocused();
  expect(errors).toEqual([]);
});

test('in a shadow root, onOpenAutoFocus keeps its pick and closing returns focus', async ({ page }) => {
  await page.getByTestId('focus-shadow-trigger').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('focus-shadow-content')).toBeVisible();
  await expect(page.getByTestId('focus-shadow-pick')).toBeFocused();
  await page.getByTestId('focus-shadow-close').click();
  await expect.poll(() => log(page)).toEqual(['focusShadow:close']);
  await expect(page.getByTestId('focus-shadow-trigger')).toBeFocused();
});

test('a drawer centered with auto margins stays centered between its insets', async ({ page }) => {
  await openDrawer(page, 'centered-trigger', 'centered-content');
  const content = page.getByTestId('centered-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(Math.abs(box.x - (width - box.width) / 2)).toBeLessThan(1.5);
});

test('a drawer with top and bottom insets and no height spans between them', async ({ page }) => {
  await openDrawer(page, 'span-trigger', 'span-content');
  const content = page.getByTestId('span-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  const height = page.viewportSize()!.height;
  expect(Math.round(box.y)).toBe(40);
  expect(Math.round(height - (box.y + box.height))).toBe(40);
});

test('a percentage inset follows its container as it resizes', async ({ page }) => {
  await page.getByTestId('percent-box').scrollIntoViewIfNeeded();
  await openDrawer(page, 'percent-box-trigger', 'percent-box-content');
  const content = page.getByTestId('percent-box-content');
  await waitForRest(content);
  await page.getByTestId('percent-box-shrink').click();
  await expect
    .poll(async () => {
      const frame = (await page.getByTestId('percent-box').boundingBox())!;
      const box = (await content.boundingBox())!;
      return Math.round(frame.y + frame.height - (box.y + box.height));
    })
    .toBe(25);
});

test('a centered drawer with a max width fills the space between its insets up to it', async ({ page }) => {
  await openDrawer(page, 'max-centered-trigger', 'max-centered-content');
  const content = page.getByTestId('max-centered-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  const viewport = page.viewportSize()!;
  const expected = Math.min(448, viewport.width - 32);
  expect(Math.round(box.width)).toBe(expected);
  expect(Math.abs(box.x - (viewport.width - box.width) / 2)).toBeLessThan(1.5);
  expect(Math.round(viewport.height - (box.y + box.height))).toBe(16);
});

test('a drawer sized by its insets keeps them with tall content, which scrolls inside it', async ({ page }) => {
  await openDrawer(page, 'span-scroll-trigger', 'span-scroll-content');
  const content = page.getByTestId('span-scroll-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  const height = page.viewportSize()!.height;
  expect(Math.round(box.y)).toBe(40);
  expect(Math.round(height - (box.y + box.height))).toBe(40);
  const area = page.getByTestId('span-scroll-area');
  expect(await area.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
});

test('a centered content-box drawer keeps its side gaps', async ({ page }) => {
  await openDrawer(page, 'content-box-trigger', 'content-box-content');
  const content = page.getByTestId('content-box-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  const width = page.viewportSize()!.width;
  // 448 plus 32 of padding, or the space between the 16px insets.
  expect(Math.round(box.width)).toBe(Math.min(480, width - 32));
  expect(Math.abs(box.x - (width - box.width) / 2)).toBeLessThan(1.5);
});

test('without autoFocus, opening focuses the drawer rather than its first field', async ({ page }) => {
  await openDrawer(page, 'no-autofocus-trigger', 'no-autofocus-content');
  await expect(page.getByTestId('no-autofocus-content')).toBeFocused();
  await expect(page.getByTestId('no-autofocus-input')).not.toBeFocused();
});

test('a drawer with m-auto stays against its edge, centered across', async ({ page }) => {
  await openDrawer(page, 'm-auto-trigger', 'm-auto-content');
  const content = page.getByTestId('m-auto-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(Math.round(viewport.height - (box.y + box.height))).toBe(0);
  expect(Math.abs(box.x - (viewport.width - box.width) / 2)).toBeLessThan(1.5);
});

test('a drawer focused on open from the keyboard draws no focus ring around itself', async ({ page }) => {
  await page.getByTestId('no-autofocus-trigger').focus();
  await page.keyboard.press('Enter');
  const content = page.getByTestId('no-autofocus-content');
  await expect(content).toBeFocused();
  expect(await content.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
});

test('a non-modal drawer opened from the keyboard closes on Escape', async ({ page }) => {
  await page.getByTestId('nonmodal-keep-trigger').focus();
  await page.keyboard.press('Enter');
  const content = page.getByTestId('nonmodal-keep-content');
  await waitForRest(content);
  await page.keyboard.press('Escape');
  await expect(content).toBeHidden();
});

test('a non-modal drawer opened with a click closes on Escape', async ({ page }) => {
  await page.getByTestId('nonmodal-keep-trigger').click();
  const content = page.getByTestId('nonmodal-keep-content');
  await waitForRest(content);
  await page.keyboard.press('Escape');
  await expect(content).toBeHidden();
});

test("a field with React's autoFocus keeps focus as the drawer opens", async ({ page }) => {
  await page.getByTestId('react-autofocus-trigger').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('react-autofocus-content')).toBeVisible();
  await page.waitForTimeout(300);
  const input = page.getByTestId('react-autofocus-input');
  await expect(input).toBeFocused();
  // Its text isn't selected, so typing adds to it.
  await page.keyboard.type('!');
  await expect(input).toHaveValue('preset query!');
});

test("an email field with React's autoFocus keeps its value as typing starts", async ({ page }) => {
  await page.getByTestId('email-autofocus-trigger').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('email-autofocus-content')).toBeVisible();
  const input = page.getByTestId('email-autofocus-input');
  await expect(input).toBeFocused();
  await page.waitForTimeout(300);
  await page.keyboard.type('x');
  await expect(input).toHaveValue('foo@example.comx');
});

test('a selection onOpenAutoFocus queues for later still applies', async ({ page }) => {
  await page.getByTestId('deferred-select-trigger').focus();
  await page.keyboard.press('Enter');
  const input = page.getByTestId('deferred-select-input');
  await expect(input).toBeFocused();
  await page.waitForTimeout(300);
  await page.keyboard.type('x');
  await expect(input).toHaveValue('x');
});
