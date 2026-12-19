import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Vault } from '../core/vault';

test('show one saved field with a fresh passphrase; hide on cancellation, blur or navigation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ak-reveal-'));
  const password = 'synthetic vault passphrase';
  const vault = new Vault(directory);
  vault.initialize(password);
  vault.saveItem({
    name: 'sample',
    kind: 'login',
    fields: [
      { name: 'password', value: 'synthetic-value' },
      { name: 'username', value: 'synthetic-user' },
    ],
  });
  vault.lock();
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && entry[0] !== 'ELECTRON_RUN_AS_NODE',
    ),
  );
  const app = await electron.launch({ args: [resolve('.'), '--data-dir', directory], env });
  try {
    const page = await app.firstWindow();
    await page.getByLabel('Master passphrase', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
    const show = page.getByRole('button', { name: 'Show sample password' });
    const passphrase = page.getByLabel('Vault passphrase', { exact: true });
    const value = page.getByText('synthetic-value', { exact: true });
    await show.click();
    await passphrase.fill('wrong');
    await passphrase.press('Enter');
    await expect(page.getByRole('alert')).toContainText('Check your vault passphrase');
    await expect(passphrase).toBeFocused();
    await expect(value).toHaveCount(0);
    await expect(passphrase).toHaveValue('');
    await passphrase.fill(password);
    await passphrase.press('Enter');
    await expect(value).toBeVisible();
    await expect(page.getByRole('button', { name: 'Hide sample password' })).toBeFocused();
    await expect(page.getByText('synthetic-user', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Hide sample password' }).click();
    await expect(value).toHaveCount(0);
    await show.click();
    await expect(passphrase).toHaveValue('');
    await passphrase.fill(password);
    await passphrase.press('Enter');
    await expect(value).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(value).toHaveCount(0);
    await show.click();
    await expect(passphrase).toHaveValue('');
    await page.getByRole('button', { name: '05 Activity' }).click();
    await page.getByRole('button', { name: '01 Vault' }).click();
    await expect(value).toHaveCount(0);
    await expect(passphrase).toHaveCount(0);

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    // This valid login stores the password first. Labels and actions must follow field names.
    const username = page.getByLabel('Username', { exact: true });
    const replacement = page.getByLabel('Password', { exact: true });
    await expect(username).toHaveAttribute('type', 'text');
    await expect(replacement).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Generate password', exact: true }).click();
    await expect(username).toHaveValue('');
    await expect(replacement).toHaveValue(/^.{24}$/);
    await replacement.fill('synthetic-replacement');
    await show.click();
    await passphrase.fill(password);
    await passphrase.press('Enter');
    await expect(value).toBeVisible();
    await page.getByRole('button', { name: 'Save encrypted item' }).click();
    await expect(page.getByText('Item updated. Related approvals were revoked.')).toBeVisible();
    await expect(value).toHaveCount(0);

    await show.click();
    await passphrase.fill(password);
    await passphrase.press('Enter');
    await expect(page.getByText('synthetic-replacement', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Show sample username' }).click();
    await passphrase.fill(password);
    await passphrase.press('Enter');
    await expect(page.getByText('synthetic-user', { exact: true })).toBeVisible();

    const opening = app.waitForEvent('window');
    await page.getByRole('button', { name: 'Quick access', exact: true }).click();
    const panel = await opening;
    await panel.getByRole('button', { name: 'Vault', exact: true }).click();
    await panel.getByRole('button', { name: 'Show sample password' }).click();
    await expect(panel.getByLabel('Vault passphrase')).toBeVisible();
    await panel.getByRole('button', { name: 'Close quick access' }).click({ noWaitAfter: true });
    const panelWindow = await app.browserWindow(panel);
    await expect.poll(() => panelWindow.evaluate((view) => view.isVisible())).toBe(false);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
