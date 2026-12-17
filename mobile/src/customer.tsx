import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import {
  ApiError,
  formatJobTimestamp,
  isHistoryJob,
  isJob,
  isNearbyMechanic,
  isVehicle,
  readList,
} from './api';
import type { Job, NearbyMechanic, Vehicle, createApi } from './api';
import { useLiveLocation } from './live-location';
import { distanceMetersBetween } from './map/google-maps';
import { MapProvider } from './map/map-provider';
import { JobConversation, JobReview } from './job-engagement';
import { JobPricing } from './settlement';
import { useJobUpdate, useMechanicLiveLocation } from './job-updates';
import {
  BottomNav,
  Button,
  Card,
  ConfirmModal,
  Field,
  JobProgressStepper,
  Notice,
  SectionTitle,
  SelectChip,
  StatusBadge,
  palette,
  styles,
  useCopy,
} from './ui';

const NEARBY_RADIUS_METERS = 50_000;
const types = ['car', 'motorcycle', 'cng', 'truck', 'other'] as const;
const QUICK_ISSUES = [
  { value: 'flat_tire', key: 'ui.issue_flat_tire' },
  { value: 'battery', key: 'ui.issue_battery' },
  { value: 'engine_start', key: 'ui.issue_engine' },
  { value: 'brake_issue', key: 'ui.issue_brake' },
  { value: 'towing', key: 'ui.issue_towing' },
] as const;

function CustomerActiveJobMap({ job }: { job: Job }) {
  const c = useCopy();
  const socketLocation = useMechanicLiveLocation(job.id);
  const pickup = { latitude: job.latitude, longitude: job.longitude };
  const mechanicCoord =
    socketLocation ??
    (typeof job.mechanic?.latitude === 'number' && typeof job.mechanic?.longitude === 'number'
      ? { latitude: job.mechanic.latitude, longitude: job.mechanic.longitude }
      : null);
  const isActive = ['assigned', 'en_route', 'arrived', 'in_progress'].includes(job.status);
  const distanceMeters = mechanicCoord ? distanceMetersBetween(mechanicCoord, pickup) : null;
  const distanceLabel =
    distanceMeters === null
      ? undefined
      : distanceMeters >= 1000
        ? `${(distanceMeters / 1000).toFixed(1)} ${c('customer.distance_km')}`
        : `${distanceMeters} ${c('customer.distance_meters')}`;

  return (
    <MapProvider
      center={pickup}
      pins={[
        {
          id: `${job.id}-pickup`,
          coordinate: pickup,
          title: c('map.pickup_preview_title'),
          description: job.vehicle.label,
          kind: 'pickup',
        },
        ...(isActive && mechanicCoord && job.mechanic
          ? [
              {
                id: `${job.id}-mechanic`,
                coordinate: mechanicCoord,
                title: job.mechanic.displayName,
                description: c('map.mechanic_pin_title'),
                kind: 'mechanic' as const,
              },
            ]
          : []),
      ]}
      route={isActive && mechanicCoord ? { from: mechanicCoord, to: pickup } : undefined}
      title={c(
        isActive && mechanicCoord ? 'map.mechanic_live_location' : 'map.pickup_preview_title',
      )}
      attribution={c('map.free_attribution')}
      googleMapsTarget={pickup}
      googleMapsMode="view"
      googleMapsLabel={c('map.open_google_maps')}
      liveStatus={
        isActive && distanceLabel
          ? `${c('map.live_tracking_active')} · ${distanceLabel}`
          : undefined
      }
      height={240}
    />
  );
}

export function Customer({
  api,
  expired,
  userId,
}: {
  api: ReturnType<typeof createApi>;
  expired: () => void;
  userId?: string;
}) {
  const c = useCopy();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [nearby, setNearby] = useState<NearbyMechanic[] | null>(null);
  const [nearbyPoint, setNearbyPoint] = useState<{ latitude: number; longitude: number } | null>(
    null,
  );
  const [tab, setTab] = useState<'jobs' | 'history' | 'nearby' | 'vehicle' | 'request'>('jobs');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [label, setLabel] = useState('');
  const [type, setType] = useState('car');
  const [vehicleId, setVehicleId] = useState('');
  const [service, setService] = useState('');
  const [description, setDescription] = useState('');
  const [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationError, setLocationError] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [autoOpenChatJobId, setAutoOpenChatJobId] = useState<string | null>(null);
  const [messageAlertJobId, setMessageAlertJobId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; action: string } | null>(null);
  const locationAttempt = useRef(0);
  const { coordinate: liveNearbyCoord } = useLiveLocation(tab === 'nearby' && Boolean(nearbyPoint));
  const displayedNearbyPoint = liveNearbyCoord ?? nearbyPoint;
  const validText = (value: string, max: number) =>
    value.trim().length > 0 && value.trim().length <= max;
  const changeTab = (next: typeof tab) => {
    locationAttempt.current += 1;
    setPoint(null);
    setNearbyPoint(null);
    setNearby(null);
    setLocationError(false);
    setConfirm(null);
    setTab(next);
  };
  const handleError = (e: unknown) => {
    if (e instanceof ApiError && e.status === 401) expired();
    else setError(true);
  };
  const applyVehicles = (list: Vehicle[]) => {
    setVehicles(list);
    setVehicleId((current) => (list.some((v) => v.id === current) ? current : (list[0]?.id ?? '')));
  };
  const refresh = async () => {
    const [v, j] = await Promise.all([api('/vehicles'), api('/service-requests/mine')]);
    applyVehicles(readList(v, isVehicle));
    setJobs(readList(j, isJob));
  };
  useEffect(() => {
    let active = true;
    Promise.all([api('/vehicles'), api('/service-requests/mine')])
      .then(([v, j]) => {
        if (active) {
          applyVehicles(readList(v, isVehicle));
          setJobs(readList(j, isJob));
        }
      })
      .catch((e) => {
        if (active) handleError(e);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      locationAttempt.current += 1;
    };
  }, [api]);
  const updateAttempt = useRef(0);
  useEffect(
    () => () => {
      updateAttempt.current += 1;
    },
    [api],
  );
  useJobUpdate(({ jobId, open, kind }) => {
    const current = ++updateAttempt.current;
    if (kind === 'message' && jobId) {
      setMessageAlertJobId(jobId);
    }
    void api('/service-requests/mine')
      .then((result) => {
        if (current !== updateAttempt.current) return;
        const updated = readList(result, isJob);
        setJobs(updated);
        if (open && jobId && updated.some((job) => job.id === jobId)) {
          changeTab('jobs');
          setDetail(jobId);
          if (kind === 'message') setAutoOpenChatJobId(jobId);
        }
      })
      .catch(() => undefined);
  });
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      await work();
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  }
  async function locate() {
    const attempt = ++locationAttempt.current;
    setPoint(null);
    setLocationError(false);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (attempt !== locationAttempt.current) return;
      if (!permission.granted) throw new Error('Permission denied');
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (attempt !== locationAttempt.current) return;
      const { latitude, longitude } = location.coords;
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        Math.abs(latitude) > 90 ||
        Math.abs(longitude) > 180
      )
        throw new Error('Invalid location');
      setPoint({ latitude, longitude });
    } catch {
      if (attempt === locationAttempt.current) setLocationError(true);
    }
  }
  async function searchNearby() {
    const attempt = ++locationAttempt.current;
    setNearbyPoint(null);
    setLocationError(false);
    let coords: { latitude: number; longitude: number };
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (attempt !== locationAttempt.current) return;
      if (!permission.granted) throw new Error('Permission denied');
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (attempt !== locationAttempt.current) return;
      const { latitude, longitude } = location.coords;
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        Math.abs(latitude) > 90 ||
        Math.abs(longitude) > 180
      )
        throw new Error('Invalid location');
      coords = { latitude, longitude };
    } catch {
      if (attempt === locationAttempt.current) setLocationError(true);
      return;
    }
    const query =
      '/mechanics/nearby?latitude=' +
      encodeURIComponent(String(coords.latitude)) +
      '&longitude=' +
      encodeURIComponent(String(coords.longitude)) +
      '&radiusMeters=' +
      String(NEARBY_RADIUS_METERS);
    const results = await api(query);
    if (attempt !== locationAttempt.current) return;
    setNearbyPoint(coords);
    setNearby(readList(results, isNearbyMechanic));
  }

  const stepLabels: [string, string, string, string, string] = [
    c('ui.step_assigned'),
    c('ui.step_en_route'),
    c('ui.step_arrived'),
    c('ui.step_working'),
    c('ui.step_done'),
  ];

  const activeJobCount = jobs.filter((job) => !isHistoryJob(job)).length;

  return (
    <>
      <BottomNav
        items={[
          {
            key: 'jobs',
            icon: '📋',
            title: c('customer.my_requests'),
            active: tab === 'jobs',
            badgeCount: activeJobCount,
            onPress: () => changeTab('jobs'),
          },
          {
            key: 'request',
            icon: '🆘',
            title: c('customer.request_help'),
            active: tab === 'request',
            onPress: () => changeTab('request'),
          },
          {
            key: 'nearby',
            icon: '📍',
            title: c('customer.nearby_mechanics'),
            active: tab === 'nearby',
            onPress: () => changeTab('nearby'),
          },
          {
            key: 'vehicle',
            icon: '🚗',
            title: c('customer.add_vehicle'),
            active: tab === 'vehicle',
            onPress: () => changeTab('vehicle'),
          },
          {
            key: 'history',
            icon: '🕒',
            title: c('history.tab'),
            active: tab === 'history',
            onPress: () => changeTab('history'),
          },
        ]}
      />

      {messageAlertJobId && (
        <View accessibilityRole="alert" style={customerStyles.messageBanner}>
          <Text style={customerStyles.messageBannerText}>
            💬 {c('engagement.new_message_banner')}
          </Text>
          <View style={customerStyles.messageBannerActions}>
            <Button
              title={c('engagement.open_new_message')}
              variant="accent"
              size="sm"
              onPress={() => {
                const targetId = messageAlertJobId;
                setMessageAlertJobId(null);
                changeTab('jobs');
                setDetail(targetId);
                setAutoOpenChatJobId(targetId);
              }}
            />
            <Button
              title="✕"
              variant="secondary"
              size="sm"
              onPress={() => setMessageAlertJobId(null)}
            />
          </View>
        </View>
      )}

      {(loading || busy) && (
        <View style={customerStyles.loadingPill}>
          <Text accessibilityLiveRegion="polite" style={customerStyles.loadingText}>
            {c('customer.loading')}
          </Text>
        </View>
      )}
      {error && <Notice>{c('customer.unable_to_save_or_load_check_your')}</Notice>}

      {tab === 'nearby' && (
        <>
          <SectionTitle
            title={c('customer.nearby_mechanics')}
            subtitle={c('customer.search_nearby_prompt')}
            right={
              <Button
                title={c('customer.refresh')}
                variant="secondary"
                size="sm"
                disabled={busy}
                onPress={() => void run(refresh)}
              />
            }
          />
          <Card>
            <Button
              title={c('customer.find_nearby_mechanics')}
              variant="accent"
              disabled={busy}
              onPress={() => void run(searchNearby)}
            />
            {locationError && (
              <Notice>
                {c('customer.location_unavailable_enable_location_permission_and_try')}
              </Notice>
            )}
            {displayedNearbyPoint && (
              <MapProvider
                center={displayedNearbyPoint}
                radiusMeters={NEARBY_RADIUS_METERS}
                pins={[
                  {
                    id: 'customer-location',
                    coordinate: displayedNearbyPoint,
                    title: c('customer.your_location_pin'),
                    kind: 'user',
                  },
                ]}
                title={c('customer.nearby_map_title')}
                attribution={c('customer.nearby_map_attribution')}
                googleMapsTarget={displayedNearbyPoint}
                googleMapsMode="view"
                googleMapsLabel={c('map.open_google_maps')}
                liveStatus={liveNearbyCoord ? c('map.live_tracking_active') : undefined}
              />
            )}
          </Card>
          {nearby && !nearby.length && (
            <Card>
              <Text style={styles.mutedText}>{c('customer.no_nearby_mechanics')}</Text>
            </Card>
          )}
          {nearby?.map((m) => (
            <Card key={m.userId}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>{m.displayName}</Text>
                <View style={customerStyles.distanceBadge}>
                  <Text style={customerStyles.distanceText}>
                    {m.distanceMeters >= 1000
                      ? `${(m.distanceMeters / 1000).toFixed(1)} ${c('customer.distance_km')}`
                      : `${m.distanceMeters} ${c('customer.distance_meters')}`}
                  </Text>
                </View>
              </View>
              {typeof m.averageRating === 'number' && typeof m.reviewCount === 'number' && (
                <Text style={customerStyles.ratingText}>
                  ★ {m.averageRating.toFixed(1)}/5 · {m.reviewCount} {c('engagement.rating_count')}
                </Text>
              )}
              {m.bio && <Text style={styles.bodyText}>{m.bio}</Text>}
              <View style={styles.chipRow}>
                <View style={customerStyles.servicePill}>
                  <Text style={customerStyles.servicePillText}>{m.serviceTypes.join(', ')}</Text>
                </View>
              </View>
            </Card>
          ))}
        </>
      )}

      {tab === 'vehicle' && (
        <>
          <SectionTitle
            title={c('customer.your_vehicles')}
            right={
              <Button
                title={c('customer.refresh')}
                variant="secondary"
                size="sm"
                disabled={busy}
                onPress={() => void run(refresh)}
              />
            }
          />
          <Card>
            {!loading && !error && !vehicles.length && (
              <Text style={styles.mutedText}>
                {c('customer.add_your_first_vehicle_to_request_help')}
              </Text>
            )}
            {vehicles.length > 0 && (
              <View style={styles.chipRow}>
                {vehicles.map((v) => (
                  <View key={v.id} style={customerStyles.savedVehiclePill}>
                    <Text style={customerStyles.savedVehicleText}>{v.label}</Text>
                  </View>
                ))}
              </View>
            )}
            <Field
              label={c('customer.vehicle_name')}
              value={label}
              onChangeText={setLabel}
              maxLength={100}
            />
            <View style={styles.chipRow}>
              {types.map((t) => (
                <SelectChip
                  key={t}
                  title={(type === t ? '✓ ' : '') + c(`vehicleType.${t}`)}
                  selected={type === t}
                  onPress={() => setType(t)}
                />
              ))}
            </View>
            <Button
              title={c('customer.save_vehicle')}
              variant="primary"
              disabled={busy || !validText(label, 100)}
              onPress={() =>
                void run(async () => {
                  await api('/vehicles', { label: label.trim(), type });
                  setLabel('');
                  await refresh();
                  setTab('request');
                })
              }
            />
          </Card>
        </>
      )}

      {tab === 'request' && (
        <>
          <SectionTitle
            title={c('customer.where_do_you_need_help')}
            right={
              <Button
                title={c('customer.refresh')}
                variant="secondary"
                size="sm"
                disabled={busy}
                onPress={() => void run(refresh)}
              />
            }
          />
          <Card style={customerStyles.sosCard}>
            <View style={styles.rowBetween}>
              <Text style={customerStyles.sosTitle}>{c('ui.emergency_sos_banner')}</Text>
            </View>
            <Button
              title={c('ui.call_national_sos')}
              variant="dangerOutline"
              size="sm"
              onPress={() => void Linking.openURL('tel:999').catch(() => undefined)}
            />
          </Card>
          <Card>
            {!loading && !error && !vehicles.length && (
              <View style={customerStyles.missingBanner}>
                <Text style={customerStyles.missingBannerText}>
                  {c('customer.missing_vehicle_hint')}
                </Text>
                <Button
                  title={c('customer.add_vehicle')}
                  variant="secondary"
                  size="sm"
                  onPress={() => changeTab('vehicle')}
                />
              </View>
            )}
            {vehicles.length > 0 && (
              <View style={styles.chipRow}>
                {vehicles.map((v) => (
                  <SelectChip
                    key={v.id}
                    title={v.label}
                    selected={vehicleId === v.id}
                    onPress={() => setVehicleId(v.id)}
                  />
                ))}
              </View>
            )}
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>{c('ui.quick_issues_label')}</Text>
              <View style={styles.chipRow}>
                {QUICK_ISSUES.map((item) => (
                  <SelectChip
                    key={item.value}
                    title={c(item.key)}
                    selected={service === item.value}
                    onPress={() => setService(item.value)}
                  />
                ))}
              </View>
            </View>
            <Field
              label={c('customer.service_needed')}
              value={service}
              onChangeText={setService}
              maxLength={50}
            />
            <Field
              label={c('customer.describe_the_problem')}
              value={description}
              onChangeText={setDescription}
              maxLength={1000}
              multiline
            />
            <Button
              title={c('customer.use_my_current_location')}
              variant="secondary"
              disabled={busy}
              onPress={() => void run(locate)}
            />
            {locationError && (
              <Notice>
                {c('customer.location_unavailable_enable_location_permission_and_try')}
              </Notice>
            )}
            {point && (
              <>
                <View style={customerStyles.coordPill}>
                  <Text style={customerStyles.coordText}>
                    {c('customer.pickup_coordinates')}: {point.latitude.toFixed(5)},{' '}
                    {point.longitude.toFixed(5)}
                  </Text>
                </View>
                <MapProvider
                  center={point}
                  pins={[
                    {
                      id: 'request-pickup',
                      coordinate: point,
                      title: c('map.pickup_preview_title'),
                      kind: 'pickup',
                    },
                  ]}
                  title={c('map.pickup_preview_title')}
                  attribution={c('map.free_attribution')}
                  googleMapsTarget={point}
                  googleMapsMode="view"
                  googleMapsLabel={c('map.open_google_maps')}
                  height={220}
                />
              </>
            )}
            <Text style={styles.mutedText}>
              {c('customer.review_your_location_before_sending_exact_pickup')}
            </Text>
            {(() => {
              const missingHint = !vehicles.some((v) => v.id === vehicleId)
                ? c('customer.missing_vehicle_hint')
                : !validText(service, 50)
                  ? c('customer.missing_service_hint')
                  : !validText(description, 1000)
                    ? c('customer.missing_description_hint')
                    : !point
                      ? c('customer.missing_location_hint')
                      : null;
              if (!missingHint) return null;
              return (
                <View style={customerStyles.missingBanner}>
                  <Text style={customerStyles.missingBannerText}>{missingHint}</Text>
                  {!vehicles.length && (
                    <Button
                      title={c('customer.add_vehicle')}
                      variant="secondary"
                      size="sm"
                      onPress={() => changeTab('vehicle')}
                    />
                  )}
                </View>
              );
            })()}
            <Button
              title={c('customer.send_request')}
              variant="primary"
              disabled={
                busy ||
                !point ||
                !vehicles.some((v) => v.id === vehicleId) ||
                !validText(service, 50) ||
                !validText(description, 1000)
              }
              onPress={() =>
                void run(async () => {
                  if (!point) return;
                  await api('/service-requests', {
                    vehicleId,
                    serviceType: service.trim(),
                    description: description.trim(),
                    ...point,
                  });
                  setPoint(null);
                  setDescription('');
                  setService('');
                  setTab('jobs');
                  await refresh();
                })
              }
            />
          </Card>
        </>
      )}

      {(tab === 'jobs' || tab === 'history') && (
        <>
          {tab === 'jobs' && (
            <Card style={customerStyles.heroCard}>
              <Text style={customerStyles.heroTitle}>{c('ui.hero_need_help_title')}</Text>
              <Text style={customerStyles.heroSubtitle}>{c('ui.hero_need_help_subtitle')}</Text>
              <View style={styles.chipRow}>
                {QUICK_ISSUES.map((item) => (
                  <SelectChip
                    key={item.value}
                    title={c(item.key)}
                    selected={false}
                    onPress={() => {
                      setService(item.value);
                      changeTab('request');
                    }}
                  />
                ))}
              </View>
              <Button
                title={c('ui.call_national_sos')}
                variant="dangerOutline"
                size="sm"
                onPress={() => void Linking.openURL('tel:999').catch(() => undefined)}
              />
            </Card>
          )}
          <SectionTitle
            title={c(tab === 'history' ? 'history.heading' : 'customer.my_requests')}
            right={
              <Button
                title={c('customer.refresh')}
                variant="secondary"
                size="sm"
                disabled={busy}
                onPress={() => void run(refresh)}
              />
            }
          />
          {(() => {
            const visibleJobs = tab === 'history' ? jobs.filter(isHistoryJob) : jobs;
            return (
              <>
                {tab === 'history' && !loading && !error && visibleJobs.length > 0 && (
                  <Card style={customerStyles.summaryHero}>
                    <Text style={customerStyles.summaryHeroText}>
                      {c('history.summary_prefix')} {visibleJobs.length}
                    </Text>
                  </Card>
                )}
                {!loading && !error && !visibleJobs.length && (
                  <Card>
                    <Text style={styles.mutedText}>
                      {c(tab === 'history' ? 'history.empty' : 'customer.no_requests_yet')}
                    </Text>
                  </Card>
                )}
                {visibleJobs.map((j) => {
                  const timestamp = formatJobTimestamp(j);
                  return (
                    <Card key={j.id}>
                      <View style={styles.rowBetween}>
                        <Text style={[styles.cardTitle, customerStyles.flexTitle]}>
                          {j.vehicle.label} · {j.serviceType}
                        </Text>
                        <StatusBadge status={j.status} label={c(`status.${j.status}`)} />
                      </View>
                      {['assigned', 'en_route', 'arrived', 'in_progress', 'completed'].includes(
                        j.status,
                      ) && <JobProgressStepper status={j.status} labels={stepLabels} />}
                      {tab === 'history' && j.mechanic && (
                        <Text style={styles.bodyText}>
                          {c('history.mechanic_label')}: {j.mechanic.displayName}
                        </Text>
                      )}
                      {timestamp && (
                        <Text style={styles.mutedText}>
                          {c('history.date_label')}: {timestamp}
                        </Text>
                      )}
                      <Button
                        title={c('customer.view_details')}
                        variant={detail === j.id ? 'secondary' : 'primary'}
                        size="sm"
                        onPress={() => setDetail(detail === j.id ? null : j.id)}
                      />
                      {detail === j.id && (
                        <View style={customerStyles.detailsSection}>
                          <Text style={styles.bodyText}>{j.description}</Text>
                          <View style={customerStyles.metaRow}>
                            <Text style={customerStyles.metaChip}>
                              {j.latitude}, {j.longitude}
                            </Text>
                            {j.vehicle.registrationNumber && (
                              <Text style={customerStyles.metaChip}>
                                {j.vehicle.registrationNumber}
                              </Text>
                            )}
                          </View>
                          {j.mechanic && (
                            <View style={customerStyles.mechanicRow}>
                              <View style={customerStyles.mechanicAvatar}>
                                <Text style={customerStyles.mechanicAvatarText}>M</Text>
                              </View>
                              <Text style={styles.cardTitle}>{j.mechanic.displayName}</Text>
                            </View>
                          )}
                          <CustomerActiveJobMap job={j} />
                          {j.mechanic && (
                            <JobConversation
                              key={j.id}
                              job={j}
                              api={api}
                              userId={userId}
                              autoOpen={autoOpenChatJobId === j.id}
                            />
                          )}
                          {j.priced && <JobPricing job={j} api={api} role="customer" />}
                          {(j.status === 'completed' || j.status === 'paid') && (
                            <JobReview jobId={j.id} api={api} />
                          )}
                          {(j.status === 'open' || j.status === 'completed') && (
                            <Button
                              disabled={busy}
                              variant={j.status === 'open' ? 'dangerOutline' : 'accent'}
                              title={
                                j.status === 'open'
                                  ? c('customer.cancel_request')
                                  : c('customer.confirm_cash_paid')
                              }
                              onPress={() =>
                                setConfirm({
                                  id: j.id,
                                  action: j.status === 'open' ? 'cancel' : 'confirm-cash-payment',
                                })
                              }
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
            title={c('customer.confirm_this_action')}
            detail={
              confirm
                ? c(
                    confirm.action === 'cancel'
                      ? 'customer.cancel_request'
                      : 'customer.confirm_cash_paid',
                  )
                : undefined
            }
            confirmLabel={c('customer.confirm')}
            cancelLabel={c('customer.go_back')}
            confirmVariant={confirm?.action === 'cancel' ? 'danger' : 'accent'}
            disabled={busy}
            onConfirm={() => {
              if (!confirm) return;
              const pending = confirm;
              void run(async () => {
                await api(
                  '/service-requests/' + encodeURIComponent(pending.id) + '/' + pending.action,
                  {},
                );
                setConfirm(null);
                await refresh();
              });
            }}
            onCancel={() => setConfirm(null)}
          />
        </>
      )}
    </>
  );
}

const customerStyles = StyleSheet.create({
  loadingPill: {
    alignSelf: 'flex-start',
    backgroundColor: palette.accentSoft,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.primary,
  },
  sosCard: {
    backgroundColor: palette.dangerSoft,
    borderColor: palette.dangerBorder,
    padding: 14,
    gap: 10,
  },
  sosTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: palette.dangerText,
  },
  distanceBadge: {
    backgroundColor: palette.accentSoft,
    borderWidth: 1,
    borderColor: palette.accentBorder,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  distanceText: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.primary,
  },
  ratingText: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.warningText,
  },
  servicePill: {
    backgroundColor: palette.surfaceMuted,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  servicePillText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.textSecondary,
  },
  savedVehiclePill: {
    backgroundColor: palette.accentSoft,
    borderWidth: 1,
    borderColor: palette.accentBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  savedVehicleText: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.primary,
  },
  coordPill: {
    backgroundColor: palette.accentSoft,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  coordText: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.primary,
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
  flexTitle: {
    flex: 1,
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
  mechanicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: palette.surfaceMuted,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
  },
  mechanicAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mechanicAvatarText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  heroCard: {
    backgroundColor: '#0B251E',
    borderColor: '#164E3E',
    gap: 10,
  },
  heroTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  heroSubtitle: {
    fontSize: 13,
    color: '#A7F3D0',
    lineHeight: 19,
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
  missingBanner: {
    backgroundColor: palette.warningSoft,
    borderWidth: 1,
    borderColor: palette.warningBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  missingBannerText: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.warningText,
    lineHeight: 18,
  },
});
