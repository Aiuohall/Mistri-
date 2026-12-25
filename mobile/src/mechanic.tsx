import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { playIncomingJobAlert, preloadIncomingJobAlert, stopIncomingJobAlert } from './alert-sound';
import {
  ApiError,
  formatJobTimestamp,
  isAvailableJob,
  isHistoryJob,
  isJob,
  isMechanicProfile,
  readList,
} from './api';
import type {
  AvailableJob,
  Job,
  MechanicAction,
  MechanicProfile,
  RequestStatus,
  createApi,
} from './api';
import { useLiveLocation } from './live-location';
import {
  isLocationHeartbeatDue,
  isLocationSyncDue,
  markLocationSyncFailed,
  recordLocationSync,
} from './location-sync';
import { distanceMetersBetween } from './map/google-maps';
import { MapProvider } from './map/map-provider';
import { JobConversation } from './job-engagement';
import { JobPricing, Wallet } from './settlement';
import { useServiceLabels } from './service-labels';
import { useAvailableJobAlert, useEmitMechanicLocation, useJobUpdate } from './job-updates';
import {
  isBackgroundLocationSupported,
  isMechanicBackgroundLocationRunning,
  pauseMechanicBackgroundLocation,
  publishCurrentMechanicLocation,
  resumeMechanicBackgroundLocation,
  startMechanicBackgroundLocation,
  stopMechanicBackgroundLocation,
} from './mechanic-location';
import {
  BottomNav,
  Button,
  Card,
  ConfirmModal,
  Field,
  Icon,
  JobProgressStepper,
  Notice,
  Screen,
  SectionTitle,
  StatusBadge,
  palette,
  styles,
  useBackAction,
  useCopy,
} from './ui';

const NEXT_ACTION_BY_STATUS: Partial<Record<RequestStatus, MechanicAction>> = {
  assigned: 'start_travel',
  en_route: 'arrive',
  arrived: 'start_service',
  in_progress: 'complete',
};

function parseServiceTypes(input: string): string[] {
  const unique = new Set<string>();
  for (const raw of input.split(',')) {
    const trimmed = raw.trim();
    if (trimmed.length > 0 && trimmed.length <= 50) {
      unique.add(trimmed);
    }
  }
  return [...unique];
}

export function Mechanic({
  api,
  expired,
  userId,
  walletSandbox = false,
  header,
}: {
  api: ReturnType<typeof createApi>;
  expired: () => void;
  userId: string;
  walletSandbox?: boolean;
  header?: ReactNode;
}) {
  const c = useCopy();
  const { issueLabel, vehicleTypeLabel } = useServiceLabels();
  const [tab, setTab] = useState<'available' | 'assigned' | 'history' | 'profile' | 'wallet'>(
    'available',
  );
  useBackAction(tab === 'available' ? null : () => setTab('available'));
  const [profile, setProfile] = useState<MechanicProfile | null>(null);
  const [availableJobs, setAvailableJobs] = useState<AvailableJob[]>([]);
  const [assignedJobs, setAssignedJobs] = useState<Job[]>([]);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [servicesText, setServicesText] = useState('car, motorcycle');
  const [workshopAddress, setWorkshopAddress] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [experienceYears, setExperienceYears] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [locationNotice, setLocationNotice] = useState<
    null | 'updated' | 'failed' | 'bg_denied' | 'bg_unsupported'
  >(null);
  const [bgRunning, setBgRunning] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [autoOpenChatJobId, setAutoOpenChatJobId] = useState<string | null>(null);
  const [messageAlertJobId, setMessageAlertJobId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; action: MechanicAction } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [incomingAlert, setIncomingAlert] = useState<{
    kind: 'available' | 'assigned';
    jobId: string;
    summary?: string;
  } | null>(null);

  const knownAvailableIdsRef = useRef<Set<string> | null>(null);
  const knownAssignedIdsRef = useRef<Set<string> | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const profileOnlineRef = useRef(false);
  profileOnlineRef.current = Boolean(profile?.isOnline);
  const emitMechanicLocation = useEmitMechanicLocation();
  const { coordinate: livePosition } = useLiveLocation(Boolean(profile?.isOnline));

  const formatDistanceLabel = (meters: number) =>
    meters >= 1000
      ? `${(meters / 1000).toFixed(1)} ${c('customer.distance_km')}`
      : `${meters} ${c('customer.distance_meters')}`;

  const handleError = (e: unknown) => {
    if (e instanceof ApiError && e.status === 401) expired();
    else setError(true);
  };

  const syncProfileForm = (next: MechanicProfile) => {
    setDisplayName(next.displayName);
    setBio(next.bio ?? '');
    setServicesText(next.serviceTypes.join(', '));
    setWorkshopAddress(next.workshopAddress ?? '');
    setNationalId(next.nationalId ?? '');
    setExperienceYears(
      typeof next.experienceYears === 'number' ? String(next.experienceYears) : '',
    );
  };

  const loadAll = async (initial = false) => {
    let loadedProfile: MechanicProfile | null = null;
    try {
      const rawProfile = await api('/mechanics/me');
      if (!isMechanicProfile(rawProfile)) throw new Error('Invalid server response');
      loadedProfile = rawProfile;
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        loadedProfile = null;
      } else {
        throw e;
      }
    }

    setProfile(loadedProfile);
    if (loadedProfile && initial) {
      syncProfileForm(loadedProfile);
    }

    if (!loadedProfile) {
      setAvailableJobs([]);
      setAssignedJobs([]);
      if (initial) setTab('profile');
      return;
    }

    const [avail, assigned, tracking] = await Promise.all([
      loadedProfile.isOnline ? api('/service-requests/available') : Promise.resolve([]),
      api('/service-requests/assigned/me'),
      isMechanicBackgroundLocationRunning(),
    ]);
    const nextAvailable = readList(avail, isAvailableJob);
    const nextAssigned = readList(assigned, isJob);
    if (knownAvailableIdsRef.current === null) {
      knownAvailableIdsRef.current = new Set(nextAvailable.map((job) => job.id));
    } else {
      const newlyAvailable = nextAvailable.find(
        (job) => !knownAvailableIdsRef.current?.has(job.id),
      );
      for (const job of nextAvailable) knownAvailableIdsRef.current.add(job.id);
      if (newlyAvailable && loadedProfile.isOnline) {
        const summary = `${newlyAvailable.vehicle.label} · ${newlyAvailable.serviceType}`;
        setIncomingAlert({ kind: 'available', jobId: newlyAvailable.id, summary });
        if (soundEnabledRef.current) {
          void playIncomingJobAlert({
            title: c('mechanic.new_call_alert_title'),
            body: summary,
            jobId: newlyAvailable.id,
          });
        }
      }
    }
    if (knownAssignedIdsRef.current === null) {
      knownAssignedIdsRef.current = new Set(nextAssigned.map((job) => job.id));
    } else {
      const newlyAssigned = nextAssigned.find(
        (job) => job.status === 'assigned' && !knownAssignedIdsRef.current?.has(job.id),
      );
      for (const job of nextAssigned) knownAssignedIdsRef.current.add(job.id);
      if (newlyAssigned) {
        const summary = `${newlyAssigned.vehicle.label} · ${newlyAssigned.serviceType}`;
        setIncomingAlert({ kind: 'assigned', jobId: newlyAssigned.id, summary });
        if (soundEnabledRef.current) {
          void playIncomingJobAlert({
            title: c('mechanic.new_call_assigned_title'),
            body: summary,
            jobId: newlyAssigned.id,
          });
        }
      }
    }
    setAvailableJobs(nextAvailable);
    setAssignedJobs(nextAssigned);
    setBgRunning(tracking);
  };

  useEffect(() => {
    let active = true;
    loadAll(true)
      .catch((e) => {
        if (active) handleError(e);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api]);
  const updateAttempt = useRef(0);
  useEffect(
    () => () => {
      updateAttempt.current += 1;
    },
    [api],
  );
  useAvailableJobAlert((alert) => {
    if (!profileOnlineRef.current) return;
    const seen = knownAvailableIdsRef.current ?? new Set<string>();
    const isNew = !seen.has(alert.jobId);
    seen.add(alert.jobId);
    knownAvailableIdsRef.current = seen;
    const summary = [alert.vehicleLabel, alert.serviceType].filter(Boolean).join(' · ');
    if (isNew) {
      setIncomingAlert({ kind: 'available', jobId: alert.jobId, summary: summary || undefined });
      if (soundEnabledRef.current) {
        void playIncomingJobAlert({
          title: c('mechanic.new_call_alert_title'),
          body: summary || c('mechanic.available_jobs'),
          jobId: alert.jobId,
        });
      }
    }
    void api('/service-requests/available')
      .then((result) => {
        setAvailableJobs(readList(result, isAvailableJob));
      })
      .catch(() => undefined);
  });

  useJobUpdate(({ jobId, open, kind }) => {
    const current = ++updateAttempt.current;
    if (kind === 'message' && jobId) {
      setMessageAlertJobId(jobId);
    }
    void api('/service-requests/assigned/me')
      .then((result) => {
        if (current !== updateAttempt.current) return;
        const updated = readList(result, isJob);
        const knownAssigned = knownAssignedIdsRef.current;
        const newlyAssigned = knownAssigned
          ? updated.find((job) => job.status === 'assigned' && !knownAssigned.has(job.id))
          : undefined;
        if (knownAssigned) {
          for (const job of updated) knownAssigned.add(job.id);
        } else {
          knownAssignedIdsRef.current = new Set(updated.map((job) => job.id));
        }
        setAssignedJobs(updated);
        if (newlyAssigned || (kind === 'assigned' && jobId)) {
          const targetJob = newlyAssigned ?? updated.find((job) => job.id === jobId);
          const alertJobId = targetJob?.id ?? jobId ?? '';
          const summary = targetJob
            ? `${targetJob.vehicle.label} · ${targetJob.serviceType}`
            : undefined;
          if (alertJobId) {
            setIncomingAlert({ kind: 'assigned', jobId: alertJobId, summary });
          }
          if (soundEnabledRef.current) {
            void playIncomingJobAlert({
              title: c('mechanic.new_call_assigned_title'),
              body: summary || c('mechanic.assigned_jobs'),
              jobId: alertJobId || undefined,
            });
          }
        }
        if (open && jobId && updated.some((job) => job.id === jobId)) {
          setTab('assigned');
          setDetail(jobId);
          setConfirm(null);
          if (kind === 'message') setAutoOpenChatJobId(jobId);
        }
      })
      .catch(() => undefined);
  });

  useEffect(() => {
    if (!profile?.isOnline) return;
    void preloadIncomingJobAlert();
    let active = true;
    const poll = () => {
      if (!active || AppState.currentState === 'background') return;
      void Promise.all([api('/service-requests/available'), api('/service-requests/assigned/me')])
        .then(([avail, assigned]) => {
          if (!active) return;
          const nextAvailable = readList(avail, isAvailableJob);
          const nextAssigned = readList(assigned, isJob);
          const knownAvail = knownAvailableIdsRef.current ?? new Set<string>();
          const newlyAvailable = nextAvailable.find((job) => !knownAvail.has(job.id));
          for (const job of nextAvailable) knownAvail.add(job.id);
          knownAvailableIdsRef.current = knownAvail;

          const knownAssig = knownAssignedIdsRef.current ?? new Set<string>();
          const newlyAssigned = nextAssigned.find(
            (job) => job.status === 'assigned' && !knownAssig.has(job.id),
          );
          for (const job of nextAssigned) knownAssig.add(job.id);
          knownAssignedIdsRef.current = knownAssig;

          setAvailableJobs(nextAvailable);
          setAssignedJobs(nextAssigned);

          if (newlyAssigned) {
            const summary = `${newlyAssigned.vehicle.label} · ${newlyAssigned.serviceType}`;
            setIncomingAlert({ kind: 'assigned', jobId: newlyAssigned.id, summary });
            if (soundEnabledRef.current) {
              void playIncomingJobAlert({
                title: c('mechanic.new_call_assigned_title'),
                body: summary,
                jobId: newlyAssigned.id,
              });
            }
          } else if (newlyAvailable) {
            const summary = `${newlyAvailable.vehicle.label} · ${newlyAvailable.serviceType}`;
            setIncomingAlert({ kind: 'available', jobId: newlyAvailable.id, summary });
            if (soundEnabledRef.current) {
              void playIncomingJobAlert({
                title: c('mechanic.new_call_alert_title'),
                body: summary,
                jobId: newlyAvailable.id,
              });
            }
          }
        })
        .catch((e) => {
          // The server refuses these once staff reject or suspend the account.
          if (!active || !(e instanceof ApiError) || e.status < 400 || e.status >= 500) return;
          void loadAll().catch(() => undefined);
        });
    };
    const timer = setInterval(poll, 5_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [api, profile?.isOnline]);

  useEffect(() => {
    // Staff can decide while the app is open, so pick up the result without a manual refresh.
    const reload = () => void loadAll().catch(() => undefined);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') reload();
    });
    const timer =
      profile?.verification === 'pending'
        ? setInterval(() => {
            if (AppState.currentState !== 'background') reload();
          }, 20_000)
        : null;
    return () => {
      subscription.remove();
      if (timer) clearInterval(timer);
    };
  }, [api, profile?.verification]);

  useEffect(() => {
    if (profile?.isOnline !== false || !bgRunning) return;
    void stopMechanicBackgroundLocation()
      .then(() => setBgRunning(false))
      .catch(() => undefined);
  }, [bgRunning, profile?.isOnline]);

  useEffect(() => {
    if (!profile?.isOnline || !livePosition) return;
    const activeAssigned = assignedJobs.filter((job) =>
      ['assigned', 'en_route', 'arrived', 'in_progress'].includes(job.status),
    );
    for (const activeJob of activeAssigned) {
      emitMechanicLocation(activeJob.id, livePosition.latitude, livePosition.longitude);
    }

    if (isLocationSyncDue(livePosition)) {
      recordLocationSync(livePosition);
      void api(
        '/mechanics/me/location',
        { latitude: livePosition.latitude, longitude: livePosition.longitude },
        'PUT',
      ).catch((e) => {
        if (!(e instanceof ApiError) || e.status !== 400) markLocationSyncFailed();
      });
    }
  }, [api, assignedJobs, emitMechanicLocation, livePosition, profile?.isOnline]);

  const hasLivePosition = livePosition !== null;
  useEffect(() => {
    // A phone that is not moving reports no new positions, so check in with a fresh reading.
    if (!profile?.isOnline || !hasLivePosition) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'background' || !isLocationHeartbeatDue()) return;
      void publishCurrentMechanicLocation(api).catch(() => undefined);
    }, 30_000);
    return () => clearInterval(timer);
  }, [api, hasLivePosition, profile?.isOnline]);

  const trackingNotification = {
    userId,
    title: c('mechanic.bg_notification_title'),
    body: c('mechanic.bg_notification_body'),
  };

  useEffect(() => {
    if (!profile?.isOnline) return;
    let active = true;
    void resumeMechanicBackgroundLocation(trackingNotification).then((started) => {
      if (!started) return;
      if (active) setBgRunning(true);
      // The mechanic went offline or signed out while sharing was starting.
      else void stopMechanicBackgroundLocation();
    });
    return () => {
      active = false;
    };
  }, [profile?.isOnline, userId]);

  async function startBackgroundLocation() {
    const result = await startMechanicBackgroundLocation(trackingNotification);
    if (result.started) setBgRunning(true);
    else if (result.reason === 'permission_denied') setLocationNotice('bg_denied');
    else if (result.reason === 'unsupported') setLocationNotice('bg_unsupported');
    else setLocationNotice('failed');
    return result.started;
  }

  async function goOnline() {
    const updated = await api('/mechanics/me/availability', { isOnline: true }, 'PATCH');
    if (!isMechanicProfile(updated)) throw new Error('Invalid server response');
    setProfile(updated);
    let notice: typeof locationNotice = 'updated';
    try {
      await publishCurrentMechanicLocation(api);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) throw e;
      notice = 'failed';
    }
    setLocationNotice(notice);
    // One failed reading must not leave the mechanic without background updates.
    if (isBackgroundLocationSupported()) {
      const started = await startBackgroundLocation();
      if (!started && notice === 'failed') setLocationNotice('failed');
    }
    await loadAll();
  }

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(false);
    setConflict(false);
    setLocationNotice(null);
    try {
      await work();
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  }

  const parsedServices = parseServiceTypes(servicesText);
  const canSaveProfile =
    displayName.trim().length > 0 &&
    displayName.trim().length <= 100 &&
    bio.trim().length <= 500 &&
    parsedServices.length >= 1 &&
    parsedServices.length <= 10;

  const stepLabels: [string, string, string, string, string] = [
    c('ui.step_assigned'),
    c('ui.step_en_route'),
    c('ui.step_arrived'),
    c('ui.step_working'),
    c('ui.step_done'),
  ];

  const activeAssignedCount = assignedJobs.filter((job) => !isHistoryJob(job)).length;
  const isVerified =
    !profile?.verification || ['legacy', 'verified'].includes(profile.verification);

  return (
    <Screen
      header={header}
      pageKey={tab}
      footer={
        <BottomNav
          items={[
            {
              key: 'available',
              icon: 'call' as const,
              title: c('mechanic.available_jobs'),
              label: c('nav.available'),
              active: tab === 'available',
              badgeCount: availableJobs.length,
              onPress: () => setTab('available'),
            },
            {
              key: 'assigned',
              icon: 'construct' as const,
              title: c('mechanic.assigned_jobs'),
              label: c('nav.assigned'),
              active: tab === 'assigned',
              badgeCount: activeAssignedCount,
              onPress: () => setTab('assigned'),
            },
            {
              key: 'profile',
              icon: 'person' as const,
              title: c('mechanic.profile_and_status'),
              label: c('nav.status'),
              active: tab === 'profile',
              onPress: () => setTab('profile'),
            },
            {
              key: 'history',
              icon: 'time' as const,
              title: c('history.tab'),
              label: c('nav.history'),
              active: tab === 'history',
              onPress: () => setTab('history'),
            },
            ...(walletSandbox
              ? [
                  {
                    key: 'wallet',
                    icon: 'wallet' as const,
                    title: c('settlement.wallet'),
                    label: c('nav.wallet'),
                    active: tab === 'wallet',
                    onPress: () => setTab('wallet'),
                  },
                ]
              : []),
          ]}
        />
      }
    >
      {messageAlertJobId && (
        <View accessibilityRole="alert" style={mechStyles.messageBanner}>
          <Icon name="chatbubble-ellipses" color={palette.infoText} />
          <Text style={mechStyles.messageBannerText}>{c('engagement.new_message_banner')}</Text>
          <View style={mechStyles.messageBannerActions}>
            <Button
              title={c('engagement.open_new_message')}
              variant="accent"
              size="sm"
              onPress={() => {
                const targetId = messageAlertJobId;
                setMessageAlertJobId(null);
                setTab('assigned');
                setDetail(targetId);
                setAutoOpenChatJobId(targetId);
              }}
            />
            <Button
              title={c('ui.dismiss')}
              variant="ghost"
              size="sm"
              onPress={() => setMessageAlertJobId(null)}
            />
          </View>
        </View>
      )}

      {(loading || busy) && (
        <Text accessibilityLiveRegion="polite" style={styles.mutedText}>
          {c('mechanic.loading')}
        </Text>
      )}

      {incomingAlert && (
        <View accessibilityRole="alert" style={mechStyles.callBanner}>
          <View style={mechStyles.callBadge}>
            <Text style={mechStyles.callBadgeText}>
              {c(
                incomingAlert.kind === 'assigned'
                  ? 'mechanic.new_call_assigned_title'
                  : 'mechanic.new_call_alert_title',
              )}
            </Text>
          </View>
          {incomingAlert.summary && (
            <Text style={mechStyles.callSummary}>{incomingAlert.summary}</Text>
          )}
          <View style={mechStyles.callActions}>
            <Button
              title={
                incomingAlert.kind === 'assigned'
                  ? c('mechanic.view_details')
                  : c('mechanic.available_jobs')
              }
              variant="accent"
              size="sm"
              style={mechStyles.flexBtn}
              onPress={() => {
                stopIncomingJobAlert();
                if (incomingAlert.kind === 'assigned') {
                  setTab('assigned');
                  setDetail(incomingAlert.jobId);
                } else {
                  setTab('available');
                }
                setIncomingAlert(null);
              }}
            />
            <Button
              title={c('mechanic.dismiss_alert')}
              variant="secondary"
              size="sm"
              style={mechStyles.flexBtn}
              onPress={() => {
                stopIncomingJobAlert();
                setIncomingAlert(null);
              }}
            />
          </View>
        </View>
      )}

      {error && <Notice>{c('mechanic.unable_to_save_or_load')}</Notice>}
      {conflict && <Notice>{c('mechanic.job_already_taken')}</Notice>}

      {walletSandbox && tab === 'wallet' && <Wallet api={api} />}

      {tab === 'profile' && (
        <>
          <SectionTitle
            title={c('mechanic.profile_heading')}
            right={
              <Button
                title={c('mechanic.refresh')}
                variant="ghost"
                icon="refresh"
                size="sm"
                disabled={busy}
                onPress={() => void run(() => loadAll())}
              />
            }
          />
          {!loading && !profile && <Notice>{c('mechanic.create_profile_first')}</Notice>}

          {profile && (
            <Card style={profile.isOnline ? mechStyles.onlineHeroCard : undefined}>
              <View style={styles.rowBetween}>
                <View style={mechStyles.statusRow}>
                  <View
                    style={[
                      mechStyles.statusPulseDot,
                      profile.isOnline ? mechStyles.dotOnline : mechStyles.dotOffline,
                    ]}
                  />
                  <Text style={[styles.cardTitle, profile.isOnline && mechStyles.onlineHeroText]}>
                    {profile.isOnline ? c('mechanic.status_online') : c('mechanic.status_offline')}
                  </Text>
                </View>
              </View>
              {profile.verification === 'pending' && (
                <Text style={profile.isOnline ? mechStyles.onlineMutedText : styles.mutedText}>
                  {c('mechanic.verification_pending')}
                </Text>
              )}
              {profile.verification === 'rejected' && (
                <Notice>{c('mechanic.verification_rejected')}</Notice>
              )}
              {profile.verification === 'suspended' && (
                <Notice>{c('mechanic.verification_blocked')}</Notice>
              )}
              {isVerified && !profile.isOnline && (
                <Text style={styles.mutedText}>{c('mechanic.location_sharing_notice')}</Text>
              )}
              {isVerified && (
                <Button
                  title={profile.isOnline ? c('mechanic.go_offline') : c('mechanic.go_online')}
                  variant={profile.isOnline ? 'dangerOutline' : 'accent'}
                  disabled={busy}
                  onPress={() =>
                    void run(async () => {
                      if (!profile.isOnline) {
                        await goOnline();
                        return;
                      }
                      await stopMechanicBackgroundLocation();
                      setBgRunning(false);
                      const updated = await api(
                        '/mechanics/me/availability',
                        { isOnline: false },
                        'PATCH',
                      );
                      if (!isMechanicProfile(updated)) throw new Error('Invalid server response');
                      setProfile(updated);
                      setAvailableJobs([]);
                      await loadAll();
                    })
                  }
                />
              )}
              {profile.isOnline && (
                <>
                  <View style={mechStyles.actionPair}>
                    <Button
                      title={c('mechanic.update_location_now')}
                      variant="secondary"
                      size="sm"
                      style={mechStyles.flexBtn}
                      disabled={busy}
                      onPress={() =>
                        void run(async () => {
                          try {
                            const updated = await publishCurrentMechanicLocation(api);
                            setProfile((prev) =>
                              prev
                                ? { ...prev, locationUpdatedAt: updated.locationUpdatedAt }
                                : prev,
                            );
                            setLocationNotice('updated');
                          } catch (e) {
                            if (e instanceof ApiError && e.status === 401) throw e;
                            setLocationNotice('failed');
                          }
                        })
                      }
                    />
                    <Button
                      title={
                        bgRunning
                          ? c('mechanic.stop_background_tracking')
                          : c('mechanic.start_background_tracking')
                      }
                      variant="secondary"
                      size="sm"
                      style={mechStyles.flexBtn}
                      disabled={busy}
                      onPress={() =>
                        void run(async () => {
                          if (bgRunning) {
                            await pauseMechanicBackgroundLocation();
                            setBgRunning(false);
                          } else {
                            await startBackgroundLocation();
                          }
                        })
                      }
                    />
                  </View>
                  {bgRunning && (
                    <Text style={mechStyles.onlineMutedText}>
                      {c('mechanic.background_tracking_active')}
                    </Text>
                  )}
                  {livePosition && (
                    <MapProvider
                      center={livePosition}
                      pins={[
                        {
                          id: 'mechanic-self',
                          coordinate: livePosition,
                          title: c('map.your_live_position'),
                          kind: 'mechanic',
                        },
                      ]}
                      title={c('mechanic.live_location_map_title')}
                      attribution={c('map.free_attribution')}
                      googleMapsLabel={c('map.open_google_maps')}
                      liveStatus={c('map.live_tracking_active')}
                      height={220}
                    />
                  )}
                </>
              )}
              {locationNotice === 'updated' && (
                <Text style={profile.isOnline ? mechStyles.onlineMutedText : styles.bodyText}>
                  {c('mechanic.location_updated')}
                </Text>
              )}
              {locationNotice === 'failed' && (
                <Notice>{c('mechanic.location_update_failed')}</Notice>
              )}
              {locationNotice === 'bg_denied' && (
                <Notice>{c('mechanic.background_tracking_denied')}</Notice>
              )}
              {locationNotice === 'bg_unsupported' && (
                <Notice>{c('mechanic.background_tracking_unsupported')}</Notice>
              )}
            </Card>
          )}

          {profile && (
            <Card>
              <Text style={styles.cardTitle}>
                {soundEnabled ? c('mechanic.sound_alert_on') : c('mechanic.sound_alert_off')}
              </Text>
              <View style={mechStyles.actionPair}>
                <Button
                  title={
                    soundEnabled ? c('mechanic.mute_alert_sound') : c('mechanic.unmute_alert_sound')
                  }
                  variant="secondary"
                  size="sm"
                  style={mechStyles.flexBtn}
                  onPress={() => {
                    setSoundEnabled((prev) => {
                      if (prev) stopIncomingJobAlert();
                      return !prev;
                    });
                  }}
                />
                <Button
                  title={c('mechanic.test_alert_sound')}
                  variant="accent"
                  size="sm"
                  style={mechStyles.flexBtn}
                  onPress={() =>
                    void playIncomingJobAlert({
                      title: c('mechanic.new_call_alert_title'),
                      body: c('mechanic.sound_alert_on'),
                    })
                  }
                />
              </View>
              <Button
                title={c('mechanic.stop_alert_sound')}
                variant="secondary"
                size="sm"
                onPress={() => stopIncomingJobAlert()}
              />
              <Text style={styles.mutedText}>{c('mechanic.alert_volume_hint')}</Text>
            </Card>
          )}

          <Card>
            <Field
              label={c('mechanic.display_name')}
              value={displayName}
              onChangeText={setDisplayName}
              maxLength={100}
            />
            <Field
              label={c('onboarding.workshop_address')}
              value={workshopAddress}
              onChangeText={setWorkshopAddress}
              maxLength={240}
            />
            <Field
              label={c('onboarding.national_id')}
              value={nationalId}
              onChangeText={setNationalId}
              maxLength={60}
            />
            <Field
              label={c('onboarding.experience_years')}
              value={experienceYears}
              onChangeText={(val) => setExperienceYears(val.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              maxLength={2}
            />
            <Field
              label={c('mechanic.bio')}
              value={bio}
              onChangeText={setBio}
              maxLength={500}
              multiline
            />
            <Field
              label={c('mechanic.services')}
              value={servicesText}
              onChangeText={setServicesText}
            />
            <Button
              title={c(
                profile?.verification === 'rejected'
                  ? 'mechanic.send_again'
                  : 'mechanic.save_profile',
              )}
              variant="primary"
              disabled={busy || !canSaveProfile}
              onPress={() =>
                void run(async () => {
                  const body: {
                    displayName: string;
                    bio?: string;
                    serviceTypes: string[];
                    workshopAddress?: string;
                    nationalId?: string;
                    experienceYears?: number;
                  } = {
                    displayName: displayName.trim(),
                    serviceTypes: parsedServices,
                  };
                  if (bio.trim().length > 0) body.bio = bio.trim();
                  if (workshopAddress.trim().length > 0) {
                    body.workshopAddress = workshopAddress.trim();
                  }
                  if (nationalId.trim().length > 0) body.nationalId = nationalId.trim();
                  const parsedExp = Number.parseInt(experienceYears.trim(), 10);
                  if (Number.isInteger(parsedExp) && parsedExp >= 0 && parsedExp <= 60) {
                    body.experienceYears = parsedExp;
                  }
                  const saved = await api('/mechanics/me/profile', body, 'PUT');
                  if (!isMechanicProfile(saved)) throw new Error('Invalid server response');
                  setProfile(saved);
                  syncProfileForm(saved);
                  await loadAll();
                })
              }
            />
          </Card>
        </>
      )}

      {tab === 'available' && (
        <>
          {profile?.verification === 'pending' && (
            <Card style={mechStyles.pendingReviewCard}>
              <Text style={mechStyles.pendingReviewTitle}>
                {c('mechanic.verification_review_title')}
              </Text>
              <Text style={styles.bodyText}>{c('mechanic.verification_review_body')}</Text>
              <Text style={styles.mutedText}>
                {profile.displayName}
                {profile.workshopAddress ? ` · ${profile.workshopAddress}` : ''}
              </Text>
              <Button
                title={c('mechanic.check_approval')}
                variant="secondary"
                size="sm"
                disabled={busy}
                onPress={() => void run(() => loadAll())}
              />
            </Card>
          )}
          {profile?.verification === 'rejected' && (
            <Card>
              <Notice>{c('mechanic.verification_rejected')}</Notice>
              <Button
                title={c('mechanic.fix_details')}
                variant="secondary"
                size="sm"
                onPress={() => setTab('profile')}
              />
            </Card>
          )}
          {profile?.verification === 'suspended' && (
            <Notice>{c('mechanic.verification_blocked')}</Notice>
          )}
          <SectionTitle
            title={c('mechanic.available_jobs')}
            right={
              <Button
                title={c('mechanic.refresh')}
                variant="ghost"
                icon="refresh"
                size="sm"
                disabled={busy}
                onPress={() => void run(() => loadAll())}
              />
            }
          />
          {!loading && !profile && <Notice>{c('mechanic.create_profile_first')}</Notice>}
          {!loading && profile && isVerified && !error && !profile.isOnline && (
            <Card>
              <Text style={styles.mutedText}>{c('mechanic.go_online_to_browse')}</Text>
              <Text style={styles.mutedText}>{c('mechanic.location_sharing_notice')}</Text>
              {isVerified && (
                <Button
                  title={c('mechanic.go_online')}
                  variant="accent"
                  disabled={busy}
                  onPress={() => void run(goOnline)}
                />
              )}
            </Card>
          )}
          {!loading && profile?.isOnline && !error && !availableJobs.length && (
            <Card>
              <Text style={styles.mutedText}>{c('mechanic.no_available_jobs')}</Text>
            </Card>
          )}
          {profile?.isOnline &&
            availableJobs.map((j) => (
              <Card key={j.id} style={mechStyles.offerCard}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.cardTitle, mechStyles.flexTitle]}>
                    {j.vehicle.label} ({vehicleTypeLabel(j.vehicle.type)}) ·{' '}
                    {issueLabel(j.serviceType)}
                  </Text>
                </View>
                {j.distanceMeters !== undefined && (
                  <View style={mechStyles.metaRow}>
                    <Text style={mechStyles.metaChip}>
                      {j.distanceMeters === null
                        ? c('mechanic.distance_unknown')
                        : `${c('mechanic.distance_about')} ${formatDistanceLabel(j.distanceMeters)}`}
                    </Text>
                  </View>
                )}
                <Text style={styles.bodyText}>{j.description}</Text>
                <Button
                  title={c('mechanic.accept_job')}
                  variant="accent"
                  disabled={busy}
                  onPress={() =>
                    void run(async () => {
                      try {
                        const accepted = await api(
                          '/service-requests/' + encodeURIComponent(j.id) + '/accept',
                          {},
                        );
                        if (!isJob(accepted)) throw new Error('Invalid server response');
                        if (knownAssignedIdsRef.current) {
                          knownAssignedIdsRef.current.add(accepted.id);
                        }
                        stopIncomingJobAlert();
                        setIncomingAlert(null);
                        setDetail(accepted.id);
                        setTab('assigned');
                        await loadAll();
                      } catch (e) {
                        if (e instanceof ApiError && e.status === 409) {
                          setConflict(true);
                          await loadAll();
                          return;
                        }
                        throw e;
                      }
                    })
                  }
                />
              </Card>
            ))}
        </>
      )}

      {(tab === 'assigned' || tab === 'history') && (
        <>
          <SectionTitle
            title={c(tab === 'history' ? 'history.heading' : 'mechanic.assigned_jobs')}
            right={
              <Button
                title={c('mechanic.refresh')}
                variant="ghost"
                icon="refresh"
                size="sm"
                disabled={busy}
                onPress={() => void run(() => loadAll())}
              />
            }
          />
          {(() => {
            const visibleJobs =
              tab === 'history' ? assignedJobs.filter(isHistoryJob) : assignedJobs;
            return (
              <>
                {tab === 'history' && !loading && !error && visibleJobs.length > 0 && (
                  <Card style={mechStyles.summaryHero}>
                    <Text style={mechStyles.summaryHeroText}>
                      {c('history.summary_prefix')} {visibleJobs.length}
                    </Text>
                  </Card>
                )}
                {!loading && !error && !visibleJobs.length && (
                  <Card>
                    <Text style={styles.mutedText}>
                      {c(tab === 'history' ? 'history.empty' : 'mechanic.no_assigned_jobs')}
                    </Text>
                  </Card>
                )}
                {visibleJobs.map((j) => {
                  const nextAction = NEXT_ACTION_BY_STATUS[j.status];
                  const timestamp = formatJobTimestamp(j);
                  return (
                    <Card key={j.id}>
                      <View style={styles.rowBetween}>
                        <Text style={[styles.cardTitle, mechStyles.flexTitle]}>
                          {j.vehicle.label} · {issueLabel(j.serviceType)}
                        </Text>
                        <StatusBadge status={j.status} label={c(`status.${j.status}`)} />
                      </View>
                      {['assigned', 'en_route', 'arrived', 'in_progress', 'completed'].includes(
                        j.status,
                      ) && <JobProgressStepper status={j.status} labels={stepLabels} />}
                      {timestamp && (
                        <Text style={styles.mutedText}>
                          {c('history.date_label')}: {timestamp}
                        </Text>
                      )}
                      <Button
                        title={c('mechanic.view_details')}
                        variant={detail === j.id ? 'secondary' : 'primary'}
                        size="sm"
                        onPress={() => setDetail(detail === j.id ? null : j.id)}
                      />
                      {detail === j.id && (
                        <View style={mechStyles.detailsSection}>
                          <Text style={styles.bodyText}>{j.description}</Text>
                          <View style={mechStyles.metaRow}>
                            <Text style={mechStyles.metaChip}>
                              {j.latitude.toFixed(5)}, {j.longitude.toFixed(5)}
                            </Text>
                            {j.vehicle.registrationNumber && (
                              <Text style={mechStyles.metaChip}>
                                {j.vehicle.registrationNumber}
                              </Text>
                            )}
                          </View>
                          <JobConversation
                            key={j.id}
                            job={j}
                            api={api}
                            userId={userId}
                            autoOpen={autoOpenChatJobId === j.id}
                          />
                          {j.priced && (
                            <JobPricing
                              job={j}
                              api={api}
                              role="mechanic"
                              onStart={
                                nextAction === 'start_service' && !busy
                                  ? () => setConfirm({ id: j.id, action: 'start_service' })
                                  : undefined
                              }
                            />
                          )}
                          <MapProvider
                            center={{ latitude: j.latitude, longitude: j.longitude }}
                            pins={[
                              {
                                id: j.id,
                                coordinate: { latitude: j.latitude, longitude: j.longitude },
                                title: c('mechanic.pickup_pin_title'),
                                description: j.vehicle.label,
                                kind: 'pickup',
                              },
                              ...(livePosition
                                ? [
                                    {
                                      id: 'mechanic-live',
                                      coordinate: livePosition,
                                      title: c('map.your_live_position'),
                                      kind: 'mechanic' as const,
                                    },
                                  ]
                                : []),
                            ]}
                            route={
                              livePosition
                                ? {
                                    from: livePosition,
                                    to: { latitude: j.latitude, longitude: j.longitude },
                                  }
                                : undefined
                            }
                            title={c('mechanic.pickup_map_title')}
                            attribution={c('mechanic.pickup_map_attribution')}
                            googleMapsTarget={{ latitude: j.latitude, longitude: j.longitude }}
                            googleMapsOrigin={livePosition ?? undefined}
                            googleMapsMode="directions"
                            googleMapsLabel={c('map.navigate_google_maps')}
                            liveStatus={
                              livePosition
                                ? `${c('map.live_tracking_active')} · ${formatDistanceLabel(
                                    distanceMetersBetween(livePosition, {
                                      latitude: j.latitude,
                                      longitude: j.longitude,
                                    }),
                                  )}`
                                : undefined
                            }
                          />
                          {nextAction && !(j.priced && nextAction === 'start_service') && (
                            <Button
                              disabled={busy}
                              variant="primary"
                              title={c(`mechanic.action_${nextAction}`)}
                              onPress={() => setConfirm({ id: j.id, action: nextAction })}
                            />
                          )}
                        </View>
                      )}
                    </Card>
                  );
                })}
              </>
            );
          })()}
          <ConfirmModal
            visible={Boolean(confirm)}
            title={c('mechanic.confirm_action')}
            detail={confirm ? c(`mechanic.action_${confirm.action}`) : undefined}
            confirmLabel={c('mechanic.confirm')}
            cancelLabel={c('mechanic.go_back')}
            confirmVariant="primary"
            disabled={busy}
            onConfirm={() => {
              if (!confirm) return;
              const pending = confirm;
              void run(async () => {
                await api('/service-requests/' + encodeURIComponent(pending.id) + '/transitions', {
                  action: pending.action,
                });
                setConfirm(null);
                await loadAll();
              });
            }}
            onCancel={() => setConfirm(null)}
          />
        </>
      )}
    </Screen>
  );
}

const mechStyles = StyleSheet.create({
  callBanner: {
    padding: 16,
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.warning,
    backgroundColor: palette.warningSoft,
  },
  callBadge: {
    alignSelf: 'flex-start',
    backgroundColor: palette.warning,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  callBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  callSummary: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.warningText,
  },
  callActions: {
    flexDirection: 'row',
    gap: 10,
  },
  onlineHeroCard: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  onlineHeroText: {
    color: '#FFFFFF',
  },
  onlineMutedText: {
    fontSize: 13,
    color: '#D1FAE5',
    lineHeight: 18,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusPulseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  dotOnline: {
    backgroundColor: '#34D399',
  },
  dotOffline: {
    backgroundColor: palette.textMuted,
  },
  actionPair: {
    flexDirection: 'row',
    gap: 10,
  },
  flexBtn: {
    flex: 1,
  },
  flexTitle: {
    flex: 1,
  },
  offerCard: {
    borderLeftWidth: 4,
    borderLeftColor: palette.accent,
  },
  summaryHero: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
    paddingVertical: 14,
  },
  summaryHeroText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  detailsSection: {
    gap: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: palette.border,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaChip: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.textSecondary,
    backgroundColor: palette.surfaceMuted,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pendingReviewCard: {
    backgroundColor: palette.warningSoft,
    borderColor: palette.warningBorder,
    gap: 8,
  },
  pendingReviewTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: palette.warningText,
  },
  messageBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: palette.infoSoft,
    borderWidth: 1,
    borderColor: palette.infoBorder,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  messageBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: palette.infoText,
  },
  messageBannerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
