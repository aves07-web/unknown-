import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Mic,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ConsentType,
  DomainErrorCode,
  MAX_COMPRESSED_PHOTO_BYTES,
  assertAtLeast18,
  isDomainError,
} from '../../domain';
import { Button, Card, Input } from '../../components/ui';
import { useI18n } from '../../i18n';
import { useAuth } from '../auth/AuthContext';
import { processProfilePhotoForUpload } from '../profile/photoPipeline';
import { pickRandomVerificationLine } from './voiceVerificationLines';

interface ReadyProfilePhoto {
  blob: Blob;
  mimeType: 'image/webp' | 'image/jpeg';
  filename: string;
  previewUrl: string;
  byteSize: number;
  width: number;
  height: number;
}

interface ReadyVoiceClip {
  blob: Blob;
  mimeType: string;
  filename: string;
  objectUrl: string;
  durationSeconds: number;
}

function formatRecordingSeconds(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function AgeConsentOnboardingScreen() {
  const { locale, t } = useI18n();
  const { completeAgeAndConsents, signOut } = useAuth();

  const [dob, setDob] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [standardsAccepted, setStandardsAccepted] = useState(false);

  // Single profile picture (< 500 KB after HTML5 <canvas> compression)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [profilePhoto, setProfilePhoto] = useState<ReadyProfilePhoto | null>(
    null
  );
  const [photoError, setPhotoError] = useState<string | undefined>();

  // Spoken voice verification phrase + MediaRecorder recording state
  const [verificationLine, setVerificationLine] = useState<string>(() =>
    pickRandomVerificationLine(locale)
  );
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedVoice, setRecordedVoice] = useState<ReadyVoiceClip | null>(
    null
  );
  const [voiceError, setVoiceError] = useState<string | undefined>();

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingStartMsRef = useRef<number>(0);

  const [dobError, setDobError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);

  // Keep random phrase refreshed cleanly if locale toggles and nothing is recorded yet
  useEffect(() => {
    if (!recordedVoice && !isRecording) {
      setVerificationLine(pickRandomVerificationLine(locale));
    }
  }, [locale, recordedVoice, isRecording]);

  // Revoke object URLs & stop active streams on unmount
  const photoUrlRef = useRef<string | null>(null);
  const voiceUrlRef = useRef<string | null>(null);
  useEffect(() => {
    photoUrlRef.current = profilePhoto?.previewUrl ?? null;
  }, [profilePhoto]);
  useEffect(() => {
    voiceUrlRef.current = recordedVoice?.objectUrl ?? null;
  }, [recordedVoice]);

  useEffect(() => {
    return () => {
      if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
      if (voiceUrlRef.current) URL.revokeObjectURL(voiceUrlRef.current);
      if (recordingTimerRef.current !== null) {
        window.clearInterval(recordingTimerRef.current);
      }
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const stopStreamAndTimer = () => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
  };

  const handlePhotoSelected = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setPhotoError(undefined);
    setFormError(undefined);

    const allowedTypes = [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
    ];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      setPhotoError(t('onboarding.photoInvalidFormatError'));
      return;
    }

    setPhotoBusy(true);
    try {
      const processed = await processProfilePhotoForUpload(file);
      if (processed.byteSize >= MAX_COMPRESSED_PHOTO_BYTES) {
        setPhotoError(t('onboarding.photoTooLargeError'));
        return;
      }

      if (profilePhoto?.previewUrl) {
        URL.revokeObjectURL(profilePhoto.previewUrl);
      }

      const ext = processed.mimeType === 'image/webp' ? 'webp' : 'jpg';
      const safeFilename = `profile_photo.${ext}`;
      const previewUrl = URL.createObjectURL(processed.blob);

      setProfilePhoto({
        blob: processed.blob,
        mimeType: processed.mimeType,
        filename: safeFilename,
        previewUrl,
        byteSize: processed.byteSize,
        width: processed.width,
        height: processed.height,
      });
    } catch (err) {
      if (profilePhoto?.previewUrl) {
        URL.revokeObjectURL(profilePhoto.previewUrl);
      }
      setProfilePhoto(null);
      setPhotoError(
        isDomainError(err) ? err.message : t('onboarding.photoTooLargeError')
      );
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleRemovePhoto = () => {
    if (profilePhoto?.previewUrl) {
      URL.revokeObjectURL(profilePhoto.previewUrl);
    }
    setProfilePhoto(null);
    setPhotoError(undefined);
  };

  const clearRecordedVoice = () => {
    if (recordedVoice?.objectUrl) {
      URL.revokeObjectURL(recordedVoice.objectUrl);
    }
    setRecordedVoice(null);
  };

  const handleStartMic = async () => {
    setVoiceError(undefined);
    setFormError(undefined);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError(t('onboarding.voiceUnsupportedError'));
      return;
    }

    clearRecordedVoice();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredMimeTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg',
      ];
      const supportedMime = preferredMimeTypes.find((type) =>
        MediaRecorder.isTypeSupported(type)
      );

      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stopStreamAndTimer();
        setIsRecording(false);

        const mimeType = recorder.mimeType || supportedMime || 'audio/webm';
        const voiceBlob = new Blob(audioChunksRef.current, { type: mimeType });
        audioChunksRef.current = [];

        if (voiceBlob.size === 0) {
          setVoiceError(t('onboarding.voiceEmptyError'));
          return;
        }

        const ext = mimeType.includes('mp4')
          ? 'm4a'
          : mimeType.includes('ogg')
            ? 'ogg'
            : 'webm';
        const durationSeconds = Math.max(
          1,
          Math.round((Date.now() - recordingStartMsRef.current) / 1000)
        );

        setRecordedVoice({
          blob: voiceBlob,
          mimeType,
          filename: `voice_verification.${ext}`,
          objectUrl: URL.createObjectURL(voiceBlob),
          durationSeconds,
        });
      };

      recordingStartMsRef.current = Date.now();
      setRecordingSeconds(0);
      setIsRecording(true);
      recorder.start();

      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds(
          Math.max(0, Math.floor((Date.now() - recordingStartMsRef.current) / 1000))
        );
      }, 250);
    } catch {
      stopStreamAndTimer();
      setIsRecording(false);
      setVoiceError(t('onboarding.voicePermissionDeniedError'));
    }
  };

  const handleStopMic = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      stopStreamAndTimer();
      setIsRecording(false);
    }
  };

  const handleNewLine = () => {
    if (isRecording) {
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        recorder.onstop = null;
        recorder.stop();
      }
      stopStreamAndTimer();
      setIsRecording(false);
    }
    clearRecordedVoice();
    setVoiceError(undefined);
    setRecordingSeconds(0);
    setVerificationLine((prev) => pickRandomVerificationLine(locale, prev));
  };

  const isPhotoReady = Boolean(
    profilePhoto && profilePhoto.byteSize < MAX_COMPRESSED_PHOTO_BYTES
  );
  const isVoiceReady = Boolean(
    recordedVoice && recordedVoice.blob.size > 0 && !isRecording
  );
  const canOpenId = isPhotoReady && isVoiceReady && !photoBusy;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setDobError(undefined);
    setPhotoError(undefined);
    setVoiceError(undefined);
    setFormError(undefined);

    if (!profilePhoto || profilePhoto.byteSize >= MAX_COMPRESSED_PHOTO_BYTES) {
      setPhotoError(t('onboarding.photoRequiredError'));
      return;
    }

    if (!recordedVoice || recordedVoice.blob.size <= 0) {
      setVoiceError(t('onboarding.voiceRequiredError'));
      return;
    }

    try {
      assertAtLeast18(dob);
    } catch (err) {
      if (
        isDomainError(err) &&
        err.code === DomainErrorCode.AGE_VERIFICATION_REQUIRED
      ) {
        setDobError(t('onboarding.underageError'));
      } else {
        setDobError(t('onboarding.invalidDobError'));
      }
      return;
    }

    if (!termsAccepted || !privacyAccepted || !standardsAccepted) {
      setFormError(t('onboarding.consentRequiredError'));
      return;
    }

    const consents: ConsentType[] = [
      'TERMS',
      'PRIVACY_POLICY',
      'COMMUNITY_STANDARDS_18_PLUS',
    ];

    setSubmitting(true);
    try {
      await completeAgeAndConsents(dob, consents, {
        profilePhotoBlob: profilePhoto.blob,
        profilePhotoMimeType: profilePhoto.mimeType,
        profilePhotoFilename: profilePhoto.filename,
        voiceAudioBlob: recordedVoice.blob,
        voiceAudioFilename: recordedVoice.filename,
        expectedLine: verificationLine,
      });
    } catch (err) {
      if (isDomainError(err)) {
        if (err.code === DomainErrorCode.AGE_VERIFICATION_REQUIRED) {
          setDobError(t('onboarding.underageError'));
        } else if (err.code === DomainErrorCode.CONSENT_REQUIRED) {
          setFormError(t('onboarding.consentRequiredError'));
        } else if (err.field === 'photo') {
          setPhotoError(err.message);
        } else if (err.field === 'voice') {
          setVoiceError(err.message);
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError(t('auth.genericError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const formattedPhotoKb = profilePhoto
    ? (profilePhoto.byteSize / 1024).toFixed(1)
    : null;

  return (
    <div className="flex flex-col gap-5 pb-4">
      <div className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold tracking-tight text-[#2D1619] dark:text-[#F7ECEE] text-balance">
          {t('onboarding.heading')}
        </h2>
        <p className="text-sm leading-relaxed text-[#75565B] dark:text-[#B89AA0]">
          {t('onboarding.body')}
        </p>
      </div>

      <Card padding="md">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex flex-col gap-5"
          noValidate
        >
          {/* 1. Single Profile Picture Upload (< 500 KB client-side canvas compression) */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#2D1619] dark:text-[#F7ECEE]">
                {t('onboarding.photoHeading')}
              </span>
              {profilePhoto ? (
                <CheckCircle2
                  className="w-4 h-4 text-[#246B45] dark:text-[#6DD39C] shrink-0 stroke-[2]"
                  aria-hidden="true"
                />
              ) : null}
            </div>
            <p className="text-xs leading-relaxed text-[#75565B] dark:text-[#B89AA0]">
              {t('onboarding.photoPrompt')}
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => void handlePhotoSelected(e)}
            />

            <div className="rounded-[12px] border border-[#EEDCD6] dark:border-[#3B252A] bg-[#FFF8F5] dark:bg-[#191012] p-4 flex flex-col items-center gap-3">
              {profilePhoto ? (
                <>
                  <img
                    src={profilePhoto.previewUrl}
                    alt={t('onboarding.photoHeading')}
                    className="w-24 h-24 rounded-full object-cover border-2 border-[#EEDCD6] dark:border-[#3B252A] bg-[#FFFFFF] dark:bg-[#24171A]"
                  />
                  <p className="text-xs font-medium text-[#246B45] dark:text-[#6DD39C] tabular-nums text-center">
                    {t('onboarding.photoCompressedSize').replace(
                      '{kb}',
                      formattedPhotoKb ?? '0'
                    )}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={photoBusy || submitting}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Camera className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                      {t('onboarding.photoChangeButton')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={photoBusy || submitting}
                      onClick={handleRemovePhoto}
                    >
                      <Trash2 className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                      {t('onboarding.photoRemoveButton')}
                    </Button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  disabled={photoBusy || submitting}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[88px] rounded-[10px] border border-dashed border-[#EEDCD6] dark:border-[#3B252A] bg-[#FFFFFF] dark:bg-[#24171A] hover:border-[#C83E4D] dark:hover:border-[#E05A68] px-4 py-3 flex flex-col items-center justify-center gap-1.5 text-[#2D1619] dark:text-[#F7ECEE] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Upload
                    className="w-5 h-5 text-[#C83E4D] dark:text-[#E05A68] stroke-[1.75]"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold">
                    {photoBusy
                      ? t('onboarding.photoCompressing')
                      : t('onboarding.photoSelectButton')}
                  </span>
                  <span className="text-[11px] text-[#75565B] dark:text-[#B89AA0]">
                    JPG · PNG · WebP · &lt; 500 KB
                  </span>
                </button>
              )}
            </div>

            {photoError ? (
              <div
                role="alert"
                className="rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] px-3 py-2 text-xs text-[#9B1C2E] dark:text-[#F06475]"
              >
                {photoError}
              </div>
            ) : null}
          </div>

          {/* 2. Spoken Voice-Verification Line (MediaRecorder + Replay + New Line) */}
          <div className="border-t border-[#EEDCD6] dark:border-[#3B252A] pt-4 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#2D1619] dark:text-[#F7ECEE]">
                {t('onboarding.voiceHeading')}
              </span>
              {isVoiceReady ? (
                <CheckCircle2
                  className="w-4 h-4 text-[#246B45] dark:text-[#6DD39C] shrink-0 stroke-[2]"
                  aria-hidden="true"
                />
              ) : null}
            </div>
            <p className="text-xs leading-relaxed text-[#75565B] dark:text-[#B89AA0]">
              {t('onboarding.voicePrompt')}
            </p>

            <div className="rounded-[12px] border border-[#EEDCD6] dark:border-[#3B252A] bg-[#FFF8F5] dark:bg-[#191012] p-3.5 flex flex-col gap-3">
              <p className="text-sm font-semibold leading-relaxed text-[#2D1619] dark:text-[#F7ECEE] select-text">
                “{verificationLine}”
              </p>

              <div className="flex flex-wrap items-center gap-2">
                {isRecording ? (
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={submitting}
                    onClick={handleStopMic}
                  >
                    <Square className="w-3.5 h-3.5 stroke-[2]" aria-hidden="true" />
                    <span>{t('onboarding.voiceStopMic')}</span>
                    <span className="tabular-nums text-xs">
                      {formatRecordingSeconds(recordingSeconds)}
                    </span>
                  </Button>
                ) : (
                  <Button
                    variant={recordedVoice ? 'secondary' : 'primary'}
                    size="sm"
                    disabled={submitting}
                    onClick={() => void handleStartMic()}
                  >
                    <Mic className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                    <span>
                      {recordedVoice
                        ? t('onboarding.voiceRerecord')
                        : t('onboarding.voiceStartMic')}
                    </span>
                  </Button>
                )}

                <Button
                  variant="secondary"
                  size="sm"
                  disabled={submitting}
                  onClick={handleNewLine}
                >
                  <RefreshCw className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />
                  <span>{t('onboarding.voiceNewLine')}</span>
                </Button>
              </div>

              {isRecording ? (
                <div className="flex items-center gap-2 text-xs font-medium text-[#DC2636] dark:text-[#E53945]">
                  <span
                    className="w-2 h-2 rounded-full bg-[#DC2636] dark:bg-[#E53945] animate-pulse shrink-0"
                    aria-hidden="true"
                  />
                  <span>{t('onboarding.voiceRecordingLabel')}</span>
                </div>
              ) : null}

              {recordedVoice && !isRecording ? (
                <div className="flex flex-col gap-1.5 pt-1 border-t border-[#EEDCD6] dark:border-[#3B252A]">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#246B45] dark:text-[#6DD39C] font-medium">
                    <span>{t('onboarding.voiceReadyLabel')}</span>
                    <span className="tabular-nums">
                      {formatRecordingSeconds(recordedVoice.durationSeconds)}
                    </span>
                  </div>
                  <audio
                    controls
                    src={recordedVoice.objectUrl}
                    className="w-full h-10"
                  />
                </div>
              ) : null}
            </div>

            {voiceError ? (
              <div
                role="alert"
                className="rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] px-3 py-2 text-xs text-[#9B1C2E] dark:text-[#F06475]"
              >
                {voiceError}
              </div>
            ) : null}
          </div>

          {/* 3. Date of Birth (18+) & Required Agreements */}
          <div className="border-t border-[#EEDCD6] dark:border-[#3B252A] pt-4 flex flex-col gap-4">
            <Input
              type="date"
              label={t('onboarding.dobLabel')}
              helperText={t('onboarding.dobHelper')}
              value={dob}
              onChange={(e) => setDob(e.target.value)}
              errorText={dobError}
              disabled={submitting}
            />

            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-[#75565B] dark:text-[#B89AA0]">
                {t('onboarding.consentsHeading')}
              </p>

              {[
                {
                  id: 'consent-terms',
                  checked: termsAccepted,
                  onChange: setTermsAccepted,
                  label: t('onboarding.consentTerms'),
                },
                {
                  id: 'consent-privacy',
                  checked: privacyAccepted,
                  onChange: setPrivacyAccepted,
                  label: t('onboarding.consentPrivacy'),
                },
                {
                  id: 'consent-standards',
                  checked: standardsAccepted,
                  onChange: setStandardsAccepted,
                  label: t('onboarding.consentStandards'),
                },
              ].map((item) => (
                <label
                  key={item.id}
                  htmlFor={item.id}
                  className="flex items-start gap-3 min-h-[44px] py-1.5 cursor-pointer select-none"
                >
                  <input
                    id={item.id}
                    type="checkbox"
                    checked={item.checked}
                    onChange={(e) => item.onChange(e.target.checked)}
                    disabled={submitting}
                    className="mt-0.5 w-4 h-4 accent-[#C83E4D] dark:accent-[#E05A68] rounded-[4px] shrink-0 cursor-pointer"
                  />
                  <span className="text-sm leading-snug text-[#2D1619] dark:text-[#F7ECEE]">
                    {item.label}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="rounded-[8px] border border-[#EEDCD6] dark:border-[#3B252A] bg-[#FFF8F5] dark:bg-[#191012] p-3 flex items-start gap-2.5">
            <ShieldCheck
              className="w-4 h-4 text-[#C83E4D] dark:text-[#E05A68] shrink-0 mt-0.5 stroke-[1.75]"
              aria-hidden="true"
            />
            <div className="flex flex-col gap-1">
              <p className="text-xs font-semibold text-[#2D1619] dark:text-[#F7ECEE]">
                {t('onboarding.ageAssuranceTitle')}
              </p>
              <p className="text-xs leading-relaxed text-[#75565B] dark:text-[#B89AA0]">
                {t('onboarding.ageAssuranceBody')}
              </p>
            </div>
          </div>

          {formError ? (
            <div
              role="alert"
              className="rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] px-3 py-2.5 text-xs text-[#9B1C2E] dark:text-[#F06475]"
            >
              {formError}
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Button
              type="submit"
              variant="primary"
              fullWidth
              loading={submitting}
              disabled={!canOpenId}
            >
              {t('onboarding.submitButton')}
            </Button>
            {!canOpenId ? (
              <p className="text-[11px] text-center text-[#75565B] dark:text-[#B89AA0]">
                {t('onboarding.submitReadinessHint')}
              </p>
            ) : null}
          </div>
        </form>
      </Card>

      <Button
        variant="ghost"
        size="sm"
        fullWidth
        disabled={submitting}
        onClick={() => void signOut()}
      >
        {t('onboarding.switchAccount')}
      </Button>
    </div>
  );
}
