import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge } from '../../../components/common/StitchPrimitives';
import { apiRequest, ApiError } from '../../../services/apiClient';
import type { NotificationSettings } from '../../../types/docupolish';
import { SectionActionBar, SettingsCard, ToggleSwitchRow } from '../settingsShared';

const INITIAL_NOTIFICATIONS: NotificationSettings = {
  processing_completed: true,
  processing_failed: true,
  export_completed: true,
  export_failed: true,
  autosave_failure: true,
  ai_limit_reached: true,
  security_alerts: true,
  email_notifications_enabled: false,
};

export function NotificationsSection({
  onSuccess,
  onError,
}: {
  onSuccess: (msg: string) => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const [form, setForm] = useState<NotificationSettings>(INITIAL_NOTIFICATIONS);
  const [dirty, setDirty] = useState(false);

  const notifQuery = useQuery<{
    notifications: NotificationSettings;
    email_delivery_available: boolean;
    email_delivery_notice: string;
  }>({
    queryKey: ['settings', 'notifications'],
    queryFn: () => apiRequest('/api/settings/notifications/'),
  });

  useEffect(() => {
    if (notifQuery.data?.notifications) {
      setForm({ ...INITIAL_NOTIFICATIONS, ...notifQuery.data.notifications });
      setDirty(false);
    }
  }, [notifQuery.data]);

  const setField = (key: keyof NotificationSettings, val: boolean) => {
    setForm((prev) => ({ ...prev, [key]: val }));
    setDirty(true);
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/settings/notifications/', {
        method: 'PATCH',
        body: JSON.stringify({ notifications: form }),
      }),
    onSuccess: async () => {
      setDirty(false);
      await notifQuery.refetch();
      await onSuccess('Notification preferences saved.');
    },
    onError: (err) =>
      onError(err instanceof ApiError ? err.message : 'Unable to save notifications.'),
  });

  const emailAvailable = Boolean(notifQuery.data?.email_delivery_available);

  return (
    <div className="flex flex-col gap-gutter-lg">
      <SettingsCard
        title="In-App & System Notifications"
        description="Choose which workflow events trigger banners and alerts inside Docrift."
        headerRight={<Badge variant="status">In-App Active</Badge>}
      >
        <div className="divide-y divide-light-outline-variant">
          <ToggleSwitchRow
            id="notif-proc-done"
            label="Document processing completed"
            description="Notify when multi-stage document enhancement finishes."
            checked={form.processing_completed}
            onChange={(v) => setField('processing_completed', v)}
          />
          <ToggleSwitchRow
            id="notif-proc-fail"
            label="Document processing failed"
            description="Notify immediately if extraction or processing encounters an error."
            checked={form.processing_failed}
            onChange={(v) => setField('processing_failed', v)}
          />
          <ToggleSwitchRow
            id="notif-exp-done"
            label="Export completed"
            description="Alert when DOCX or PDF rendering completes."
            checked={form.export_completed}
            onChange={(v) => setField('export_completed', v)}
          />
          <ToggleSwitchRow
            id="notif-exp-fail"
            label="Export failed"
            description="Alert when DOCX generation or LibreOffice PDF conversion fails."
            checked={form.export_failed}
            onChange={(v) => setField('export_failed', v)}
          />
          <ToggleSwitchRow
            id="notif-autosave"
            label="Autosave failure & version conflict warnings"
            description="Warn when offline or stale document version prevents saving."
            checked={form.autosave_failure}
            onChange={(v) => setField('autosave_failure', v)}
          />
          <ToggleSwitchRow
            id="notif-ai-limit"
            label="AI provider limit reached"
            description="Notify when free cloud daily quota is exhausted and rule-based fallback activates."
            checked={form.ai_limit_reached}
            onChange={(v) => setField('ai_limit_reached', v)}
          />
          <ToggleSwitchRow
            id="notif-security"
            label="Security & account notifications"
            description="Alert on password changes, consent updates, or session revocations."
            checked={form.security_alerts}
            onChange={(v) => setField('security_alerts', v)}
          />
        </div>
      </SettingsCard>

      <SettingsCard
        title="Email Delivery Status"
        description="Email notifications require a configured transactional SMTP backend."
        headerRight={
          <Badge variant={emailAvailable ? 'success' : 'status'}>
            {emailAvailable ? 'SMTP Configured' : 'Console Email Only'}
          </Badge>
        }
      >
        <p className="font-body text-body-sm text-light-on-surface-variant">
          {notifQuery.data?.email_delivery_notice ||
            'Checking email backend status...'}
        </p>
        <ToggleSwitchRow
          id="notif-email"
          label="Email notifications"
          description={
            emailAvailable
              ? 'Send security and job summaries to your account email.'
              : 'Unavailable until SMTP delivery is configured on the backend.'
          }
          checked={form.email_notifications_enabled}
          disabled={!emailAvailable}
          onChange={(v) => setField('email_notifications_enabled', v)}
        />

        <SectionActionBar
          dirty={dirty}
          saving={saveMutation.isPending}
          onCancel={() => {
            if (notifQuery.data?.notifications) setForm(notifQuery.data.notifications);
            setDirty(false);
          }}
          onSave={() => saveMutation.mutate()}
        />
      </SettingsCard>
    </div>
  );
}
