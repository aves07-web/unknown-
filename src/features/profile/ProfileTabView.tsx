import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  ChevronRight,
  Download,
  Image as ImageIcon,
  LogOut,
  Pencil,
  Shield,
  Trash2,
} from 'lucide-react';
import {
  DiscoveryPreferencesDTO,
  PhotoVisibilityMode,
  PublicProfileDTO,
  UpsertProfileInput,
  isDomainError,
} from '../../domain';
import {
  Button,
  Card,
  EmptyState,
  Input,
  ModalSheet,
  SkeletonRow,
} from '../../components/ui';
import { useI18n } from '../../i18n';
import {
  getAuthRepository,
  getProfileRepository,
  getSafetyRepository,
} from '../../repositories';
import { useTheme } from '../../theme/ThemeProvider';
import { useAuth } from '../auth/AuthContext';
import { revokeDevicePushAlerts } from '../notifications/pushService';
import { buildAndDownloadUserData } from '../settings/dataExport';
import { BlockListSheet } from './BlockListSheet';
import { PhotoLightboxModal } from './PhotoLightboxModal';
import { processProfilePhotoForUpload } from './photoPipeline';
import { ProfileEditView } from './ProfileEditView';
import { ProfileLayout, getVisibleProfileGridPhotos } from './ProfileLayout';

export interface ProfileTabViewProps {
  onOpenSettings: () => void;
}

type UploadTarget =
  | { kind: 'cover' }
  | { kind: 'avatar' }
  | { kind: 'gridAdd'; orderIndex: number }
  | { kind: 'gridReplace'; photoId: string };

export function ProfileTabView({ onOpenSettings }: ProfileTabViewProps) {
  const { locale, setLocale, t } = useI18n();
  const { resolvedTheme, setThemePreference } = useTheme();
  const {
    identity,
    refreshSessions,
    signOut,
    clearDeletedSession,
  } = useAuth();
  const profileRepo = useMemo(() => getProfileRepository(), []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetRef = useRef<UploadTarget>({ kind: 'avatar' });

  const [profile, setProfile] = useState<PublicProfileDTO | null>(null);
  const [preferences, setPreferences] =
    useState<DiscoveryPreferencesDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);

  const [menuOpen, setMenuOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [blockListOpen, setBlockListOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoFeedback, setPhotoFeedback] = useState<{
    tone: 'neutral' | 'error';
    text: string;
  } | null>(null);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | undefined>();

  const [exportingData, setExportingData] = useState(false);
  const [exportNotice, setExportNotice] = useState<'success' | 'error' | null>(
    null
  );
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(undefined);
    try {
      const [ownProfile, ownPrefs] = await Promise.all([
        profileRepo.getOwnPublicProfile(),
        profileRepo.getDiscoveryPreferences(),
      ]);
      setProfile(ownProfile);
      setPreferences(ownPrefs);
    } catch (err) {
      setLoadError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setLoading(false);
    }
  }, [profileRepo, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const triggerFileUpload = (target: UploadTarget) => {
    uploadTargetRef.current = target;
    fileInputRef.current?.click();
  };

  const handleSaveProfile = async (
    profileInput: UpsertProfileInput,
    prefsInput: DiscoveryPreferencesDTO
  ) => {
    const [updatedProfile, updatedPrefs] = await Promise.all([
      profileRepo.upsertOwnProfile(profileInput),
      profileRepo.updateDiscoveryPreferences(prefsInput),
    ]);
    setProfile(updatedProfile);
    setPreferences(updatedPrefs);
    setEditing(false);
  };

  const handleToggleDiscoverable = async () => {
    if (!profile) return;
    setPrivacyBusy(true);
    setPhotoFeedback(null);
    try {
      const next = await profileRepo.updatePrivacySettings({
        discoveryVisible: !profile.visibilitySettings.discoveryVisible,
      });
      setProfile({ ...profile, visibilitySettings: next });
    } catch (err) {
      setPhotoFeedback({
        tone: 'error',
        text: isDomainError(err) ? err.message : t('auth.genericError'),
      });
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handlePhotoVisibility = async (mode: PhotoVisibilityMode) => {
    if (!profile || profile.visibilitySettings.photoVisibility === mode) return;
    setPrivacyBusy(true);
    setPhotoFeedback(null);
    try {
      const next = await profileRepo.updatePrivacySettings({
        photoVisibility: mode,
      });
      setProfile({ ...profile, visibilitySettings: next });
    } catch (err) {
      setPhotoFeedback({
        tone: 'error',
        text: isDomainError(err) ? err.message : t('auth.genericError'),
      });
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleToggleBlurPhotos = async () => {
    if (!profile) return;
    setPrivacyBusy(true);
    setPhotoFeedback(null);
    try {
      const next = await profileRepo.updatePrivacySettings({
        blurPhotosUntilMatched: !profile.visibilitySettings.blurPhotosUntilMatched,
      });
      setProfile({ ...profile, visibilitySettings: next });
    } catch (err) {
      setPhotoFeedback({
        tone: 'error',
        text: isDomainError(err) ? err.message : t('auth.genericError'),
      });
    } finally {
      setPrivacyBusy(false);
    }
  };

  const refreshOwnProfileState = useCallback(async () => {
    const refreshed = await profileRepo.getOwnPublicProfile();
    if (refreshed) {
      setProfile(refreshed);
    }
  }, [profileRepo]);

  const handleFileSelected = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !profile) return;

    const target = uploadTargetRef.current;
    setPhotoFeedback(null);
    setPhotoBusy(true);
    setMenuOpen(false);

    try {
      const processed = await processProfilePhotoForUpload(file);
      const kb = (processed.byteSize / 1024).toFixed(1);

      if (target.kind === 'cover') {
        const updated = await profileRepo.uploadCoverPhoto(
          processed.blob,
          processed.mimeType,
          file.name
        );
        setProfile(updated);
        setPhotoFeedback({
          tone: 'neutral',
          text: `${t('profile.coverUpdated')} (${kb} KB · ${processed.width}×${processed.height})`,
        });
      } else if (target.kind === 'avatar') {
        const updated = await profileRepo.uploadAvatarPhoto(
          processed.blob,
          processed.mimeType,
          file.name
        );
        setProfile(updated);
        setPhotoFeedback({
          tone: 'neutral',
          text: `${t('profile.avatarUpdated')} (${kb} KB · ${processed.width}×${processed.height})`,
        });
      } else if (target.kind === 'gridAdd') {
        await profileRepo.uploadProfilePhoto(
          processed.blob,
          processed.mimeType,
          target.orderIndex,
          file.name
        );
        await refreshOwnProfileState();
        setPhotoFeedback({
          tone: 'neutral',
          text: `${t('profile.photoAdded')} (${kb} KB · ${processed.width}×${processed.height})`,
        });
      } else {
        await profileRepo.replaceProfilePhoto(
          target.photoId,
          processed.blob,
          processed.mimeType,
          file.name
        );
        await refreshOwnProfileState();
        setPhotoFeedback({
          tone: 'neutral',
          text: `${t('profile.photoReplaced')} (${kb} KB · ${processed.width}×${processed.height})`,
        });
      }
    } catch (err) {
      setPhotoFeedback({
        tone: 'error',
        text: isDomainError(err) ? err.message : t('profile.validationPhoto'),
      });
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleDeleteGridPhoto = async (photoId: string) => {
    setPhotoBusy(true);
    setPhotoFeedback(null);
    try {
      await profileRepo.deleteProfilePhoto(photoId);
      const refreshed = await profileRepo.getOwnPublicProfile();
      if (refreshed) {
        setProfile(refreshed);
        const remainingCount = getVisibleProfileGridPhotos(refreshed, true).length;
        if (remainingCount === 0) {
          setLightboxIndex(null);
        } else if (lightboxIndex !== null && lightboxIndex >= remainingCount) {
          setLightboxIndex(remainingCount - 1);
        }
      } else {
        setLightboxIndex(null);
      }
      setPhotoFeedback({ tone: 'neutral', text: t('profile.photoDeleted') });
    } catch (err) {
      setPhotoFeedback({
        tone: 'error',
        text: isDomainError(err) ? err.message : t('auth.genericError'),
      });
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleCheckModeration = async (photoId: string) => {
    setPhotoBusy(true);
    setPhotoFeedback(null);
    try {
      await profileRepo.refreshPhotoModerationStatus(photoId);
      await refreshOwnProfileState();
    } catch (err) {
      setPhotoFeedback({
        tone: 'error',
        text: isDomainError(err) ? err.message : t('auth.genericError'),
      });
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleRemoveCover = async () => {
    setPhotoBusy(true);
    setPhotoFeedback(null);
    setMenuOpen(false);
    try {
      const updated = await profileRepo.removeCoverPhoto();
      setProfile(updated);
      setPhotoFeedback({ tone: 'neutral', text: t('profile.coverRemoved') });
    } catch (err) {
      setPhotoFeedback({
        tone: 'error',
        text: isDomainError(err) ? err.message : t('auth.genericError'),
      });
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setPhotoBusy(true);
    setPhotoFeedback(null);
    setMenuOpen(false);
    try {
      const updated = await profileRepo.removeAvatarPhoto();
      setProfile(updated);
      setPhotoFeedback({ tone: 'neutral', text: t('profile.avatarRemoved') });
    } catch (err) {
      setPhotoFeedback({
        tone: 'error',
        text: isDomainError(err) ? err.message : t('auth.genericError'),
      });
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleDownloadData = async () => {
    if (!identity) return;
    setExportingData(true);
    setExportNotice(null);
    try {
      const latestSessions = await getAuthRepository().listActiveSessions();
      void refreshSessions().catch(() => undefined);
      await buildAndDownloadUserData(identity, latestSessions);
      setExportNotice('success');
    } catch {
      setExportNotice('error');
    } finally {
      setExportingData(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (deletePhrase.trim().toUpperCase() !== 'DELETE') {
      setDeleteError(t('settings.deleteConfirmMismatch'));
      return;
    }
    setDeletingAccount(true);
    setDeleteError(null);
    try {
      await getSafetyRepository().requestAccountDeletion(deletePhrase.trim());
      if (identity) {
        await revokeDevicePushAlerts(identity.uid).catch(() => undefined);
      }
      await clearDeletedSession();
      setDeleteModalOpen(false);
      setMenuOpen(false);
    } catch (err) {
      setDeleteError(
        isDomainError(err) ? err.message : t('auth.genericError')
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await signOut();
      setMenuOpen(false);
    } finally {
      setSigningOut(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-4 pb-28">
        <div className="-mx-4 -mt-5 h-[160px] bg-[#FCE4E6] dark:bg-[#3D1F25] border-b border-[#E4E4E7] dark:border-[#262626] animate-pulse" />
        <div className="-mt-16 flex justify-center">
          <div className="w-24 h-24 rounded-full border-4 border-[#FFFFFF] dark:border-[#000000] bg-[#F4F4F5] dark:bg-[#18181B] animate-pulse" />
        </div>
        <SkeletonRow lines={2} showAvatar={false} label={t('profile.loadingLabel')} />
        <SkeletonRow lines={3} showAvatar={false} label={t('profile.loadingLabel')} />
      </div>
    );
  }

  if (!profile || !preferences) {
    return (
      <EmptyState
        icon={<Shield className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />}
        title={t('header.profileTitle')}
        body={loadError ?? t('auth.genericError')}
        actionLabel={t('common.retry')}
        onAction={() => void loadData()}
      />
    );
  }

  if (editing) {
    return (
      <ProfileEditView
        profile={profile}
        preferences={preferences}
        onSave={handleSaveProfile}
        onProfileUpdated={(updated) => setProfile(updated)}
        onCancel={() => setEditing(false)}
      />
    );
  }

  const isDiscoverable = profile.visibilitySettings.discoveryVisible;
  const photoVisibility = profile.visibilitySettings.photoVisibility;
  const blurPhotosEnabled = Boolean(
    profile.visibilitySettings.blurPhotosUntilMatched
  );
  const gridPhotos = getVisibleProfileGridPhotos(profile, true);

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => void handleFileSelected(e)}
      />

      <ProfileLayout
        profile={profile}
        isOwnProfile
        bleedClassName="-mx-4 -mt-5"
        bottomClassName="pb-28"
        onOpenMenu={() => {
          setExportNotice(null);
          setMenuOpen(true);
        }}
        onAddGridPhoto={(orderIndex) =>
          triggerFileUpload({ kind: 'gridAdd', orderIndex })
        }
        onSelectGridPhoto={(index) => setLightboxIndex(index)}
        photoBusy={photoBusy}
        photoFeedback={photoFeedback}
      />

      <PhotoLightboxModal
        open={lightboxIndex !== null}
        photos={gridPhotos}
        currentIndex={lightboxIndex ?? 0}
        displayName={profile.displayName}
        isOwnProfile
        busy={photoBusy}
        onChangeIndex={(next) => setLightboxIndex(next)}
        onClose={() => setLightboxIndex(null)}
        onReplacePhoto={(photoId) =>
          triggerFileUpload({ kind: 'gridReplace', photoId })
        }
        onDeletePhoto={(photoId) => void handleDeleteGridPhoto(photoId)}
        onCheckModeration={(photoId) => void handleCheckModeration(photoId)}
      />

      {/* Top-Right Profile & Account Menu Sheet */}
      <ModalSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={t('profile.menuSheetTitleSelf')}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-4">
          <div className="rounded-[12px] border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#000000] divide-y divide-[#E4E4E7] dark:divide-[#262626] overflow-hidden">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setEditing(true);
              }}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Pencil
                  className="w-4 h-4 shrink-0 text-[#DC2636] dark:text-[#E53945] stroke-[1.75]"
                  aria-hidden="true"
                />
                <span className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                  {t('profile.editProfileButton')}
                </span>
              </span>
              <ChevronRight
                className="w-4 h-4 shrink-0 text-[#71717A] dark:text-[#A1A1AA]"
                aria-hidden="true"
              />
            </button>

            <div className="flex items-center justify-between gap-2 px-3.5 min-h-[48px]">
              <button
                type="button"
                disabled={photoBusy}
                onClick={() => triggerFileUpload({ kind: 'cover' })}
                className="flex-1 min-h-[44px] py-2 flex items-center gap-3 text-left text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] hover:text-[#DC2636] dark:hover:text-[#E53945] transition-colors cursor-pointer disabled:opacity-50"
              >
                <ImageIcon
                  className="w-4 h-4 shrink-0 text-[#71717A] dark:text-[#A1A1AA] stroke-[1.75]"
                  aria-hidden="true"
                />
                <span className="truncate">{t('profile.changeCoverPhoto')}</span>
              </button>
              {profile.coverPhotoUrl ? (
                <button
                  type="button"
                  disabled={photoBusy}
                  onClick={() => void handleRemoveCover()}
                  className="min-h-[36px] px-2.5 rounded-[6px] text-xs font-medium text-[#9B1C2E] dark:text-[#F06475] hover:bg-[#FDF0F2] dark:hover:bg-[#31151B] transition-colors cursor-pointer shrink-0"
                >
                  {t('profile.removeCoverPhoto')}
                </button>
              ) : null}
            </div>

            <div className="flex items-center justify-between gap-2 px-3.5 min-h-[48px]">
              <button
                type="button"
                disabled={photoBusy}
                onClick={() => triggerFileUpload({ kind: 'avatar' })}
                className="flex-1 min-h-[44px] py-2 flex items-center gap-3 text-left text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] hover:text-[#DC2636] dark:hover:text-[#E53945] transition-colors cursor-pointer disabled:opacity-50"
              >
                <Camera
                  className="w-4 h-4 shrink-0 text-[#71717A] dark:text-[#A1A1AA] stroke-[1.75]"
                  aria-hidden="true"
                />
                <span className="truncate">{t('profile.changeAvatarPhoto')}</span>
              </button>
              {profile.avatarUrl ? (
                <button
                  type="button"
                  disabled={photoBusy}
                  onClick={() => void handleRemoveAvatar()}
                  className="min-h-[36px] px-2.5 rounded-[6px] text-xs font-medium text-[#9B1C2E] dark:text-[#F06475] hover:bg-[#FDF0F2] dark:hover:bg-[#31151B] transition-colors cursor-pointer shrink-0"
                >
                  {t('profile.removeAvatarPhoto')}
                </button>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setPrivacyOpen(true);
              }}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Shield
                  className="w-4 h-4 shrink-0 text-[#71717A] dark:text-[#A1A1AA] stroke-[1.75]"
                  aria-hidden="true"
                />
                <span className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                  {t('profile.privacyMenuTitle')}
                </span>
              </span>
              <ChevronRight
                className="w-4 h-4 shrink-0 text-[#71717A] dark:text-[#A1A1AA]"
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenSettings();
              }}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Bell
                  className="w-4 h-4 shrink-0 text-[#71717A] dark:text-[#A1A1AA] stroke-[1.75]"
                  aria-hidden="true"
                />
                <span className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                  {t('profile.notificationsAndBilling')}
                </span>
              </span>
              <ChevronRight
                className="w-4 h-4 shrink-0 text-[#71717A] dark:text-[#A1A1AA]"
                aria-hidden="true"
              />
            </button>
          </div>

          {/* Language & Theme */}
          <Card padding="md" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                {t('settings.themeLabel')}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant={resolvedTheme === 'light' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setThemePreference('light')}
                >
                  {t('settings.themeLight')}
                </Button>
                <Button
                  variant={resolvedTheme === 'dark' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setThemePreference('dark')}
                >
                  {t('settings.themeDark')}
                </Button>
              </div>
            </div>

            <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-3 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                {t('settings.languageLabel')}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant={locale === 'en' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setLocale('en')}
                >
                  EN
                </Button>
                <Button
                  variant={locale === 'bn' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setLocale('bn')}
                >
                  বাংলা
                </Button>
              </div>
            </div>
          </Card>

          {/* Data Rights, Delete Account & Logout */}
          <div className="flex flex-col gap-2">
            {exportNotice === 'success' ? (
              <p className="text-xs text-center font-medium text-[#246B45] dark:text-[#6DD39C]">
                {t('settings.downloadDataSuccess')}
              </p>
            ) : exportNotice === 'error' ? (
              <p className="text-xs text-center font-medium text-[#9B1C2E] dark:text-[#F06475]">
                {t('settings.downloadDataError')}
              </p>
            ) : null}

            <Button
              variant="secondary"
              size="sm"
              fullWidth
              loading={exportingData}
              onClick={() => void handleDownloadData()}
            >
              <Download className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
              <span>
                {exportingData
                  ? t('settings.downloadingData')
                  : t('settings.downloadDataButton')}
              </span>
            </Button>

            <Button
              variant="danger"
              size="sm"
              fullWidth
              onClick={() => {
                setDeletePhrase('');
                setDeleteError(null);
                setMenuOpen(false);
                setDeleteModalOpen(true);
              }}
            >
              <Trash2 className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
              <span>{t('settings.deleteAccountButton')}</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              fullWidth
              loading={signingOut}
              onClick={() => void handleLogout()}
            >
              <LogOut className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
              <span>{t('settings.logoutCurrent')}</span>
            </Button>
          </div>
        </div>
      </ModalSheet>

      {/* Privacy & Safety Sub-Sheet */}
      <ModalSheet
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
        title={t('profile.privacySectionTitle')}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-4">
          <Card padding="md" className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col min-w-0">
                <span className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
                  {t('profile.discoverableLabel')}
                </span>
                <span className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  {isDiscoverable
                    ? t('profile.discoverableActive')
                    : t('profile.discoverablePaused')}
                </span>
              </div>
              <Button
                variant={isDiscoverable ? 'primary' : 'secondary'}
                size="sm"
                disabled={privacyBusy}
                onClick={() => void handleToggleDiscoverable()}
              >
                {isDiscoverable
                  ? t('profile.toggleActive')
                  : t('profile.togglePaused')}
              </Button>
            </div>

            <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-3 flex flex-col gap-2">
              <span className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
                {t('profile.photoVisibilityLabel')}
              </span>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[8px] bg-[#FFFFFF] dark:bg-[#000000] border border-[#E4E4E7] dark:border-[#262626]">
                {(['PUBLIC', 'MATCHED_ONLY'] as const).map((mode) => {
                  const active = photoVisibility === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      disabled={privacyBusy}
                      aria-pressed={active}
                      onClick={() => void handlePhotoVisibility(mode)}
                      className={[
                        'min-h-[40px] px-2 rounded-[6px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                        active
                          ? 'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626]'
                          : 'text-[#71717A] dark:text-[#A1A1AA]',
                      ].join(' ')}
                    >
                      {mode === 'PUBLIC'
                        ? t('profile.photoPublic')
                        : t('profile.photoMatchedOnly')}
                    </button>
                  );
                })}
              </div>
              {photoVisibility === 'MATCHED_ONLY' ? (
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  {t('profile.photoMatchedOnlyHint')}
                </p>
              ) : null}
            </div>

            <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-3 flex items-center justify-between gap-3">
              <div className="flex flex-col min-w-0 gap-0.5">
                <span className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
                  {t('profile.blurPhotosLabel')}
                </span>
                <span className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {t('profile.blurPhotosHint')}
                </span>
              </div>
              <Button
                variant={blurPhotosEnabled ? 'primary' : 'secondary'}
                size="sm"
                disabled={privacyBusy}
                aria-pressed={blurPhotosEnabled}
                onClick={() => void handleToggleBlurPhotos()}
                className="shrink-0"
              >
                {blurPhotosEnabled
                  ? t('settings.toggleOn')
                  : t('settings.toggleOff')}
              </Button>
            </div>

            <Button
              variant="secondary"
              size="sm"
              fullWidth
              onClick={() => {
                setPrivacyOpen(false);
                setBlockListOpen(true);
              }}
            >
              {t('profile.blockListButton')}
            </Button>
          </Card>

          <Card padding="md" className="flex flex-col gap-2.5 text-xs">
            <h3 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              {t('profile.isolationTitle')}
            </h3>
            <p className="leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
              {t('profile.isolationBody')}
            </p>
            <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-2.5 flex items-center justify-between gap-3">
              <span className="text-[#71717A] dark:text-[#A1A1AA]">
                {t('profile.publicIdLabel')}
              </span>
              <span className="font-mono text-[#09090B] dark:text-[#FAFAFA]">
                {profile.profileId}
              </span>
            </div>
          </Card>
        </div>
      </ModalSheet>

      {/* Delete Account Confirmation */}
      <ModalSheet
        open={deleteModalOpen}
        onClose={() => {
          if (!deletingAccount) {
            setDeleteModalOpen(false);
          }
        }}
        title={t('settings.deleteModalTitle')}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
            {t('settings.deleteModalBody')}
          </p>

          <Card
            padding="md"
            className="flex flex-col gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]"
          >
            <p>· {t('settings.deleteBulletSessions')}</p>
            <p>· {t('settings.deleteBulletProfile')}</p>
            <p>· {t('settings.deleteBulletAuditRetention')}</p>
            <p>· {t('settings.deleteBulletPermanent')}</p>
          </Card>

          <Input
            label={t('settings.deleteConfirmLabel')}
            placeholder={t('settings.deleteConfirmPlaceholder')}
            value={deletePhrase}
            onChange={(e) => {
              setDeletePhrase(e.target.value);
              if (deleteError) setDeleteError(null);
            }}
            errorText={deleteError ?? undefined}
            autoComplete="off"
            autoCapitalize="characters"
          />

          <div className="flex flex-col gap-2 pt-1">
            <Button
              variant="danger"
              size="md"
              fullWidth
              loading={deletingAccount}
              onClick={() => void handleConfirmDeleteAccount()}
            >
              {deletingAccount
                ? t('settings.deletingAccount')
                : t('settings.deleteConfirmAction')}
            </Button>
            <Button
              variant="secondary"
              size="md"
              fullWidth
              disabled={deletingAccount}
              onClick={() => setDeleteModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      </ModalSheet>

      <BlockListSheet
        open={blockListOpen}
        onClose={() => setBlockListOpen(false)}
      />
    </>
  );
}
