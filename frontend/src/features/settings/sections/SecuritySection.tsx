import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Badge, Button, ConfirmDialog } from '../../../components/common/StitchPrimitives';
import { apiRequest, ApiError } from '../../../services/apiClient';
import type { UserProfile } from '../../../types/docupolish';
import { SettingsCard } from '../settingsShared';

export function SecuritySection({
  user,
  onSuccess,
  onError,
  onLogout,
  onRequestDeleteAccount,
}: {
  user: UserProfile;
  onSuccess: (msg: string) => Promise<void> | void;
  onError: (msg: string) => void;
  onLogout: () => Promise<void>;
  onRequestDeleteAccount: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);

  const changePwdMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ message: string }>('/api/settings/change-password/', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      }),
    onSuccess: async (res) => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await onSuccess(res.message);
    },
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Unable to update password.'),
  });

  const logoutAllMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ sessions_revoked: number }>('/api/settings/logout-all/', {
        method: 'POST',
        body: JSON.stringify({ include_current: false }),
      }),
    onSuccess: (res) =>
      onSuccess(
        `Signed out ${res.sessions_revoked} other active session(s). This browser remains signed in.`,
      ),
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Unable to revoke other sessions.'),
  });

  return (
    <div className="flex flex-col gap-gutter-lg">
      <SettingsCard
        title="Change Password"
        description="Passwords use Django PBKDF2/Argon2 hashing and require current password confirmation."
        headerRight={<Badge variant="success">CSRF &amp; Session Protected</Badge>}
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Current Password
            <input
              type="password"
              aria-label="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            New Password (min 10 chars)
            <input
              type="password"
              aria-label="New password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1 font-label text-label-md text-light-on-surface-variant">
            Confirm New Password
            <input
              type="password"
              aria-label="Confirm new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-sm py-2 font-body text-body-md text-light-on-surface"
            />
          </label>
        </div>
        <div className="flex justify-end">
          <Button
            size="sm"
            disabled={
              changePwdMutation.isPending ||
              !currentPassword ||
              newPassword.length < 10 ||
              newPassword !== confirmPassword
            }
            onClick={() => changePwdMutation.mutate()}
          >
            {changePwdMutation.isPending ? 'Updating...' : 'Update Password'}
          </Button>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Active Session & Account Security"
        description="Authentic session timestamps recorded by Django authentication."
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm font-body text-body-sm text-light-on-surface-variant">
          <div>
            Signed in as: <strong className="text-light-on-surface">{user.email}</strong>
          </div>
          <div>
            Last login:{' '}
            <strong className="text-light-on-surface">
              {user.last_login ? new Date(user.last_login).toLocaleString() : 'Current session'}
            </strong>
          </div>
          <div>
            Last password change:{' '}
            <strong className="text-light-on-surface">
              {user.last_password_changed_at
                ? new Date(user.last_password_changed_at).toLocaleString()
                : 'Not recorded'}
            </strong>
          </div>
        </div>

        <div className="pt-gutter-sm border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <Button size="sm" variant="secondary" onClick={() => void onLogout()}>
              Sign Out
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={logoutAllMutation.isPending}
              onClick={() => setConfirmLogoutAll(true)}
            >
              Sign Out All Other Sessions
            </Button>
          </div>
          <Button size="sm" variant="danger" onClick={onRequestDeleteAccount}>
            Delete Account
          </Button>
        </div>
      </SettingsCard>

      <ConfirmDialog
        open={confirmLogoutAll}
        onOpenChange={setConfirmLogoutAll}
        title="Sign out all other active sessions?"
        description="All other browser or device sessions for your account will be immediately signed out."
        confirmLabel="Sign Out Other Sessions"
        onConfirm={() => logoutAllMutation.mutate()}
      />
    </div>
  );
}
