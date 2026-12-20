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
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch {
      setFormError(t('auth.genericError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium text-[#C83E4D] dark:text-[#E05A68]">
          {t('app.regionLabel')}
        </p>
        <h2 className="text-xl font-semibold tracking-tight text-[#2D1619] dark:text-[#F7ECEE] text-balance">
          {t('auth.welcomeHeading')}
        </h2>
        <p className="text-sm leading-relaxed text-[#75565B] dark:text-[#B89AA0]">
          {t('auth.welcomeBody')}
        </p>
      </div>

      <Card padding="md" className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[8px] bg-[#FFF8F5] dark:bg-[#191012] border border-[#EEDCD6] dark:border-[#3B252A]">
          <button
            type="button"
            onClick={() => handleModeSwitch('signin')}
            aria-pressed={mode === 'signin'}
            className={[
              'min-h-[40px] px-3 rounded-[6px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C83E4D] dark:focus-visible:ring-[#E05A68]',
              mode === 'signin'
                ? 'bg-[#FFFFFF] dark:bg-[#24171A] text-[#2D1619] dark:text-[#F7ECEE] border border-[#EEDCD6] dark:border-[#3B252A]'
                : 'text-[#75565B] dark:text-[#B89AA0] hover:text-[#2D1619] dark:hover:text-[#F7ECEE]',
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
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C83E4D] dark:focus-visible:ring-[#E05A68]',
              mode === 'create'
                ? 'bg-[#FFFFFF] dark:bg-[#24171A] text-[#2D1619] dark:text-[#F7ECEE] border border-[#EEDCD6] dark:border-[#3B252A]'
                : 'text-[#75565B] dark:text-[#B89AA0] hover:text-[#2D1619] dark:hover:text-[#F7ECEE]',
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
            disabled={submitting}
          />

          <Input
            type="password"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            label={t('auth.passwordLabel')}
            helperText={mode === 'create' ? t('auth.passwordHelper') : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            errorText={passwordError}
            disabled={submitting}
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
          >
            {mode === 'signin'
              ? t('auth.submitSignIn')
              : t('auth.submitCreate')}
          </Button>
        </form>

        <div className="flex items-center gap-3">
          <div className="h-px flex-1 bg-[#EEDCD6] dark:bg-[#3B252A]" />
          <span className="text-xs text-[#75565B] dark:text-[#B89AA0]">
            {t('auth.dividerOr')}
          </span>
          <div className="h-px flex-1 bg-[#EEDCD6] dark:bg-[#3B252A]" />
        </div>

        <Button
          variant="secondary"
          fullWidth
          disabled={submitting}
          onClick={() => void handleGoogle()}
        >
          {t('auth.googleButton')}
        </Button>
      </Card>
    </div>
  );
}
