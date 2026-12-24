import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

test('editors take focus, explain a bad name and hand focus back', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ak-focus-'));
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && entry[0] !== 'ELECTRON_RUN_AS_NODE',
    ),
  );
  const app = await electron.launch({ args: [resolve('.'), '--data-dir', directory], env });
  const page = await app.firstWindow();
  try {
    const passphrase = 'synthetic focus passphrase';
    await page.getByLabel('Master passphrase', { exact: true }).fill(passphrase);
    await page.getByLabel('Confirm passphrase', { exact: true }).fill(passphrase);
    await page.getByRole('button', { name: 'Create encrypted vault' }).click();

    const add = page.getByRole('button', { name: 'Add item', exact: true });
    await add.click();
    await expect(page.getByRole('heading', { name: 'New vault item' })).toBeFocused();
    const name = page.getByLabel('Item name', { exact: true });
    await name.fill('two words');
    await page.getByLabel('Secret value', { exact: true }).fill('synthetic');
    await expect(name).toHaveAccessibleDescription(/Start with a letter/);
    await expect(page.getByText('Then use only letters')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(add).toBeFocused();

    // Enough items that the last one is below the editor it opens.
    await page.evaluate(async () => {
      for (let i = 10; i < 26; i++)
        await window.agentkey!.saveItem({
          name: `item-${i}`,
          kind: 'secret',
          fields: [{ name: 'value', value: 'synthetic' }],
        });
    });
    const last = page.getByRole('article').filter({ hasText: 'item-25' });
    const edit = last.getByRole('button', { name: 'Edit', exact: true });
    await edit.click();
    const heading = page.getByRole('heading', { name: 'Edit item-25' });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(edit).toBeFocused();

    const remove = last.getByRole('button', { name: 'Delete', exact: true });
    await remove.click();
    const confirm = last.getByRole('group', { name: /^Delete this item/ });
    await expect(confirm).toBeFocused();
    await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(remove).toBeFocused();
    await remove.click();
    await confirm.getByRole('button', { name: 'Confirm deletion', exact: true }).click();
    await expect(last).toHaveCount(0);
    await expect(page.locator('#content')).toBeFocused();

    // This button is disabled while its editor is prepared.
    await page.getByRole('button', { name: '03 Databases' }).click();
    const demo = page.getByRole('button', { name: 'Try SQLite demo', exact: true });
    await demo.click();
    await expect(page.getByRole('heading', { name: 'Choose SQLite access' })).toBeFocused();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(demo).toBeFocused();
  } finally {
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
