import { expect, test } from '@playwright/test';

test('JEV opens the shared level card and fails closed on demo data', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
        localStorage.setItem('btc-terminal-ui-v1', JSON.stringify({ version: 1, state: {
            activeWorkspace: 'MARKET STRUCTURE', dataMode: 'DEMO', timeframe: '1H',
        } }));
    });
    await page.goto('/');
    await page.getByTestId('workspace-switcher-trigger').click();
    await page.getByRole('button', { name: /JEV Assistant/ }).click();
    await expect(page.getByRole('heading', { name: 'JEV Setup Card' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Watch a call or put wall' })).toBeVisible();
    await expect(page.locator('#jev-watch-level option')).toHaveCount(1);
    await expect(page.getByTestId('jev-prior-extremes')).toBeVisible();
    await page.getByText('Prior ranges (UTC)', { exact: true }).click();
    await expect(page.getByText('Background context only. No chart lines or additional watch decisions.')).toBeVisible();
    await expect(page.getByTestId('jev-verdict-badge')).toHaveText('INSUFFICIENT DATA');
    await expect(page.getByRole('button', { name: 'Open manual paper ticket' })).toBeDisabled();
    await page.getByRole('button', { name: 'Tips: how to use this card' }).click();
    await expect(page.getByText('Visit boundaries freeze at first contact.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: '5m', exact: true }).click();
    await expect(page.getByText('Study basis 1H · Confirmation 15m · Manual paper review')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open manual paper ticket' })).toBeDisabled();
    await expect(page.getByTestId('jev-verdict-badge')).toHaveText('INSUFFICIENT DATA');
    expect(errors).toEqual([]);
});
