import {
  DcmiAdapterSaveResult,
  DcmiApiAdapter,
  DcmiApplicationStatus,
  DcmiAssessmentDraft,
  DcmiBackendResponse,
  DcmiCategoryCode,
  DcmiPayerIdentity,
  DcmiPaymentStatus,
  DcmiRegistrationData,
  DcmiSerializableRegistrationData,
  DcmiUploadedFileMeta,
} from '../types/dcmi';
import { INITIAL_DCMI_REGISTRATION_DATA } from '../config/dcmi/registration';
import { createDcmiHttpAdapter } from './dcmiHttpAdapter';

export const DCMI_LOCAL_DRAFT_KEY = 'mustarred_dcmi_local_draft_v1';

export function getApiBaseUrl(): string {
  const envUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (envUrl) return envUrl;
  if (
    !import.meta.env.PROD &&
    typeof window !== 'undefined' &&
    typeof (window as unknown as Record<string, unknown>).__DCMI_TEST_API_BASE_URL__ === 'string'
  ) {
    return String((window as unknown as Record<string, unknown>).__DCMI_TEST_API_BASE_URL__).trim();
  }
  return '';
}

export function isBackendConfigured(): boolean {
  return getApiBaseUrl() !== '';
}

export function createRegistrationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `dcmi_${crypto.randomUUID()}`;
  }
  return `dcmi_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function stripSensitiveFieldsForLocalDraft(
  data: DcmiRegistrationData
): DcmiSerializableRegistrationData {
  const { dpoNin: _omittedNin, dpoCertificationFile, ...safeFields } = data;
  return {
    ...safeFields,
    dpoCertificationFileMeta: dpoCertificationFile
      ? {
          name: dpoCertificationFile.name,
          size: dpoCertificationFile.size,
          type: dpoCertificationFile.type,
        }
      : null,
  };
}

export function hydrateRegistrationDataFromLocalDraft(
  draft: DcmiSerializableRegistrationData
): DcmiRegistrationData {
  const { dpoCertificationFileMeta, ...rest } = draft;
  return {
    ...INITIAL_DCMI_REGISTRATION_DATA,
    ...rest,
    // Raw NIN and binary File are intentionally never persisted in browser storage
    dpoNin: '',
    dpoCertificationFile: dpoCertificationFileMeta
      ? {
          name: dpoCertificationFileMeta.name,
          size: dpoCertificationFileMeta.size,
          type: dpoCertificationFileMeta.type,
        }
      : null,
  };
}

export function isDemoPaymentEnabled(): boolean {
  return !import.meta.env.PROD && import.meta.env.VITE_ENABLE_DEMO_PAYMENT === 'true';
}

export function isPaymentVerifiedForRegistration(status: DcmiPaymentStatus): boolean {
  return status === 'successful';
}

export function isRegistrationStageAccessible(status: DcmiPaymentStatus): boolean {
  if (isPaymentVerifiedForRegistration(status)) {
    return true;
  }
  return isDemoPaymentEnabled() && status === 'simulated_confirmed';
}

export const dcmiLocalAdapter: DcmiApiAdapter = {
  loadLocalDraft(): DcmiAssessmentDraft | null {
    try {
      const raw = window.localStorage.getItem(DCMI_LOCAL_DRAFT_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as DcmiAssessmentDraft;
      if (!parsed || typeof parsed !== 'object' || !parsed.registrationId) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  },

  clearLocalDraft(): void {
    try {
      window.localStorage.removeItem(DCMI_LOCAL_DRAFT_KEY);
    } catch {
      // Ignore storage errors
    }
  },

  async saveAssessmentProgress(
    draft: DcmiAssessmentDraft,
    expectedVersion: number
  ): Promise<DcmiAdapterSaveResult> {
    const existing = this.loadLocalDraft();
    if (
      existing &&
      existing.registrationId === draft.registrationId &&
      existing.version > expectedVersion
    ) {
      return {
        ok: false,
        version: existing.version,
        lastSavedAt: existing.lastSavedAt || new Date().toISOString(),
        conflict: true,
        serverVersion: existing.version,
        serverLastSavedAt: existing.lastSavedAt,
        storageSource: 'local_browser',
      };
    }

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const now = new Date().toISOString();
    const nextVersion = expectedVersion + 1;

    const toStore: DcmiAssessmentDraft = {
      ...draft,
      version: nextVersion,
      lastSavedAt: now,
      pendingSync: isOffline,
      storageSource: 'local_browser',
    };

    try {
      window.localStorage.setItem(DCMI_LOCAL_DRAFT_KEY, JSON.stringify(toStore));
    } catch {
      // Ignore storage quota errors
    }

    return {
      ok: true,
      version: nextVersion,
      lastSavedAt: now,
      storageSource: 'local_browser',
      pendingSync: isOffline,
    };
  },

  async loadApplication(
    _registrationId: string
  ): Promise<DcmiBackendResponse<DcmiAssessmentDraft>> {
    return {
      ok: false,
      status: 'backend_not_configured',
      message: 'Server-side application loading requires backend API integration.',
    };
  },

  async uploadDpoCertificate(_payload: {
    registrationId: string;
    file: File;
  }): Promise<
    DcmiBackendResponse<{ documentId: string; meta: DcmiUploadedFileMeta }>
  > {
    return {
      ok: false,
      status: 'backend_not_configured',
      message:
        'Secure DPO certificate upload requires backend storage integration. Files remain in browser memory only.',
    };
  },

  async removeDpoCertificate(_payload: {
    registrationId: string;
    documentId: string;
  }): Promise<DcmiBackendResponse> {
    return {
      ok: false,
      status: 'backend_not_configured',
      message: 'Server-side document removal requires backend storage integration.',
    };
  },

  async initializePayment(_payload: {
    registrationId: string;
    categoryCode: DcmiCategoryCode;
    payerIdentity: DcmiPayerIdentity;
  }): Promise<DcmiBackendResponse<{ checkoutUrl: string; reference: string }>> {
    return {
      ok: false,
      status: 'backend_not_configured',
      message:
        'Live KoraPay checkout initialization requires backend API integration.',
    };
  },

  async verifyPaymentByReference(
    _reference: string
  ): Promise<
    DcmiBackendResponse<{
      paymentStatus: Exclude<DcmiPaymentStatus, 'simulated_confirmed'>;
      registrationId: string;
      draft?: DcmiAssessmentDraft;
    }>
  > {
    return {
      ok: false,
      status: 'backend_not_configured',
      message:
        'Payment verification requires server-side KoraPay verification. A payment reference in the URL does not verify payment.',
    };
  },

  async requestResumeOtp(_email: string): Promise<DcmiBackendResponse> {
    return {
      ok: false,
      status: 'backend_not_configured',
      message:
        'Email OTP recovery requires backend email delivery and database lookup, which are not yet connected.',
    };
  },

  async verifyResumeOtp(
    _email: string,
    _otp: string,
    _applicationReference?: string
  ): Promise<DcmiBackendResponse<DcmiAssessmentDraft>> {
    return {
      ok: false,
      status: 'backend_not_configured',
      message:
        'OTP verification must be performed by the backend server. No email was sent and no application was unlocked.',
    };
  },

  async submitFinalApplication(_payload: {
    registrationId: string;
    version: number;
  }): Promise<
    DcmiBackendResponse<{
      applicationReference: string;
      applicationStatus: DcmiApplicationStatus;
      submittedAt: string;
    }>
  > {
    return {
      ok: false,
      status: 'backend_not_configured',
      message:
        'Final application submission requires backend integration. Completed in preview mode only.',
    };
  },
};

export function getDcmiAdapter(): DcmiApiAdapter {
  const baseUrl = getApiBaseUrl();
  if (baseUrl !== '') {
    return createDcmiHttpAdapter(baseUrl);
  }
  return dcmiLocalAdapter;
}
