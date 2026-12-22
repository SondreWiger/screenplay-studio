'use client';

import { PageHeader } from '@/components/kit';
import { CreditCard } from 'lucide-react';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useProFeatures, formatBytes } from '@/hooks/useProFeatures';
import { Button, Card, Badge, LoadingPage, Progress } from '@/components/ui';
import { useFeatureAccess } from '@/components/FeatureGate';
import { BundleCodes } from '@/components/BundleCodes';
import type { TeamLicense } from '@/lib/types';
import { askConfirm } from '@/lib/confirm';

// Settings / Billing — Subscription management

export default function BillingPage() {
  const { user, loading: authLoading } = useAuth();
  const { isPro, subscription, storageUsed, storageLimit, loading: proLoading, refreshSubscription } = useProFeatures();
  const { canUse: canUseFeature, loading: flagsLoading } = useFeatureAccess();
  const [licenses, setLicenses] = useState<TeamLicense[]>([]);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!user) return;
    fetchLicenses();
  }, [user?.id]);

  // Gate: if pro_subscription flag is not accessible, redirect
  if (!authLoading && !flagsLoading && !canUseFeature('pro_subscription')) {
    return (
      <div className="space-y-6">
        <p className="text-surface-400">Billing is not available yet.</p>
      </div>
    );
  }

  const fetchLicenses = async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from('team_licenses')
      .select('*, recipient:profiles!recipient_id(*)')
      .eq('purchaser_id', user!.id)
      .order('created_at', { ascending: false });
    setLicenses(data || []);
  };

  const handleCancel = async () => {
    if (!subscription) return;
    if (!(await askConfirm('Are you sure you want to cancel your Pro subscription? It will remain active until the end of your billing period.'))) return;
    setCancelling(true);
    const supabase = createClient();
    await supabase.from('subscriptions').update({
      cancel_at_period_end: true,
      updated_at: new Date().toISOString(),
    }).eq('id', subscription.id);
    await refreshSubscription();
    setCancelling(false);
  };

  if (authLoading || proLoading) return <LoadingPage />;
  if (!user) return null;

  const storagePercent = storageLimit > 0 ? Math.round((storageUsed / storageLimit) * 100) : 0;
  const periodEnd = subscription ? new Date(subscription.current_period_end) : null;

  return (
    <div className="space-y-6">
        <PageHeader icon={<CreditCard className="h-5 w-5" />} title="Billing & Subscription" description="Your plan, storage, bundled apps and team licenses." />

        {/* Current Plan */}
        <Card className="p-6 mb-6">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <h2 className="text-lg font-semibold text-white">Current Plan</h2>
                {isPro ? (
                  <Badge variant="warning">⭐ Pro</Badge>
                ) : (
                  <Badge>Free</Badge>
                )}
              </div>
              {isPro && subscription ? (
                <div className="space-y-1">
                  <p className="text-sm text-surface-400">
                    {subscription.billing_cycle === 'yearly' ? 'Annual' : 'Monthly'} plan • ${(subscription.price_cents / 100).toFixed(2)}/{subscription.billing_cycle === 'yearly' ? 'year' : 'month'}
                  </p>
                  <p className="text-sm text-surface-400">
                    {subscription.cancel_at_period_end
                      ? <span className="text-amber-400">Cancels on {periodEnd?.toLocaleDateString()}</span>
                      : <>{subscription.payment_method === 'paypal' ? 'Paid until' : 'Active until'} {periodEnd?.toLocaleDateString()}</>
                    }
                  </p>
                  {subscription.payment_method === 'dev_bypass' && (
                    <p className="text-xs text-amber-500/60 mt-1">Dev bypass — no payment charged</p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-surface-400">You&apos;re on the free plan. All core features are included.</p>
              )}
            </div>
            <div>
              {isPro ? (
                <div className="flex gap-2">
                  {!subscription?.cancel_at_period_end && (
                    <Button variant="ghost" size="sm" onClick={handleCancel} loading={cancelling}>
                      Cancel Plan
                    </Button>
                  )}
                </div>
              ) : (
                <Link href="/pro">
                  <Button size="sm">Upgrade to Pro</Button>
                </Link>
              )}
            </div>
          </div>
        </Card>

        {/* Storage Usage */}
        <BundleCodes />

        <Card className="p-6 mb-6">
          <h2 className="text-lg font-semibold text-white mb-4">Storage</h2>
          <div className="mb-3">
            <div className="flex justify-between text-sm mb-2">
              <span className="text-surface-400">{formatBytes(storageUsed)} used</span>
              <span className="text-surface-400">{formatBytes(storageLimit)} total</span>
            </div>
            <Progress value={storagePercent} />
          </div>
          <p className="text-xs text-surface-500">
            {isPro
              ? 'Pro storage: 50 GB for project assets, storyboards, mood boards, and uploads.'
              : 'Free storage: 1 GB. Upgrade to Pro for 50 GB.'}
          </p>
        </Card>

        {/* Team Licenses */}
        {isPro && (
          <Card className="p-6 mb-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-white">Team Licenses</h2>
              <Link href="/pro/team">
                <Button variant="secondary" size="sm">Buy More Seats</Button>
              </Link>
            </div>
            {licenses.length > 0 ? (
              <div className="space-y-2">
                {licenses.map((lic) => (
                  <div key={lic.id} className="flex items-center justify-between p-3 rounded-lg bg-surface-800/50">
                    <div>
                      <p className="text-sm text-white">
                        {lic.recipient?.full_name || lic.recipient?.email || lic.recipient_email || 'Unclaimed'}
                      </p>
                      <p className="text-xs text-surface-500">
                        Expires {new Date(lic.expires_at).toLocaleDateString()}
                      </p>
                    </div>
                    <Badge variant={lic.status === 'active' ? 'success' : lic.status === 'pending' ? 'warning' : 'error'}>
                      {lic.status}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-surface-500">No team licenses purchased yet. Buy seats for your team at a 20% discount.</p>
            )}
          </Card>
        )}

        {/* Pro feature summary */}
        {isPro && (
          <Card className="p-6">
            <h2 className="text-lg font-semibold text-white mb-4">Your Pro Features</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                'Version History',
                'External Shares',
                'Client Reviews',
                'Team Analytics',
                'Custom Branding',
                'Advanced Exports',
                'Adv. Scheduling',
                'API Access',
                'Priority Support',
              ].map((label) => (
                <div key={label} className="flex items-center gap-2 p-2 rounded-lg bg-surface-800/30">
                  <svg className="w-3.5 h-3.5 text-amber-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                  <span className="text-xs text-surface-300">{label}</span>
                </div>
              ))}
            </div>
          </Card>
        )}
    </div>
  );
}
