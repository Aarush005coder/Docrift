import { useQuery } from '@tanstack/react-query';
import { Badge } from '../../../components/common/StitchPrimitives';
import { apiRequest } from '../../../services/apiClient';
import { SettingsCard, type UsagePayload } from '../settingsShared';

export function UsageLimitsSection() {
  const usageQuery = useQuery<UsagePayload>({
    queryKey: ['settings', 'usage'],
    queryFn: () => apiRequest('/api/settings/ai/usage/'),
  });

  const data = usageQuery.data;

  return (
    <div className="flex flex-col gap-gutter-lg">
      <SettingsCard
        title="Documents & AI Usage Dashboard"
        description="Real metrics recorded in the Docrift backend database. No simulated usage counts."
        headerRight={<Badge variant="numeric">Zero-Cost Quotas</Badge>}
      >
        <div className="grid grid-cols-2 md:grid-cols-3 gap-gutter-md">
          <div className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-low/40">
            <div className="font-body text-body-sm text-light-on-surface-variant">
              Total Documents
            </div>
            <div className="font-headline text-headline-md text-light-on-surface tabular-nums">
              {data?.total_documents ?? 0}
            </div>
          </div>
          <div className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-low/40">
            <div className="font-body text-body-sm text-light-on-surface-variant">
              Enhanced Documents
            </div>
            <div className="font-headline text-headline-md text-light-on-surface tabular-nums">
              {data?.total_enhanced ?? 0}
            </div>
          </div>
          <div className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-low/40">
            <div className="font-body text-body-sm text-light-on-surface-variant">
              Completed Exports
            </div>
            <div className="font-headline text-headline-md text-light-on-surface tabular-nums">
              {data?.total_exports ?? 0}
            </div>
          </div>
          <div className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-low/40">
            <div className="font-body text-body-sm text-light-on-surface-variant">
              Today&apos;s Cloud Requests
            </div>
            <div className="font-headline text-headline-md text-light-primary tabular-nums">
              {data?.user_requests_used ?? 0} / {data?.user_daily_limit ?? 15}
            </div>
          </div>
          <div className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-low/40">
            <div className="font-body text-body-sm text-light-on-surface-variant">
              Remaining AI Quota
            </div>
            <div className="font-headline text-headline-md text-light-on-surface tabular-nums">
              {data?.user_remaining_requests ?? 15}
            </div>
          </div>
          <div className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-low/40">
            <div className="font-body text-body-sm text-light-on-surface-variant">
              Local AI / Cache Hits
            </div>
            <div className="font-headline text-headline-md text-light-on-surface tabular-nums">
              {data?.local_ai_requests_today ?? 0} / {data?.cache_hits ?? 0}
            </div>
          </div>
        </div>

        <div className="rounded bg-light-surface-container-low border border-light-outline-variant p-gutter-sm font-body text-body-sm text-light-on-surface-variant flex flex-col gap-1">
          <div>
            <strong>Global Key Usage Today:</strong> {data?.global_requests_used ?? 0} /{' '}
            {data?.global_daily_limit ?? 50} requests tracked on this server.
          </div>
          <div>{data?.usage_tracking_note}</div>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Recent Processing Activity"
        description="Latest enhancement jobs across your documents."
      >
        {!data?.recent_activity?.length ? (
          <p className="font-body text-body-sm text-light-on-surface-variant">
            No processing jobs recorded yet.
          </p>
        ) : (
          <ul className="divide-y divide-light-outline-variant border border-light-outline-variant rounded">
            {data.recent_activity.map((item) => (
              <li
                key={item.id}
                className="px-gutter-sm py-2 flex flex-wrap items-center justify-between gap-2 font-body text-body-sm"
              >
                <span className="font-label text-light-on-surface truncate">
                  {item.document_title}
                </span>
                <div className="flex items-center gap-gutter-xs text-light-on-surface-variant">
                  <Badge variant={item.status === 'completed' ? 'success' : 'status'}>
                    {item.status}
                  </Badge>
                  <code className="font-mono text-label-sm">{item.provider_used}</code>
                  <span>{new Date(item.created_at).toLocaleDateString()}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>
    </div>
  );
}
