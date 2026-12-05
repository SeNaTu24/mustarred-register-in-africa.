import React, { useState } from 'react';
import { getDcmiAdapter } from '../../services/dcmiAdapter';
import { DcmiAssessmentDraft } from '../../types/dcmi';

interface DcmiResumeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRestoreApplication: (draft: DcmiAssessmentDraft) => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_PATTERN = /^\d{6}$/;

export const DcmiResumeModal: React.FC<DcmiResumeModalProps> = ({
  isOpen,
  onClose,
  onRestoreApplication,
}) => {
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [applicationReference, setApplicationReference] = useState('');
  const [step, setStep] = useState<'email' | 'otp'>('email');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  if (!isOpen) return null;

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setStatusMessage('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Please enter a valid email address associated with your application.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await getDcmiAdapter().requestResumeOtp(trimmedEmail);
      if (response.ok) {
        setStep('otp');
        setStatusMessage(response.message);
      } else {
        setStatusMessage(response.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setStatusMessage('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Please enter a valid email address before verifying your 6-digit code.');
      return;
    }

    const trimmedOtp = otp.trim();
    if (!OTP_PATTERN.test(trimmedOtp)) {
      setError('Please enter the 6-digit verification code.');
      return;
    }

    setIsSubmitting(true);
    try {
      const trimmedRef = applicationReference.trim().toUpperCase();
      const response = await getDcmiAdapter().verifyResumeOtp(
        trimmedEmail,
        trimmedOtp,
        trimmedRef || undefined
      );
      if (response.ok && response.data) {
        onRestoreApplication(response.data);
        onClose();
      } else {
        setError(response.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = () => {
    setEmail('');
    setOtp('');
    setApplicationReference('');
    setStep('email');
    setError('');
    setStatusMessage('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dcmi-resume-title"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 sm:p-7 space-y-5 text-left">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-brand-purple block">
              Application Recovery
            </span>
            <h3 id="dcmi-resume-title" className="text-lg font-extrabold text-brand-dark">
              Resume Existing Application
            </h3>
          </div>
          <button
            type="button"
            onClick={handleReset}
            aria-label="Close resume modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
          Enter the email address used for your DCMI application. Server-side email OTP verification is required to restore an application across sessions (separate from temporary local browser draft retention on this device).
        </p>

        {statusMessage && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
            {statusMessage}
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed">
            {error}
          </div>
        )}

        {step === 'email' ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="resume-email"
                className="block text-xs font-semibold text-slate-700"
              >
                Business / Applicant Email Address <span className="text-red-500">*</span>
              </label>
              <input
                id="resume-email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError('');
                }}
                placeholder="hello@yourcompany.com"
                className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-purple/25 focus:border-brand-purple"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => setStep('otp')}
                className="text-xs font-semibold text-slate-600 hover:text-brand-purple underline"
              >
                Already have a 6-digit code?
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2.5 rounded-xl bg-brand-purple hover:bg-brand-purple-hover disabled:opacity-60 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors"
              >
                {isSubmitting ? 'Checking...' : 'Request Verification Code'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="resume-otp"
                className="block text-xs font-semibold text-slate-700"
              >
                6-Digit Verification Code <span className="text-red-500">*</span>
              </label>
              <input
                id="resume-otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otp}
                onChange={(e) => {
                  setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                  setError('');
                }}
                placeholder="000000"
                className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-purple/25 focus:border-brand-purple"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="resume-reference"
                className="block text-xs font-semibold text-slate-700"
              >
                Application Reference <span className="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                id="resume-reference"
                type="text"
                value={applicationReference}
                onChange={(e) => {
                  setApplicationReference(e.target.value.toUpperCase());
                  setError('');
                }}
                placeholder="e.g. DCMI-20261205-54BD6E"
                className="w-full px-3.5 py-2.5 text-xs sm:text-sm font-mono rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-purple/25 focus:border-brand-purple"
              />
              <p className="text-[11px] text-slate-500">
                Leave blank if you only have one application. Enter a specific reference if you have multiple applications under this email.
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setStep('email');
                  setError('');
                  setStatusMessage('');
                }}
                className="text-xs font-semibold text-slate-600 hover:text-brand-purple underline"
              >
                ← Change email
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2.5 rounded-xl bg-brand-purple hover:bg-brand-purple-hover disabled:opacity-60 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors"
              >
                {isSubmitting ? 'Verifying...' : 'Verify & Restore'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
