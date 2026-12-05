import {
  DcmiAdapterSaveResult,
  DcmiApiAdapter,
  DcmiApplicationStatus,
  DcmiAssessmentDraft,
  DcmiBackendResponse,
  DcmiCategoryCode,
  DcmiPayerIdentity,
  DcmiPaymentStatus,
  DcmiUploadedFileMeta,
} from '../types/dcmi';
import { DCMI_LOCAL_DRAFT_KEY } from './dcmiAdapter';

const SESSION_TOKEN_KEY = 'mustarred_dcmi_applicant_token_v1';
const SESSION_APP_ID_KEY = 'mustarred_dcmi_active_app_id_v1';

let inMemoryToken: string | null = null;
let inMemoryAppId: string | null = null;

export function setApplicantSession(applicationId: string, token: string): void {
  inMemoryAppId = applicationId;
  inMemoryToken = token;
  try {
    // Kept in sessionStorage (never localStorage) so KoraPay redirect in same tab can verify
    window.sessionStorage.setItem(SESSION_APP_ID_KEY, applicationId);
    window.sessionStorage.setItem(SESSION_TOKEN_KEY, token);
  } catch {
    // Ignore storage errors
  }
}

export function getApplicantToken(): string | null {
  if (inMemoryToken) return inMemoryToken;
  try {
    return window.sessionStorage.getItem(SESSION_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getSessionApplicationId(): string | null {
  if (inMemoryAppId) return inMemoryAppId;
  try {
    return window.sessionStorage.getItem(SESSION_APP_ID_KEY);
  } catch {
    return null;
  }
}

export function clearApplicantSession(): void {
  inMemoryToken = null;
  inMemoryAppId = null;
  try {
    window.sessionStorage.removeItem(SESSION_APP_ID_KEY);
    window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

function mapServerApplicationToDraft(app: Record<string, any>): DcmiAssessmentDraft {
  const reg = (app.registrationData || {}) as Record<string, any>;
  const paymentStatus = (app.paymentStatus || 'not_started') as DcmiPaymentStatus;
  const appStatus = (app.applicationStatus || 'draft') as DcmiApplicationStatus;

  let currentStep: DcmiAssessmentDraft['currentStep'] = 'activities';
  if (appStatus === 'submitted') {
    currentStep = 'submitted';
  } else if (paymentStatus === 'successful') {
    currentStep = 'registration';
  } else if (app.categoryCode) {
    currentStep = appStatus === 'ready_for_payment' ? 'payment' : 'results';
  }

  return {
    registrationId: String(app.registrationId || ''),
    applicationReference: app.applicationReference || null,
    currentStep,
    answers: app.answers || { activity: null, scale: null },
    categoryCode: (app.categoryCode as DcmiCategoryCode) || null,
    payerIdentity: app.payerIdentity || { companyOrContactName: '', businessEmail: '' },
    applicationStatus: appStatus,
    paymentStatus,
    paymentReference: app.paymentReference || null,
    version: Number(app.version || 1),
    lastSavedAt: app.lastSavedAt || null,
    submittedAt: app.submittedAt || null,
    currentSection: Number(app.currentSection || 1),
    registrationDraft: {
      companyName: reg.companyName || '',
      businessEmail: reg.businessEmail || '',
      businessPhone: reg.businessPhone || '',
      businessAddress: reg.businessAddress || '',
      businessDescription: reg.businessDescription || '',
      primaryCustomers: reg.primaryCustomers || '',
      referralPartner: reg.referralPartner || '',
      customerVolume: reg.customerVolume || '',
      thirdPartySharing: Array.isArray(reg.thirdPartySharing) ? reg.thirdPartySharing : [],
      internationalTransfers: reg.internationalTransfers || '',
      generalCustomerInfo: Array.isArray(reg.generalCustomerInfo) ? reg.generalCustomerInfo : [],
      additionalCustomerInfo: reg.additionalCustomerInfo || '',
      sensitiveCustomerInfo: Array.isArray(reg.sensitiveCustomerInfo) ? reg.sensitiveCustomerInfo : [],
      dpoFullName: reg.dpoFullName || '',
      dpoEmail: reg.dpoEmail || '',
      dpoPhone: reg.dpoPhone || '',
      dpoOfficeAddress: reg.dpoOfficeAddress || '',
      dpoCertificationFileMeta: reg.dpoCertificationFileMeta || null,
      technicalSecurityMeasures: Array.isArray(reg.technicalSecurityMeasures) ? reg.technicalSecurityMeasures : [],
      dataProtectionPolicies: Array.isArray(reg.dataProtectionPolicies) ? reg.dataProtectionPolicies : [],
      representativeFullName: reg.representativeFullName || '',
      representativeEmail: reg.representativeEmail || '',
      representativePhone: reg.representativePhone || '',
      accuracyDeclarationAccepted: Boolean(reg.accuracyDeclarationAccepted),
      privacyConsentAccepted: Boolean(reg.privacyConsentAccepted),
    },
    pendingSync: false,
    storageSource: 'server',
  };
}

export function createDcmiHttpAdapter(apiBaseUrl: string): DcmiApiAdapter {
  const baseUrl = apiBaseUrl.replace(/\/+$/, '');

  const authHeaders = (): Record<string, string> => {
    const token = getApplicantToken();
    return token ? { 'X-Applicant-Token': token } : {};
  };

  const ensureServerApplication = async (
    draft: DcmiAssessmentDraft
  ): Promise<{ id: string; version: number } | null> => {
    const existingId = getSessionApplicationId();
    const existingToken = getApplicantToken();
    if (existingId && existingToken) {
      return { id: existingId, version: draft.version };
    }

    const res = await fetch(`${baseUrl}/applications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        answers: draft.answers,
        payerIdentity: draft.payerIdentity,
      }),
    });

    if (!res.ok) {
      return null;
    }

    const json = await res.json();
    const app = json?.data?.application;
    const token = json?.data?.applicantToken;
    if (app?.registrationId && token) {
      setApplicantSession(String(app.registrationId), String(token));
      return { id: String(app.registrationId), version: Number(app.version || 1) };
    }
    return null;
  };

  const saveLocalBackup = (
    draft: DcmiAssessmentDraft,
    pendingSync: boolean,
    storageSource: DcmiAssessmentDraft['storageSource'] = 'local_browser'
  ) => {
    try {
      window.localStorage.setItem(
        DCMI_LOCAL_DRAFT_KEY,
        JSON.stringify({
          ...draft,
          pendingSync,
          storageSource,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  };

  return {
    loadLocalDraft(): DcmiAssessmentDraft | null {
      try {
        const raw = window.localStorage.getItem(DCMI_LOCAL_DRAFT_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as DcmiAssessmentDraft;
        return parsed && typeof parsed === 'object' && parsed.registrationId ? parsed : null;
      } catch {
        return null;
      }
    },

    clearLocalDraft(): void {
      clearApplicantSession();
      try {
        window.localStorage.removeItem(DCMI_LOCAL_DRAFT_KEY);
      } catch {
        // Ignore storage errors
      }
    },

    async saveAssessmentProgress(
      draft: DcmiAssessmentDraft,
      expectedVersion: number,
      rawDpoNin?: string
    ): Promise<DcmiAdapterSaveResult> {
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (isOffline) {
        saveLocalBackup(draft, true);
        return {
          ok: true,
          version: expectedVersion,
          lastSavedAt: draft.lastSavedAt || new Date().toISOString(),
          storageSource: 'local_browser',
          pendingSync: true,
        };
      }

      try {
        const hadSession = Boolean(getSessionApplicationId() && getApplicantToken());
        const ensured = await ensureServerApplication(draft);
        if (!ensured) {
          saveLocalBackup(draft, true);
          return {
            ok: false,
            version: expectedVersion,
            lastSavedAt: draft.lastSavedAt || new Date().toISOString(),
            storageSource: 'local_browser',
            pendingSync: true,
          };
        }

        const effectiveId = ensured.id;
        const effectiveVersion = hadSession ? expectedVersion : ensured.version;

        // If we just created the server application with initial answers, return immediately unless registration step
        if (!hadSession && draft.currentStep !== 'registration' && draft.currentStep !== 'review') {
          const now = new Date().toISOString();
          saveLocalBackup({ ...draft, registrationId: effectiveId, version: effectiveVersion, lastSavedAt: now }, false);
          return {
            ok: true,
            version: effectiveVersion,
            lastSavedAt: now,
            storageSource: 'server',
            pendingSync: false,
          };
        }

        const isRegistrationStep =
          draft.currentStep === 'registration' || draft.currentStep === 'review';

        const endpoint = isRegistrationStep
          ? `${baseUrl}/applications/${encodeURIComponent(effectiveId)}/registration`
          : `${baseUrl}/applications/${encodeURIComponent(effectiveId)}/assessment`;

        const bodyPayload = isRegistrationStep
          ? {
              expectedVersion: effectiveVersion,
              currentSection: draft.currentSection,
              registrationData: {
                ...draft.registrationDraft,
                ...(rawDpoNin && rawDpoNin.trim() !== '' ? { dpoNin: rawDpoNin.trim() } : {}),
              },
            }
          : {
              expectedVersion: effectiveVersion,
              answers: draft.answers,
              payerIdentity: draft.payerIdentity,
              applicationStatus: draft.applicationStatus,
            };

        const res = await fetch(endpoint, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders(),
          },
          body: JSON.stringify(bodyPayload),
        });

        const json = await res.json().catch(() => ({}));

        if (res.status === 409 && json?.data?.conflict) {
          return {
            ok: false,
            version: Number(json.data.serverVersion || effectiveVersion),
            lastSavedAt: json.data.serverLastSavedAt || new Date().toISOString(),
            conflict: true,
            serverVersion: Number(json.data.serverVersion || effectiveVersion),
            serverLastSavedAt: json.data.serverLastSavedAt || null,
            storageSource: 'server',
          };
        }

        if (!res.ok) {
          saveLocalBackup(draft, true);
          return {
            ok: false,
            version: effectiveVersion,
            lastSavedAt: draft.lastSavedAt || new Date().toISOString(),
            storageSource: 'local_browser',
            pendingSync: true,
          };
        }

        const serverApp = json?.data?.application;
        const nextVersion = Number(serverApp?.version || effectiveVersion + 1);
        const savedAt = String(serverApp?.lastSavedAt || new Date().toISOString());

        saveLocalBackup(
          {
            ...draft,
            registrationId: effectiveId,
            version: nextVersion,
            lastSavedAt: savedAt,
            pendingSync: false,
          },
          false
        );

        return {
          ok: true,
          version: nextVersion,
          lastSavedAt: savedAt,
          storageSource: 'server',
          pendingSync: false,
        };
      } catch {
        saveLocalBackup(draft, true);
        return {
          ok: false,
          version: expectedVersion,
          lastSavedAt: draft.lastSavedAt || new Date().toISOString(),
          storageSource: 'local_browser',
          pendingSync: true,
        };
      }
    },

    async loadApplication(
      registrationId: string
    ): Promise<DcmiBackendResponse<DcmiAssessmentDraft>> {
      try {
        const res = await fetch(
          `${baseUrl}/applications/${encodeURIComponent(registrationId)}`,
          {
            method: 'GET',
            headers: { ...authHeaders() },
          }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok || !json?.data?.application) {
          return {
            ok: false,
            status: res.status === 401 ? 'unauthorized' : 'validation_error',
            message: json?.message || 'Unable to load application.',
          };
        }
        return {
          ok: true,
          status: 'ok',
          message: json.message || 'Application loaded.',
          data: mapServerApplicationToDraft(json.data.application),
        };
      } catch {
        return {
          ok: false,
          status: 'validation_error',
          message: 'Network error while loading application.',
        };
      }
    },

    async uploadDpoCertificate(payload: {
      registrationId: string;
      file: File;
    }): Promise<
      DcmiBackendResponse<{ documentId: string; meta: DcmiUploadedFileMeta }>
    > {
      try {
        const id = getSessionApplicationId() || payload.registrationId;
        const formData = new FormData();
        formData.append('file', payload.file);

        const res = await fetch(
          `${baseUrl}/applications/${encodeURIComponent(id)}/documents`,
          {
            method: 'POST',
            headers: { ...authHeaders() },
            body: formData,
          }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok || !json?.data?.documentId) {
          return {
            ok: false,
            status: res.status === 401 || res.status === 403 ? 'unauthorized' : 'validation_error',
            message: json?.message || 'Failed to upload certificate.',
          };
        }
        return {
          ok: true,
          status: 'ok',
          message: json.message || 'Certificate uploaded.',
          data: {
            documentId: String(json.data.documentId),
            meta: json.data.meta,
          },
        };
      } catch {
        return {
          ok: false,
          status: 'validation_error',
          message: 'Network error while uploading certificate.',
        };
      }
    },

    async removeDpoCertificate(payload: {
      registrationId: string;
      documentId: string;
    }): Promise<DcmiBackendResponse> {
      try {
        const id = getSessionApplicationId() || payload.registrationId;
        const res = await fetch(
          `${baseUrl}/applications/${encodeURIComponent(id)}/documents/${encodeURIComponent(
            payload.documentId
          )}`,
          {
            method: 'DELETE',
            headers: { ...authHeaders() },
          }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok) {
          return {
            ok: false,
            status: res.status === 401 || res.status === 403 ? 'unauthorized' : 'validation_error',
            message: json?.message || 'Failed to remove certificate.',
          };
        }
        return {
          ok: true,
          status: 'ok',
          message: json.message || 'Certificate removed.',
        };
      } catch {
        return {
          ok: false,
          status: 'validation_error',
          message: 'Network error while removing certificate.',
        };
      }
    },

    async initializePayment(payload: {
      registrationId: string;
      categoryCode: DcmiCategoryCode;
      payerIdentity: DcmiPayerIdentity;
    }): Promise<DcmiBackendResponse<{ checkoutUrl: string; reference: string }>> {
      try {
        const id = getSessionApplicationId() || payload.registrationId;
        const res = await fetch(
          `${baseUrl}/applications/${encodeURIComponent(id)}/payments/initialize`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...authHeaders(),
            },
            body: JSON.stringify({ payerIdentity: payload.payerIdentity }),
          }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok || !json?.data?.checkoutUrl) {
          return {
            ok: false,
            status: res.status === 401 ? 'unauthorized' : 'validation_error',
            message: json?.message || 'Could not initialize KoraPay checkout.',
          };
        }
        return {
          ok: true,
          status: 'ok',
          message: json.message || 'Payment initialized.',
          data: {
            checkoutUrl: String(json.data.checkoutUrl),
            reference: String(json.data.paymentReference || json.data.reference || ''),
          },
        };
      } catch {
        return {
          ok: false,
          status: 'validation_error',
          message: 'Network error while initializing payment.',
        };
      }
    },

    async verifyPaymentByReference(reference: string): Promise<
      DcmiBackendResponse<{
        paymentStatus: Exclude<DcmiPaymentStatus, 'simulated_confirmed'>;
        registrationId: string;
        draft?: DcmiAssessmentDraft;
      }>
    > {
      const id = getSessionApplicationId() || this.loadLocalDraft()?.registrationId;
      if (!id || !getApplicantToken()) {
        return {
          ok: false,
          status: 'unauthorized',
          message:
            'Your session token is not active in this tab. Please use "Resume existing application" with email verification to restore and verify your payment.',
        };
      }

      try {
        const res = await fetch(
          `${baseUrl}/applications/${encodeURIComponent(id)}/payments/verify?reference=${encodeURIComponent(
            reference
          )}`,
          {
            method: 'GET',
            headers: { ...authHeaders() },
          }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok || !json?.data?.application) {
          return {
            ok: false,
            status: res.status === 401 ? 'unauthorized' : 'validation_error',
            message: json?.message || 'Unable to verify payment.',
          };
        }

        const draft = mapServerApplicationToDraft(json.data.application);
        saveLocalBackup(
          draft,
          false,
          draft.paymentStatus === 'successful' ? 'server' : 'local_browser'
        );
        return {
          ok: true,
          status: 'ok',
          message: json.message || 'Payment verified.',
          data: {
            paymentStatus: draft.paymentStatus as Exclude<DcmiPaymentStatus, 'simulated_confirmed'>,
            registrationId: draft.registrationId,
            draft,
          },
        };
      } catch {
        return {
          ok: false,
          status: 'validation_error',
          message: 'Network error while verifying payment.',
        };
      }
    },

    async requestResumeOtp(email: string): Promise<DcmiBackendResponse> {
      try {
        const res = await fetch(`${baseUrl}/applications/resume/request-otp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok) {
          return {
            ok: false,
            status: 'validation_error',
            message: json?.message || 'Unable to send verification code.',
          };
        }
        return {
          ok: true,
          status: 'ok',
          message: json.message || 'Verification code sent.',
        };
      } catch {
        return {
          ok: false,
          status: 'validation_error',
          message: 'Network error while requesting verification code.',
        };
      }
    },

    async verifyResumeOtp(
      email: string,
      otp: string,
      applicationReference?: string
    ): Promise<DcmiBackendResponse<DcmiAssessmentDraft>> {
      const trimmedRef = applicationReference?.trim();
      try {
        const res = await fetch(`${baseUrl}/applications/resume/verify-otp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            otp,
            ...(trimmedRef ? { applicationReference: trimmedRef } : {}),
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok || !json?.data?.application || !json?.data?.applicantToken) {
          return {
            ok: false,
            status: res.status === 401 ? 'unauthorized' : 'validation_error',
            message: json?.message || 'Invalid or expired verification code.',
          };
        }

        const draft = mapServerApplicationToDraft(json.data.application);
        setApplicantSession(draft.registrationId, String(json.data.applicantToken));
        return {
          ok: true,
          status: 'ok',
          message: json.message || 'Application restored.',
          data: draft,
        };
      } catch {
        return {
          ok: false,
          status: 'validation_error',
          message: 'Network error while verifying code.',
        };
      }
    },

    async submitFinalApplication(payload: {
      registrationId: string;
      version: number;
    }): Promise<
      DcmiBackendResponse<{
        applicationReference: string;
        applicationStatus: DcmiApplicationStatus;
        submittedAt: string;
      }>
    > {
      try {
        const id = getSessionApplicationId() || payload.registrationId;
        const res = await fetch(
          `${baseUrl}/applications/${encodeURIComponent(id)}/submit`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...authHeaders(),
            },
            body: JSON.stringify({ expectedVersion: payload.version }),
          }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok) {
          return {
            ok: false,
            status: res.status === 401 || res.status === 403 ? 'unauthorized' : 'validation_error',
            message: json?.message || 'Unable to submit application.',
          };
        }
        return {
          ok: true,
          status: 'ok',
          message: json.message || 'Application submitted.',
          data: {
            applicationReference: String(json.data?.applicationReference || ''),
            applicationStatus: (json.data?.applicationStatus || 'submitted') as DcmiApplicationStatus,
            submittedAt: String(json.data?.submittedAt || new Date().toISOString()),
          },
        };
      } catch {
        return {
          ok: false,
          status: 'validation_error',
          message: 'Network error while submitting application.',
        };
      }
    },
  };
}
