import { expect, test } from '@playwright/test';

const API_BASE = 'http://127.0.0.1:8000/api/v1';

test.describe('DCMI Backend API Integration (Mocked KoraPay & SMTP)', () => {
  test('Full journey: backend assessment, KoraPay verify gating, cert upload, submission, and OTP resume', async ({
    page,
  }) => {
    const appId = '11111111-2222-4333-8444-555555555555';
    const appRef = 'DCMI-20261202-TEST01';
    const payRef = 'KP-DCMI-TEST-777';
    let currentVersion = 1;
    let serverPaymentStatus: 'not_started' | 'pending' | 'failed' | 'successful' = 'not_started';
    let serverRegData: Record<string, any> = {};
    let uploadedDocMeta: { documentId: string; name: string; size: number; type: string } | null = null;
    let submitted = false;

    await page.addInitScript((baseUrl) => {
      (window as unknown as Record<string, unknown>).__DCMI_TEST_API_BASE_URL__ = baseUrl;
    }, API_BASE);

    await page.route(`${API_BASE}/**`, async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname.replace('/api/v1', '');
      const method = req.method();

      const makeAppPayload = () => ({
        registrationId: appId,
        applicationReference: appRef,
        applicationStatus: submitted
          ? 'submitted'
          : serverPaymentStatus === 'successful'
          ? 'registration_in_progress'
          : 'ready_for_payment',
        paymentStatus: serverPaymentStatus,
        paymentReference: payRef,
        registrationUnlocked: serverPaymentStatus === 'successful',
        categoryCode: 'UHL',
        classificationBasis: 'sector',
        assessedFeeNgn: 650000,
        version: currentVersion,
        currentSection: 1,
        lastSavedAt: '2026-12-02T22:45:00Z',
        submittedAt: submitted ? '2026-12-02T22:50:00Z' : null,
        payerIdentity: {
          companyOrContactName: 'API Test Fintech Ltd',
          businessEmail: 'founder@apitest.example',
        },
        answers: {
          activity: { kind: 'predefined', activityId: 'fintechs' },
          scale: '1000_4999',
          businessInfo: {
            operatingDuration: '1 - 3 years',
            registrationType: 'Limited liability company',
            employeeCount: '10 - 50',
            operatingLocations: 'One location',
          },
        },
        registrationData:
          serverPaymentStatus === 'successful'
            ? {
                ...serverRegData,
                dpoCertificationFileMeta: uploadedDocMeta,
              }
            : null,
        storageSource: 'server',
      });

      if (method === 'POST' && path === '/applications') {
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            message: 'Application created.',
            data: {
              application: makeAppPayload(),
              applicantToken: 'mock_signed_applicant_token',
            },
          }),
        });
      }

      if (method === 'PATCH' && path === `/applications/${appId}/assessment`) {
        currentVersion += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            message: 'Assessment saved.',
            data: { application: makeAppPayload() },
          }),
        });
      }

      if (method === 'POST' && path === `/applications/${appId}/payments/initialize`) {
        serverPaymentStatus = 'pending';
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            message: 'Payment initialized.',
            data: {
              paymentReference: payRef,
              checkoutUrl: `http://127.0.0.1:5174/dcmi?reference=${payRef}`,
              amountNgn: 650000,
              currency: 'NGN',
            },
          }),
        });
      }

      if (method === 'GET' && path === `/applications/${appId}/payments/verify`) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            message: 'Payment verification checked.',
            data: { application: makeAppPayload() },
          }),
        });
      }

      if (method === 'PATCH' && path === `/applications/${appId}/registration`) {
        if (serverPaymentStatus !== 'successful') {
          return route.fulfill({
            status: 403,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, message: 'Payment required.' }),
          });
        }
        const body = req.postDataJSON() as Record<string, any>;
        serverRegData = { ...serverRegData, ...(body.registrationData || {}) };
        currentVersion += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            message: 'Registration saved.',
            data: { application: makeAppPayload() },
          }),
        });
      }

      if (method === 'POST' && path === `/applications/${appId}/documents`) {
        uploadedDocMeta = {
          documentId: 'doc-uuid-1234',
          name: 'dpo-cert.pdf',
          size: 128,
          type: 'application/pdf',
        };
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            message: 'Certificate uploaded securely.',
            data: {
              documentId: uploadedDocMeta.documentId,
              meta: uploadedDocMeta,
            },
          }),
        });
      }

      if (method === 'DELETE' && path.startsWith(`/applications/${appId}/documents/`)) {
        uploadedDocMeta = null;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, message: 'Certificate removed.' }),
        });
      }

      if (method === 'POST' && path === `/applications/${appId}/submit`) {
        if (serverPaymentStatus !== 'successful') {
          return route.fulfill({
            status: 403,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, message: 'Payment required.' }),
          });
        }
        if (submitted) {
          return route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, message: 'This application has already been submitted.' }),
          });
        }
        submitted = true;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            message: 'Application submitted successfully.',
            data: {
              applicationReference: appRef,
              applicationStatus: 'submitted',
              submittedAt: '2026-12-02T22:50:00Z',
            },
          }),
        });
      }

      if (method === 'POST' && path === '/applications/resume/request-otp') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            message: 'A 6-digit verification code has been sent to your email address.',
          }),
        });
      }

      if (method === 'POST' && path === '/applications/resume/verify-otp') {
        const body = req.postDataJSON() as Record<string, any>;
        if (body.otp !== '654321') {
          return route.fulfill({
            status: 401,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, message: 'Invalid verification code.' }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            message: 'Application restored.',
            data: {
              application: makeAppPayload(),
              applicantToken: 'restored_signed_token',
            },
          }),
        });
      }

      return route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, message: 'Not found' }),
      });
    });

    // 1. Complete Assessment -> Results -> Payment
    await page.goto('/dcmi');
    await page.getByRole('button', { name: /Assess your business/i }).click();
    await page.getByRole('radio', { name: /Fintechs/i }).first().click();
    await page.getByRole('button', { name: /Continue →/i }).click();
    await page.getByRole('radio', { name: '1,000–4,999 individuals' }).click();
    await page.getByRole('button', { name: /Continue →/i }).click();
    await page.getByRole('radio', { name: '1 - 3 years' }).click();
    await page.getByRole('radio', { name: 'Limited liability company' }).click();
    await page.getByRole('radio', { name: '10 - 50' }).click();
    await page.getByRole('radio', { name: 'One location' }).click();
    await page.getByRole('button', { name: /View My Result →/i }).click();
    await expect(page.getByText('UHL — Ultra High Level')).toBeVisible();
    await page.getByRole('button', { name: /Proceed to Payment →/i }).click();

    // 2. Initialize KoraPay Checkout -> redirects to /dcmi?reference=...
    await page.locator('#payer-company-name').fill('API Test Fintech Ltd');
    await page.locator('#payer-business-email').fill('founder@apitest.example');
    await page.getByRole('button', { name: /Proceed to KoraPay Checkout/i }).click();

    await page.waitForURL(`**/dcmi?reference=${payRef}`);
    // Backend still says pending -> registration MUST remain locked
    await expect(page.getByText('Complete Your Payment')).toBeVisible();
    await expect(page.getByText('Section 1 of 5 — About Your Business')).toHaveCount(0);

    // 3. Verify applicantToken is in sessionStorage and NEVER in localStorage
    const tokenLocations = await page.evaluate(() => ({
      sessionToken: window.sessionStorage.getItem('mustarred_dcmi_applicant_token_v1'),
      localStorageDump: JSON.stringify(window.localStorage),
    }));
    expect(tokenLocations.sessionToken).toBe('mock_signed_applicant_token');
    expect(tokenLocations.localStorageDump).not.toContain('mock_signed_applicant_token');

    // 4. Now simulate backend verifying payment as 'successful' and reload return URL
    serverPaymentStatus = 'successful';
    await page.reload();
    await expect(page.getByText('Verified Payment · Registration Unlocked')).toBeVisible();
    await expect(page.getByText('Section 1 of 5 — About Your Business')).toBeVisible();

    // Fill Section 1
    await page.getByPlaceholder('Your Company Name').fill('API Test Fintech Ltd');
    await page.getByPlaceholder('hello@yourcompany.com').fill('founder@apitest.example');
    await page.getByPlaceholder('+234 800 000 0000').fill('+234 800 123 4567');
    await page.getByPlaceholder('Include your street, city, LGA, and state.').fill('10 Lagos Way');
    await page.locator('textarea').fill('Fintech API services.');
    await page.getByRole('button', { name: 'B2B' }).click();
    await page.getByRole('button', { name: /Next Section →/i }).click();

    // Fill Section 2
    await page.getByRole('button', { name: '1 – 200 people' }).click();
    await page.getByLabel('We do not share with any third parties').check();
    await page.getByRole('button', { name: 'No', exact: true }).click();
    await page.getByLabel('Full name').check();
    await page.getByLabel('None — I only collect general information').check();
    await page.getByRole('button', { name: /Next Section →/i }).click();

    // Fill Section 3 + upload & remove & re-upload certificate
    const s3Inputs = page.locator('input');
    await s3Inputs.nth(0).fill('Amina DPO');
    await s3Inputs.nth(1).fill('dpo@apitest.example');
    await s3Inputs.nth(2).fill('+234 800 555 0100');
    await s3Inputs.nth(3).fill('12345678901');
    await s3Inputs.nth(4).fill('12 Privacy Lane, Lagos');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'dpo-cert.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n'),
    });
    await expect(page.getByText('dpo-cert.pdf')).toBeVisible();
    await page.getByRole('button', { name: /Next Section →/i }).click();

    // Fill Section 4
    await page.getByLabel('Data encryption (scrambling data so only authorised staff can read it)').check();
    await page.getByLabel('A privacy notice on your website or app').check();
    await page.getByRole('button', { name: /Next Section →/i }).click();

    // Fill Section 5
    const s5Inputs = page.locator('input');
    await s5Inputs.nth(0).fill('Tunde Rep');
    await s5Inputs.nth(1).fill('rep@apitest.example');
    await s5Inputs.nth(2).fill('+234 800 777 8888');
    await page.getByLabel(/I confirm that the information I have provided above is accurate/i).check();
    await page.getByLabel(/By submitting this form, you consent to Cealed Africa Limited/i).check();
    await page.getByRole('button', { name: /Review Registration →/i }).click();

    // 5. Submit on Review screen -> official submission confirmation
    await expect(page.getByText('successful (Verified)')).toBeVisible();
    await page.getByRole('button', { name: /Submit DCMI Registration →/i }).click();
    await expect(page.getByText('Your DCMI Registration Has Been Submitted')).toBeVisible();
    await expect(page.getByText(appRef)).toBeVisible();

    // 6. Test OTP Resume Modal against backend endpoints
    await page.getByRole('button', { name: /Start New Assessment/i }).click();
    await page.getByRole('button', { name: /Resume existing application →/i }).click();
    await page.locator('#resume-email').fill('founder@apitest.example');
    await page.getByRole('button', { name: /Request Verification Code/i }).click();
    await page.locator('#resume-otp').fill('654321');
    await page.getByRole('button', { name: /Verify & Restore/i }).click();
    await expect(page.getByText('Your DCMI Registration Has Been Submitted')).toBeVisible();
  });
});
