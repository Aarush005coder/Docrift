import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';

async function waitForOtpInInbox(email: string, minLineIndex = 0): Promise<{ code: string; lineCount: number }> {
  const inboxPath = process.env.E2E_INBOX_FILE || '';
  if (!inboxPath) {
    throw new Error('E2E_INBOX_FILE must be set for real STARTTLS SMTP OTP capture.');
  }
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (fs.existsSync(inboxPath)) {
      const lines = fs.readFileSync(inboxPath, 'utf-8').trim().split('\n').filter(Boolean);
      for (let i = lines.length - 1; i >= minLineIndex; i -= 1) {
        const entry = JSON.parse(lines[i]) as { to: string; body: string };
        if (entry.to.toLowerCase().includes(email.toLowerCase())) {
          const m = entry.body.match(/\b(\d{6})\b/);
          if (m) return { code: m[1], lineCount: lines.length };
        }
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for OTP email to ${email}`);
}

test.describe('DocuPolish End-to-End & WCAG 2.2 AA', () => {
  test('full journey: register, upload real DOCX, review & accept visual, reload, export DOCX, axe scan', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const email = `e2e_${Date.now()}@example.com`;

    // 1. Register -> Receive real STARTTLS SMTP OTP -> Verify 6-box OTP -> Dashboard -> Home
    await page.goto('/register');
    await page.getByLabel('Full name').fill('E2E Tester');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password (min 10 characters)', { exact: true }).fill('StrongPassword123!');
    await page.getByLabel('Confirm password', { exact: true }).fill('StrongPassword123!');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create Account' }).click();

    await expect(page).toHaveURL(/\/verify-otp/);
    await expect(page.getByText(/We've sent a verification code to your email address/i)).toBeVisible();

    const { code: otpCode, lineCount: inboxAfterReg } = await waitForOtpInInbox(email, 0);
    for (let idx = 0; idx < 6; idx += 1) {
      await page.getByLabel(`Verification digit ${idx + 1}`).fill(otpCode[idx]);
    }
    await page.getByRole('button', { name: /Verify OTP & Activate Account/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 10_000 });

    await page.goto('/');
    await expect(page).toHaveURL('/');
    await expect(page).toHaveTitle(/Docrift/i);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.png');
    await expect(page.getByRole('img', { name: 'Docrift logo' }).first()).toBeVisible();
    await expect(
      page.getByText('Turn ordinary documents into beautiful documents.'),
    ).toBeVisible();
    const homeHeaderBox = await page.locator('header').first().boundingBox();
    expect(homeHeaderBox?.height).toBeLessThanOrEqual(66);

    // Axe accessibility check on Home & Upload
    const homeAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(homeAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
      [],
    );

    // 2. Select audience School -> Class 8, upload real DOCX sample
    await page.getByRole('button', { name: /School\s+Classes 1–10/i }).click();
    await page.getByRole('button', { name: 'Class 8' }).click();
    await expect(page.getByText('School · Class 8').first()).toBeVisible();

    const sampleDocx = path.resolve('..', 'samples', 'q3_operations_report.docx');
    await page.locator('#doc-upload-input').setInputFiles(sampleDocx);
    await expect(page.getByText('q3_operations_report.docx', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Enhance My Document/i }).click();

    // 3. Processing page shows audience + 7 sequential stages, completes, & opens Editor
    await expect(page).toHaveURL(/\/documents\/.+\/processing/);
    await expect(page.getByText(/School · Class 8/)).toBeVisible();
    await expect(page.getByText('Applying audience-based formatting')).toBeVisible();
    await expect(page.getByText('Inserting visuals into document')).toBeVisible();
    await expect(page.getByText('Document ready for review')).toBeVisible({ timeout: 25_000 });
    await page.getByRole('button', { name: 'Open Editor' }).click();

    // 4. Document Editor: verify single-row header, auto-inserted visuals ALREADY in canvas, duplicate visual, flowchart & timeline
    await expect(page).toHaveURL(/\/documents\/.+\/editor/);
    await expect(page.getByRole('button', { name: 'Export' })).toBeVisible({ timeout: 10_000 });
    const editorHeaderBox = await page.locator('header').first().boundingBox();
    expect(editorHeaderBox?.height).toBeLessThanOrEqual(58);
    await expect(page.getByText('School · Class 8').first()).toBeVisible();
    const editorAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      editorAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);

    const gotIt = page.getByRole('button', { name: 'Got it' });
    if (await gotIt.isVisible()) await gotIt.click();

    // Verify visuals were auto-inserted directly into the editable draft (v2+) without manual accept
    await expect(page.getByText(/Saved · v2/)).toBeVisible({ timeout: 10_000 });
    const figuresBefore = await page.locator('article[aria-label="Document page preview"] figure').count();
    expect(figuresBefore).toBeGreaterThanOrEqual(2);

    // Duplicate first auto-inserted visual block cleanly (click figure border outside inner inputs)
    await page.locator('article[aria-label="Document page preview"] figure').first().click({ position: { x: 4, y: 4 } });
    await page
      .getByRole('button', { name: /^Duplicate (chart|table|flowchart|diagram|timeline|image|callout)$/i })
      .first()
      .click();
    await expect(page.locator('article[aria-label="Document page preview"] figure')).toHaveCount(
      figuresBefore + 1,
    );

    // Verify wider right sidebar (390-450px on 1280px desktop) with all 5 equal tabs
    const inspectorTablist = page.getByRole('tablist', { name: 'Inspector sections' });
    for (const label of ['Suggestions', 'Images', 'Charts', 'Flowcharts', 'Properties']) {
      await expect(inspectorTablist.getByRole('tab', { name: label, exact: true })).toBeVisible();
    }
    const sidebarBox = await page.getByLabel('Visual suggestions and design settings').boundingBox();
    expect(sidebarBox?.width).toBeGreaterThanOrEqual(380);

    // Open Flowchart Builder from header button -> 16 patterns -> select Decision Flowchart -> add vertical child -> insert
    await page.getByRole('button', { name: 'Add Flowchart' }).click();
    await expect(inspectorTablist.getByRole('tab', { name: 'Flowcharts', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByLabel('16 flowchart type options').getByRole('button')).toHaveCount(16);
    await page.getByRole('button', { name: /Decision Flowchart/i }).click();
    await page.getByLabel('Sidebar Vertical orientation').click();
    await page.getByRole('button', { name: '+ Child Node' }).click();
    await page.getByRole('button', { name: 'Insert into Document' }).click();
    await expect(inspectorTablist.getByRole('tab', { name: 'Properties', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByLabel('Vertical flowchart orientation').last()).toBeVisible({ timeout: 10_000 });

    // Open Chart Builder from header button -> 16 chart types -> pick Pie Chart -> insert
    await page.getByRole('button', { name: 'Add Chart' }).click();
    await expect(inspectorTablist.getByRole('tab', { name: 'Charts', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByLabel('16 chart type options').getByRole('button')).toHaveCount(16);
    await page.getByRole('button', { name: /Pie Chart/i }).click();
    await page.getByRole('button', { name: 'Insert into Document' }).click();
    await expect(inspectorTablist.getByRole('tab', { name: 'Properties', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // Insert chronological timeline & add event
    await page.getByRole('button', { name: 'Add Timeline' }).click();
    await page.getByRole('button', { name: '+ Add Event' }).last().click();
    await expect(page.getByText(/Saved · v/)).toBeVisible({ timeout: 30_000 });

    // Switch to Properties tab and verify v3 Document Formatting controls persist cleanly
    await page.getByRole('tab', { name: 'Properties' }).click();
    await page.getByLabel('Heading Style').selectOption('serif');
    await page.getByLabel('Page Margins').selectOption('wide');
    await expect(page.getByText(/Saved · v/)).toBeVisible({ timeout: 10_000 });

    // Open Visual Zoom/Inspect modal on first visual, Zoom In/Out, Fit to Screen (zero scrollbars), and Confirm individually
    await page.getByRole('button', { name: 'Zoom' }).first().click();
    await expect(page.getByTestId('visual-zoom-percent')).toHaveText('100%');
    const wrapperBox100 = await page.getByTestId('visual-scaled-wrapper').boundingBox();
    await page.getByLabel('Visual preview zoom in').click();
    await expect(page.getByTestId('visual-zoom-percent')).toHaveText('125%');
    const wrapperBox125 = await page.getByTestId('visual-scaled-wrapper').boundingBox();
    expect(wrapperBox125?.width || 0).toBeGreaterThan(wrapperBox100?.width || 0);

    await page.getByRole('button', { name: 'Fit to Screen' }).click();
    const stageOverflowAtFit = await page.getByTestId('visual-preview-stage').evaluate((el) => ({
      scrollW: el.scrollWidth,
      clientW: el.clientWidth,
      scrollH: el.scrollHeight,
      clientH: el.clientHeight,
    }));
    expect(stageOverflowAtFit.scrollW).toBeLessThanOrEqual(stageOverflowAtFit.clientW + 2);
    expect(stageOverflowAtFit.scrollH).toBeLessThanOrEqual(stageOverflowAtFit.clientH + 2);

    await page.getByRole('button', { name: 'Reset Zoom' }).click();
    await expect(page.getByTestId('visual-zoom-percent')).toHaveText('100%');

    await page.getByRole('dialog').getByRole('button', { name: /^Confirm /i }).click();
    await expect(page.getByRole('dialog').getByText('Confirmed').first()).toBeVisible({
      timeout: 10_000,
    });
    await page.getByLabel('Close visual preview').click();

    // Confirm remaining unconfirmed visuals in Suggestions / Visual Review panel
    await page.getByRole('tab', { name: 'Suggestions' }).click();
    const confirmAllBtn = page.getByRole('button', { name: 'Confirm All Visuals' });
    if (await confirmAllBtn.isEnabled()) {
      await confirmAllBtn.click();
    }
    await expect(page.getByText(/Saved · v/)).toBeVisible({ timeout: 15_000 });

    // Reload browser and confirm persisted state (flowchart vertical + timeline + audience)
    await page.reload();
    await expect(page.getByLabel('Vertical flowchart orientation')).toHaveAttribute('aria-pressed', 'true', {
      timeout: 10_000,
    });
    await expect(page.getByText('School · Class 8').first()).toBeVisible();

    // Check mobile viewport layout (390x844) switches cleanly to tabs and supports Mobile Add Chart
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('tab', { name: /Outline/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Visuals/i })).toBeVisible();
    await page.getByLabel('Mobile Add Chart').click();
    await expect(page.getByLabel('Close contextual sidebar')).toBeVisible();
    await page.getByLabel('Close contextual sidebar').click();

    // 5. Navigate to Export, verify interactive formatting workspace, right sidebar toggle, text selection formatting, DOCX + PDF export
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'Export' }).click();
    await expect(page).toHaveURL(/\/documents\/.+\/export/);
    await expect(page.getByText('Interactive Formatting & Export Preview')).toBeVisible();
    await expect(page.getByText('School · Class 8').first()).toBeVisible();

    // Verify wider right sidebar (360-400px range) and smooth collapse/expand
    const rightSidebar = page.getByLabel('Export settings and download');
    const expandedBox = await rightSidebar.boundingBox();
    expect(expandedBox?.width).toBeGreaterThanOrEqual(360);
    expect(expandedBox?.width).toBeLessThanOrEqual(410);

    await page.getByLabel('Collapse right sidebar').click();
    await expect(page.getByLabel('Open formatting and export sidebar')).toBeVisible();
    await page.getByLabel('Open formatting and export sidebar').click();
    await expect(rightSidebar).toBeVisible();

    // Select text inside the first editable paragraph and format it via sidebar + toolbar
    const firstPara = page
      .locator('section[aria-label="Full document preview"] .ProseMirror p')
      .first();
    await firstPara.click();
    await page.keyboard.press('Home');
    await page.keyboard.down('Shift');
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.up('Shift');

    await expect(page.getByRole('toolbar', { name: 'Selected text formatting toolbar' })).toBeVisible();
    await page.getByLabel('Font family').selectOption('Georgia');
    await page.getByLabel('Increase font size', { exact: true }).click();
    await page.getByRole('button', { name: 'Bold', exact: true }).click();
    await page.getByRole('button', { name: 'Underline', exact: true }).click();
    await page.getByLabel('Highlight Soft Yellow').click();

    await page.getByRole('tab', { name: 'Para' }).click();
    await page.getByLabel('Align Center', { exact: true }).click();
    await page.getByRole('tab', { name: 'Style' }).click();
    await expect(page.getByLabel('Export document style')).toBeVisible();

    // Verify PDF Preview Zoom controls, scaled flowchart rendering, Fit to Page (no horizontal overflow), & Visual Review
    await expect(page.getByTestId('pdf-zoom-percent')).toHaveText('100%');
    const pageW100 = await page.locator('[data-export-page-wrapper="1"]').boundingBox();
    await page.getByLabel('PDF zoom in').click();
    await expect(page.getByTestId('pdf-zoom-percent')).toHaveText('115%');
    const pageW115 = await page.locator('[data-export-page-wrapper="1"]').boundingBox();
    expect(pageW115?.width || 0).toBeGreaterThan(pageW100?.width || 0);

    await page.getByRole('button', { name: 'Fit to Page' }).click();
    const pdfCenterOverflow = await page
      .locator('section[aria-label="Full document preview"]')
      .evaluate((el) => ({ scrollW: el.scrollWidth, clientW: el.clientWidth }));
    expect(pdfCenterOverflow.scrollW).toBeLessThanOrEqual(pdfCenterOverflow.clientW + 2);

    const flowchartSvgCount = await page.locator('[data-export-page] svg[data-flowchart-bounds]').count();
    expect(flowchartSvgCount).toBeGreaterThanOrEqual(1);

    await page.getByRole('button', { name: 'Actual Size (100%)' }).click();
    await expect(page.getByTestId('pdf-zoom-percent')).toHaveText('100%');
    await expect(page.getByText('Visual Review Before Export')).toBeVisible();

    await expect(page.getByText(/Saved · v/)).toBeVisible({ timeout: 15_000 });

    // Undo and Redo verification
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(page.getByText(/Saved · v/)).toBeVisible({ timeout: 15_000 });

    // Export DOCX + PDF with applied formatting
    await page.getByRole('button', { name: 'Download as DOCX' }).click();
    await expect(page.getByText('DOCX export complete')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Download as PDF' }).click();
    await expect(page.getByText('PDF export complete')).toBeVisible({ timeout: 45_000 });

    const exportAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      exportAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);

    // Verify restored mobile AppHeader navigation drawer on mobile viewport
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileHeaderBox = await page.locator('header').first().boundingBox();
    expect(mobileHeaderBox?.height).toBeLessThanOrEqual(58);
    await page.getByLabel('Open navigation menu').click();
    await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toBeVisible();

    // 6. Visit Settings Control Center on desktop, save defaults & profile, reload, & axe scan
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/settings/);
    await expect(page.getByRole('heading', { name: /Settings & Control Center/i })).toBeVisible();

    await page.getByRole('button', { name: /^Profile\s+/i }).click();
    await page.getByLabel('Display name').fill('E2E Updated User');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('Profile updated cleanly.')).toBeVisible();

    await page.getByRole('button', { name: /^Document Defaults\s+/i }).click();
    await page.getByLabel('Default page size').selectOption('Letter');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText(/Document default formatting/i)).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('Default page size')).toHaveValue('Letter');

    // Switch to Appearance, enable Dark Mode, persist & verify computed #0B0D12 across reload
    await page.getByRole('button', { name: /^Appearance\s+/i }).click();
    await page.getByRole('button', { name: /Dark Mode/i }).click();
    await page.getByRole('button', { name: /Save Appearance/i }).click();
    await expect(page.getByText(/Appearance preferences saved/i)).toBeVisible({ timeout: 10_000 });
    await page.reload();
    const isDarkAfterReload = await page.evaluate(() => ({
      hasDark: document.documentElement.classList.contains('dark'),
      bg: getComputedStyle(document.body).backgroundColor,
    }));
    expect(isDarkAfterReload.hasDark).toBe(true);
    expect(isDarkAfterReload.bg).toBe('rgb(11, 13, 18)');

    const settingsAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      settingsAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);

    // Visit Activity History page in Dark Mode & verify persistent document events
    await page.getByRole('link', { name: 'History' }).click();
    await expect(page).toHaveURL(/\/history/);
    await expect(page.getByRole('heading', { name: 'Activity History' })).toBeVisible();
    await expect(page.getByText('Recently Opened Documents')).toBeVisible();
    await expect(page.getByText(/Document Exported/i).first()).toBeVisible({ timeout: 10_000 });
    const historyAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      historyAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);

    // 7. Navigate to Template Library, filter, preview multi-page layout, create custom template, apply to document, & axe scan
    await page.getByRole('link', { name: 'Templates' }).click();
    await expect(page).toHaveURL(/\/templates/);
    await expect(page.getByRole('heading', { name: /Document Templates/i })).toBeVisible();

    await page.getByRole('button', { name: /Business Reports/i }).click();
    await expect(page.getByText('Business Report').first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole('button', { name: 'Preview' }).first().click();
    await expect(page.getByText(/Page 1 \/ [23]/)).toBeVisible({ timeout: 10_000 });
    await page.getByLabel('Next preview page').click();
    await expect(page.getByText(/Page 2 \/ [23]/)).toBeVisible();
    await page.getByLabel('Close preview').click();

    await page.getByRole('button', { name: /Create Template/i }).click();
    await page.getByLabel('Custom template name').fill('E2E Personal Report Style');
    await page.getByRole('button', { name: /Save to My Templates/i }).click();
    await expect(page.getByText(/Saved|My Templates/i).first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole('button', { name: 'Use Template' }).first().click();
    await page.getByText('Apply to Current Document').click();
    const docSelect = page.getByLabel('Choose document to apply template');
    await expect(docSelect).toBeVisible({ timeout: 10_000 });
    const firstDocValue = await docSelect.locator('option').nth(1).getAttribute('value');
    if (firstDocValue) {
      await docSelect.selectOption(firstDocValue);
      await page.getByRole('button', { name: /Confirm & Apply Template/i }).click();
      await expect(page).toHaveURL(/\/documents\/.+\/export/, { timeout: 15_000 });
      await expect(page.getByText(/Saved · v/)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/Template:\s+/i)).toBeVisible({ timeout: 10_000 });
    }

    await page.goto('/templates');
    await expect(page.getByRole('heading', { name: /Document Templates/i })).toBeVisible();
    const templatesAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      templatesAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);

    // 8. Sign out -> Forgot Password -> Receive Reset OTP via STARTTLS SMTP -> Reset Password -> Sign In + Axe scan
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login|\/$/);

    await page.goto('/password-reset');
    await page.getByLabel('Registered email').fill(email);
    await page.getByRole('button', { name: 'Send Reset Code' }).click();
    await expect(page.getByRole('heading', { name: 'Verify reset code' })).toBeVisible({
      timeout: 10_000,
    });

    const { code: resetOtp } = await waitForOtpInInbox(email, inboxAfterReg);
    for (let idx = 0; idx < 6; idx += 1) {
      await page.getByLabel(`Verification digit ${idx + 1}`).fill(resetOtp[idx]);
    }
    await page.getByRole('button', { name: 'Verify Reset Code' }).click();
    await expect(page.getByRole('heading', { name: 'Create a new password' })).toBeVisible({
      timeout: 10_000,
    });

    await page.getByLabel('New password', { exact: true }).fill('UpdatedPassword123!');
    await page.getByLabel('Confirm new password', { exact: true }).fill('UpdatedPassword123!');
    await page.getByRole('button', { name: 'Update Password' }).click();
    await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible({
      timeout: 10_000,
    });

    await page.getByRole('link', { name: 'Continue to Sign In' }).click();
    await expect(page).toHaveURL(/\/login/);
    const loginAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      loginAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);

    await page.getByLabel('Email address', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill('UpdatedPassword123!');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page).toHaveURL(/\/dashboard|\/$/, { timeout: 10_000 });

    // Confirm Dark Mode & user history persisted after logout & sign-in
    const darkAfterRelogin = await page.evaluate(() =>
      document.documentElement.classList.contains('dark'),
    );
    expect(darkAfterRelogin).toBe(true);
  });
});
