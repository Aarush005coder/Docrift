import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';

test.describe('DocuPolish End-to-End & WCAG 2.2 AA', () => {
  test('full journey: register, upload real DOCX, review & accept visual, reload, export DOCX, axe scan', async ({
    page,
  }) => {
    const email = `e2e_${Date.now()}@example.com`;

    // 1. Register
    await page.goto('/register');
    await page.getByLabel('Full name').fill('E2E Tester');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password (min 10 characters)').fill('StrongPassword123!');
    await page.getByRole('button', { name: 'Create Account' }).click();

    await expect(page).toHaveURL('/');
    await expect(
      page.getByText('Turn ordinary documents into beautiful documents.'),
    ).toBeVisible();

    // Axe accessibility check on Home & Upload
    const homeAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(homeAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
      [],
    );

    // 2. Upload real DOCX sample
    const sampleDocx = path.resolve('..', 'samples', 'q3_operations_report.docx');
    await page.locator('#doc-upload-input').setInputFiles(sampleDocx);
    await expect(page.getByText('q3_operations_report.docx')).toBeVisible();
    await page.getByRole('button', { name: /Enhance My Document/i }).click();

    // 3. Processing page completes 5 stages & opens Editor
    await expect(page).toHaveURL(/\/documents\/.+\/processing/);
    await expect(page.getByText('Document ready for review')).toBeVisible({ timeout: 25_000 });
    await page.getByRole('button', { name: 'Open Editor' }).click();

    // 4. Document Editor: verify suggestions & accept one, then reload
    await expect(page).toHaveURL(/\/documents\/.+\/editor/);
    const editorAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      editorAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);

    const acceptButtons = page.getByRole('button', { name: 'Accept' });
    await expect(acceptButtons.first()).toBeVisible({ timeout: 10_000 });
    await acceptButtons.first().click();
    await expect(page.getByText(/Saved · v2/)).toBeVisible({ timeout: 10_000 });

    // Reload browser and confirm persisted state
    await page.reload();
    await expect(page.getByText(/Saved · v2/)).toBeVisible({ timeout: 10_000 });

    // Check mobile viewport layout (390x844) switches cleanly to tabs
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('tab', { name: /Outline/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Visuals/i })).toBeVisible();

    // 5. Navigate to Export and generate DOCX
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'Export' }).click();
    await expect(page).toHaveURL(/\/documents\/.+\/export/);
    await page.getByRole('button', { name: /Download as DOCX/i }).click();
    await expect(page.getByText('DOCX export complete')).toBeVisible({ timeout: 15_000 });

    const exportAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      exportAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);
  });
});
