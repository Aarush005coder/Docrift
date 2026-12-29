import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Camera, Trash2 } from 'lucide-react';
import { Badge, Button, ConfirmDialog } from '../../../components/common/StitchPrimitives';
import { apiRequest, apiUploadWithProgress, ApiError, resolveApiUrl } from '../../../services/apiClient';
import type { UserProfile } from '../../../types/docupolish';
import { SectionActionBar, SettingsCard } from '../settingsShared';

export function ProfileSection({
  user,
  onSuccess,
  onError,
  onOpenSecurity,
}: {
  user: UserProfile;
  onSuccess: (msg: string) => Promise<void> | void;
  onError: (msg: string) => void;
  onOpenSecurity: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fullName, setFullName] = useState(user.full_name || '');
  const [email, setEmail] = useState(user.email || '');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [confirmEmailDialog, setConfirmEmailDialog] = useState(false);

  useEffect(() => {
    setFullName(user.full_name || '');
    setEmail(user.email || '');
  }, [user.full_name, user.email]);

  const emailChanged = email.trim().toLowerCase() !== user.email.toLowerCase();
  const dirty = fullName.trim() !== (user.full_name || '') || emailChanged;

  const saveProfileMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ profile: UserProfile }>('/api/settings/profile/', {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: email.trim().toLowerCase(),
          current_password: emailChanged ? confirmPwd : undefined,
        }),
      }),
    onSuccess: async () => {
      setConfirmPwd('');
      await onSuccess('Profile updated cleanly.');
    },
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Unable to save profile settings.'),
  });

  const avatarUploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('avatar', file);
      return apiUploadWithProgress('/api/settings/profile/avatar/', form);
    },
    onSuccess: () => onSuccess('Profile picture updated.'),
    onError: (err) => onError(err instanceof Error ? err.message : 'Unable to upload image.'),
  });

  const removeAvatarMutation = useMutation({
    mutationFn: () => apiRequest('/api/settings/profile/avatar/', { method: 'DELETE' }),
    onSuccess: () => onSuccess('Profile picture removed.'),
    onError: (err) => onError(err instanceof ApiError ? err.message : 'Failed to remove avatar.'),
  });

  const initials = (user.full_name || user.email || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="flex flex-col gap-gutter-lg">
      <SettingsCard
        title="Profile & Identity"
        description="Manage your display name, profile photo, and contact email."
        headerRight={
          <Badge variant={user.email_verified ? 'success' : 'status'}>
            {user.email_verified ? 'Email Verified' : 'Email Unverified'}
          </Badge>
        }
      >
        <div className="flex flex-wrap items-center gap-gutter-md">
          <div className="w-16 h-16 rounded-full border border-light-outline-variant bg-light-surface-container-low overflow-hidden flex items-center justify-center shrink-0">
            {user.avatar_url ? (
              <img
                src={resolveApiUrl(`${user.avatar_url}?v=${encodeURIComponent(user.full_name || '1')}`)}
                alt="Your profile avatar"
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="font-headline text-headline-sm text-light-primary">{initials}</span>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-gutter-xs">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                aria-label="Upload profile photo"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) avatarUploadMutation.mutate(file);
                  e.target.value = '';
                }}
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={avatarUploadMutation.isPending}
                onClick={() => fileRef.current?.click()}
              >
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{avatarUploadMutation.isPending ? 'Uploading...' : 'Upload Photo'}</span>
              </Button>
              {user.has_avatar && (
                <Button
                  size="sm"
                  variant="tertiary"
                  disabled={removeAvatarMutation.isPending}
                  onClick={() => removeAvatarMutation.mutate()}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Remove</span>
                </Button>
              )}
            </div>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              PNG, JPG, or WebP up to 2 MB. EXIF location metadata is automatically stripped.
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Display Name
            <input
              type="text"
              aria-label="Display name"
              value={fullName}
              maxLength={150}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your name"
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            />
          </label>

          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Email Address
            <input
              type="email"
              aria-label="Account email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            />
          </label>
        </div>

        <div className="rounded bg-light-surface-container-low border border-light-outline-variant p-gutter-sm font-body text-body-sm text-light-on-surface-variant flex flex-wrap items-center justify-between gap-2">
          <span>{user.email_verification_note || 'Local account email (unverified in dev).'}</span>
          <button
            type="button"
            onClick={onOpenSecurity}
            className="font-label text-label-md text-light-primary hover:underline"
          >
            Change password in Security →
          </button>
        </div>

        {emailChanged && (
          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Confirm Current Password (required to update email)
            <input
              type="password"
              aria-label="Confirm password for email change"
              value={confirmPwd}
              onChange={(e) => setConfirmPwd(e.target.value)}
              placeholder="Enter current password"
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            />
          </label>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm pt-1 font-body text-body-sm text-light-on-surface-variant">
          <div>
            Account created:{' '}
            <strong className="text-light-on-surface">
              {new Date(user.date_joined).toLocaleDateString()}
            </strong>
          </div>
          <div>
            Account type:{' '}
            <strong className="text-light-on-surface">
              {user.is_guest ? 'Temporary Guest (24h)' : 'Standard Account'}
            </strong>
          </div>
        </div>

        <SectionActionBar
          dirty={dirty}
          saving={saveProfileMutation.isPending}
          onCancel={() => {
            setFullName(user.full_name || '');
            setEmail(user.email || '');
            setConfirmPwd('');
          }}
          onSave={() => {
            if (emailChanged) {
              if (!confirmPwd) {
                onError('Please enter your current password before changing your email.');
                return;
              }
              setConfirmEmailDialog(true);
              return;
            }
            saveProfileMutation.mutate();
          }}
        />
      </SettingsCard>

      <ConfirmDialog
        open={confirmEmailDialog}
        onOpenChange={setConfirmEmailDialog}
        title="Update your account email?"
        description={`Your sign-in email will change from ${user.email} to ${email.trim().toLowerCase()}.`}
        confirmLabel="Update Email"
        onConfirm={() => saveProfileMutation.mutate()}
      />
    </div>
  );
}
