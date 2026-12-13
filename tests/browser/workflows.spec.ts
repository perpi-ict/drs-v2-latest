import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const accounts = JSON.parse(readFileSync(resolve('.data/demo-accounts.json'), 'utf8'));
const admin = accounts.find((account: any) => account.username === 'showcase.admin');
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => {
    throw new Error('Browser error: ' + error.message);
  });
});
async function login(page: any) {
  await page.goto('/login');
  await page.getByLabel('Username', { exact: true }).fill(admin.username);
  await page.getByLabel('Password', { exact: true }).fill(admin.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
}
test('login, navigation and real document workflow remain usable without extra instructions', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('link', { name: 'Send Document', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Send Document', exact: true })).toBeVisible();
  await page
    .getByLabel('From office', { exact: true })
    .selectOption('Administrative and Finance Division');
  await page.getByLabel('Document type', { exact: true }).selectOption('Letters');
  await page.getByLabel('Details', { exact: true }).fill('IT Day browser test ' + Date.now());
  await page.getByLabel('Purpose', { exact: true }).fill('End-to-end showcase');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page
    .getByLabel('To office', { exact: true })
    .selectOption('Office of the Executive Director');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Send Document', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Document Details', exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Document sent successfully.');
  const routing = await page.locator('.routing-heading').innerText();
  expect(routing).toMatch(/^PERPI-L-\d{6}$/);
  await page.getByRole('button', { name: 'Update status', exact: true }).click();
  const statusDialog = page.getByRole('dialog', { name: 'Update status' });
  await statusDialog.getByLabel('Status', { exact: true }).selectOption('Received');
  await statusDialog.getByLabel('Comments', { exact: true }).fill('Received for testing.');
  await statusDialog.getByRole('button', { name: 'Update status', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Status updated.');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const desktopViewport = page.viewportSize()!;
  for (const viewport of [desktopViewport, { width: 320, height: 480 }]) {
    await page.setViewportSize(viewport);
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(14);
    expect(bounds.y).toBeGreaterThanOrEqual(14);
    expect(bounds.x + bounds.width / 2).toBeCloseTo(viewport.width / 2, 0);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height - 14);
  }
  await page.setViewportSize(desktopViewport);
  await dialog.getByLabel('Purpose', { exact: true }).fill('Updated showcase purpose');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status')).toContainText('Document updated.');
  await expect(page.getByText('Updated showcase purpose', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Update status', exact: true }).click();
  await statusDialog.getByLabel('Status', { exact: true }).selectOption('Completed');
  await statusDialog.getByLabel('Paper use').selectOption('paperless');
  await statusDialog.getByRole('button', { name: 'Update status', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Status updated.');
  await page.getByRole('link', { name: 'Archive', exact: true }).first().click();
  await page.getByRole('searchbox', { name: 'Search documents' }).fill(routing);
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.getByRole('link', { name: routing, exact: true })).toBeVisible();
  await page.goto('/documents/' + routing + '/print');
  await expect(page.getByRole('heading', { name: 'DOCUMENT ROUTING SLIP' })).toBeVisible();
  await expect(page.getByAltText('Document verification QR code')).toBeVisible();
  await page.screenshot({ path: '.data/screenshots/routing-slip.png', fullPage: true });
  await page.goto('/verify?routing_number=' + routing);
  await expect(page.getByRole('heading', { name: 'Verified document' })).toBeVisible();
  await expect(page.getByText('Updated showcase purpose')).toHaveCount(0);
});
test('accessibility, keyboard focus, mobile navigation, reports and administration', async ({
  page,
}) => {
  await page.goto('/login');
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  await login(page);
  await page.screenshot({ path: '.data/screenshots/dashboard.png', fullPage: true });
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.getByRole('link', { name: 'Reports', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeEnabled();
  await page.getByRole('link', { name: 'Metrics', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Productivity metrics' })).toBeVisible();
  await page.getByRole('link', { name: 'Manage Users', exact: true }).click();
  await expect(page.getByText(admin.username, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Create User', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBeTruthy();
  await page.waitForFunction(
    () => document.querySelector('.sidebar')!.getBoundingClientRect().right <= 0,
  );
  await page.screenshot({ path: '.data/screenshots/mobile.png', fullPage: true });
});
