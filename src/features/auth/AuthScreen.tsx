import React, { useState } from 'react';
import {
  DomainErrorCode,
  isDomainError,
  validateEmail,
  validatePassword,
} from '../../domain';
import { Button, Card, Input } from '../../components/ui';
import { useI18n } from '../../i18n';
import { useAuth } from './AuthContext';

type AuthMode = 'signin' | 'create';

export function AuthScreen() {
  const { t } = useI18n();
  const { signInWithEmail, createAccountWithEmail, signInWithGoogle } =
    useAuth();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const isBusy = submitting || googleSubmitting;

  const handleModeSwitch = (nextMode: AuthMode) => {
    setMode(nextMode);
    setEmailError(undefined);
    setPasswordError(undefined);
    setFormError(undefined);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setEmailError(undefined);
    setPasswordError(undefined);
    setFormError(undefined);

    try {
      validateEmail(email);
    } catch {
      setEmailError(t('auth.invalidEmail'));
      return;
    }

    if (mode === 'create') {
      try {
        validatePassword(password);
      } catch {
        setPasswordError(t('auth.invalidPassword'));
        return;
      }
    } else if (password.length === 0) {
      setPasswordError(t('auth.invalidPassword'));
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        await createAccountWithEmail(email, password);
      }
    } catch (err) {
      if (isDomainError(err)) {
        if (err.code === DomainErrorCode.UNAUTHENTICATED) {
          setFormError(t('auth.invalidCredentials'));
        } else if (err.field === 'email') {
          setEmailError(t('auth.invalidEmail'));
        } else if (err.field === 'password') {
          setPasswordError(t('auth.invalidPassword'));
        } else if (mode === 'create') {
          setFormError(t('auth.registrationFailed'));
        } else {
          setFormError(t('auth.invalidCredentials'));
        }
      } else {
        setFormError(t('auth.genericError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setFormError(undefined);
    setGoogleSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      if (isDomainError(err)) {
        setFormError(err.message);
      } else {
        setFormError(t('auth.genericError'));
      }
    } finally {
      setGoogleSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium text-[#DC2636] dark:text-[#E53945]">
          {t('app.regionLabel')}
        </p>
        <h2 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA] text-balance">
          {t('auth.welcomeHeading')}
        </h2>
        <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
          {t('auth.welcomeBody')}
        </p>
      </div>

      <Card padding="md" className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[8px] bg-[#FFFFFF] dark:bg-[#000000] border border-[#E4E4E7] dark:border-[#262626]">
          <button
            type="button"
            onClick={() => handleModeSwitch('signin')}
            aria-pressed={mode === 'signin'}
            className={[
              'min-h-[40px] px-3 rounded-[6px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]',
              mode === 'signin'
                ? 'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626]'
                : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA]',
            ].join(' ')}
          >
            {t('auth.modeSignIn')}
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('create')}
            aria-pressed={mode === 'create'}
            className={[
              'min-h-[40px] px-3 rounded-[6px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]',
              mode === 'create'
                ? 'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626]'
                : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA]',
            ].join(' ')}
          >
            {t('auth.modeCreate')}
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3.5" noValidate>
          <Input
            type="email"
            autoComplete="email"
            label={t('auth.emailLabel')}
            placeholder={t('auth.emailPlaceholder')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            errorText={emailError}
            disabled={isBusy}
          />

          <Input
            type="password"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            label={t('auth.passwordLabel')}
            helperText={mode === 'create' ? t('auth.passwordHelper') : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            errorText={passwordError}
            disabled={isBusy}
          />

          {formError ? (
            <div
              role="alert"
              className="rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] px-3 py-2.5 text-xs text-[#9B1C2E] dark:text-[#F06475]"
            >
              {formError}
            </div>
          ) : null}

          <Button
            type="submit"
            variant="primary"
            fullWidth
            loading={submitting}
            disabled={googleSubmitting}
          >
            {mode === 'signin'
              ? t('auth.submitSignIn')
              : t('auth.submitCreate')}
          </Button>
        </form>

        <div className="flex items-center gap-3">
          <div className="h-px flex-1 bg-[#E4E4E7] dark:bg-[#262626]" />
          <span className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
            {t('auth.dividerOr')}
          </span>
          <div className="h-px flex-1 bg-[#E4E4E7] dark:bg-[#262626]" />
        </div>

        <Button
          type="button"
          variant="secondary"
          fullWidth
          loading={googleSubmitting}
          disabled={submitting}
          onClick={() => void handleGoogle()}
        >
          <svg
            className="w-4 h-4 shrink-0"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3c-1.07.72-2.44 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.27v3.09A12 12 0 0 0 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.27 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.37-2.28V6.63H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.37l4-3.09Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0A12 12 0 0 0 1.27 6.63l4 3.09c.95-2.85 3.6-4.96 6.73-4.96Z"
            />
          </svg>
          <span>{t('auth.googleButton')}</span>
        </Button>
      </Card>
    </div>
  );
}
