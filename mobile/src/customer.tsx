import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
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
import { QUICK_ISSUES, VEHICLE_TYPES, useServiceLabels } from './service-labels';
import { useJobUpdate, useMechanicLiveLocation } from './job-updates';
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
  SelectChip,
  StatusBadge,
  palette,
  styles,
  useBackAction,
  useCopy,
  type IconName,
} from './ui';

const NEARBY_RADIUS_METERS = 50_000;
const VEHICLE_ICONS: Record<string, IconName> = {
  car: 'car-outline',
  motorcycle: 'bicycle-outline',
  truck: 'bus-outline',
};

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

/** The request that stops this vehicle from being used for another one. */
function unfinishedJob(jobs: Job[], vehicleId: string): Job | undefined {
  return jobs.find((job) => job.vehicle.id === vehicleId && !isHistoryJob(job));
}

const cancelReasons = [
  'mechanic_asked',
  'taking_too_long',
  'price_too_high',
  'no_longer_needed',
  'other',
] as const;
type CancelReason = (typeof cancelReasons)[number];

export function Customer({
  api,
  expired,
  userId,
  header,
}: {
  api: ReturnType<typeof createApi>;
  header?: ReactNode;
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
  const [tab, setTab] = useState<'home' | 'requests' | 'nearby' | 'vehicle' | 'request'>('home');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [conflict, setConflict] = useState<'vehicle' | 'request' | null>(null);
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
  const [confirm, setConfirm] = useState<{
    job: Job;
    action: 'cancel' | 'confirm-cash-payment';
  } | null>(null);
  const [cancelReason, setCancelReason] = useState<CancelReason | null>(null);
  const needsCancelReason = confirm?.action === 'cancel' && confirm.job.status !== 'open';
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
    setConflict(null);
    setTab(next);
  };
  useBackAction(tab === 'home' ? null : () => changeTab('home'));
  const openRequest = (id: string) => {
    changeTab('requests');
    setDetail(id);
  };
  const handleError = (e: unknown) => {
    if (e instanceof ApiError && e.status === 401) expired();
    else setError(true);
  };
  const apply = (vehicleList: Vehicle[], jobList: Job[]) => {
    setVehicles(vehicleList);
    setJobs(jobList);
    // Start on a vehicle that can actually be used for a new request.
    const free = vehicleList.filter((v) => !unfinishedJob(jobList, v.id));
    setVehicleId((current) =>
      free.some((v) => v.id === current) ? current : ((free[0] ?? vehicleList[0])?.id ?? ''),
    );
  };
  const refresh = async () => {
    const [v, j] = await Promise.all([api('/vehicles'), api('/service-requests/mine')]);
    apply(readList(v, isVehicle), readList(j, isJob));
  };
  useEffect(() => {
    let active = true;
    Promise.all([api('/vehicles'), api('/service-requests/mine')])
      .then(([v, j]) => {
        if (active) apply(readList(v, isVehicle), readList(j, isJob));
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
          openRequest(jobId);
          if (kind === 'message') setAutoOpenChatJobId(jobId);
        }
      })
      .catch(() => undefined);
  });
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(false);
    setConflict(null);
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

  const currentJobs = jobs.filter((job) => !isHistoryJob(job));
  const previousJobs = jobs.filter(isHistoryJob);
  const blockingJob = unfinishedJob(jobs, vehicleId);
  const { issueLabel, vehicleTypeLabel } = useServiceLabels();

  const renderJob = (j: Job, withDetails: boolean) => {
    const timestamp = formatJobTimestamp(j);
    const open = withDetails && detail === j.id;
    return (
      <Card key={j.id}>
        <View style={styles.rowBetween}>
          <Text style={[styles.cardTitle, customerStyles.flexTitle]}>
            {j.vehicle.label} · {issueLabel(j.serviceType)}
          </Text>
          <StatusBadge status={j.status} label={c(`status.${j.status}`)} />
        </View>
        {['assigned', 'en_route', 'arrived', 'in_progress', 'completed'].includes(j.status) && (
          <JobProgressStepper status={j.status} labels={stepLabels} />
        )}
        {!open && j.mechanic && (
          <Text style={styles.bodyText}>
            {c('history.mechanic_label')}: {j.mechanic.displayName}
          </Text>
        )}
        {timestamp && (
          <Text style={styles.mutedText}>
            {c('history.date_label')}: {timestamp}
          </Text>
        )}
        {open && (
          <View style={customerStyles.detailsSection}>
            <Text style={styles.bodyText}>{j.description}</Text>
            <View style={customerStyles.metaRow}>
              <Text style={customerStyles.metaChip}>
                {j.latitude}, {j.longitude}
              </Text>
              {j.vehicle.registrationNumber && (
                <Text style={customerStyles.metaChip}>{j.vehicle.registrationNumber}</Text>
              )}
            </View>
            {j.mechanic && (
              <View style={customerStyles.mechanicRow}>
                <View style={customerStyles.roundIcon}>
                  <Icon name="construct" />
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
          </View>
        )}
        {j.status === 'completed' && (
          <Button
            title={c('customer.confirm_cash_paid')}
            icon="cash-outline"
            disabled={busy}
            onPress={() => setConfirm({ job: j, action: 'confirm-cash-payment' })}
          />
        )}
        <View style={customerStyles.cardActions}>
          <Button
            title={c(open ? 'customer.hide_details' : 'customer.view_details')}
            variant="secondary"
            size="sm"
            style={customerStyles.cardAction}
            onPress={() => (open ? setDetail(null) : openRequest(j.id))}
          />
          {!isHistoryJob(j) && (
            <Button
              title={c('customer.cancel_request')}
              variant="dangerOutline"
              size="sm"
              style={customerStyles.cardAction}
              disabled={busy}
              onPress={() => {
                setCancelReason(null);
                setConfirm({ job: j, action: 'cancel' });
              }}
            />
          )}
        </View>
      </Card>
    );
  };
  const refreshButton = (
    <Button
      title={c('customer.refresh')}
      variant="ghost"
      size="sm"
      icon="refresh"
      disabled={busy}
      onPress={() => void run(refresh)}
    />
  );

  return (
    <Screen
      header={header}
      pageKey={tab}
      footer={
        <BottomNav
          items={[
            {
              key: 'home',
              icon: 'home',
              title: c('nav.home'),
              active: tab === 'home',
              onPress: () => changeTab('home'),
            },
            {
              key: 'requests',
              icon: 'list',
              title: c('customer.my_requests'),
              label: c('nav.requests'),
              active: tab === 'requests',
              badgeCount: currentJobs.length,
              onPress: () => changeTab('requests'),
            },
            {
              key: 'request',
              icon: 'add-circle',
              title: c('customer.request_help'),
              label: c('nav.request'),
              active: tab === 'request',
              onPress: () => changeTab('request'),
            },
            {
              key: 'nearby',
              icon: 'location',
              title: c('customer.nearby_mechanics'),
              label: c('nav.nearby'),
              active: tab === 'nearby',
              onPress: () => changeTab('nearby'),
            },
            {
              key: 'vehicle',
              icon: 'car',
              title: c('customer.your_vehicles'),
              label: c('nav.vehicles'),
              active: tab === 'vehicle',
              onPress: () => changeTab('vehicle'),
            },
          ]}
        />
      }
    >
      {messageAlertJobId && (
        <View accessibilityRole="alert" style={customerStyles.messageBanner}>
          <Icon name="chatbubble-ellipses" color={palette.infoText} />
          <Text style={customerStyles.messageBannerText}>{c('engagement.new_message_banner')}</Text>
          <Button
            title={c('engagement.open_new_message')}
            size="sm"
            onPress={() => {
              setMessageAlertJobId(null);
              openRequest(messageAlertJobId);
              setAutoOpenChatJobId(messageAlertJobId);
            }}
          />
          <Button
            title={c('ui.dismiss')}
            variant="ghost"
            size="sm"
            onPress={() => setMessageAlertJobId(null)}
          />
        </View>
      )}

      {(loading || busy) && (
        <Text accessibilityLiveRegion="polite" style={styles.mutedText}>
          {c('customer.loading')}
        </Text>
      )}
      {error && <Notice>{c('customer.unable_to_save_or_load_check_your')}</Notice>}
      {conflict && (
        <Notice>
          {c(conflict === 'vehicle' ? 'customer.vehicle_busy' : 'customer.request_changed')}
        </Notice>
      )}

      {tab === 'home' && (
        <>
          <View style={customerStyles.hero}>
            <Text accessibilityRole="header" style={customerStyles.heroTitle}>
              {c('ui.hero_need_help_title')}
            </Text>
            <Text style={customerStyles.heroSubtitle}>{c('ui.hero_need_help_subtitle')}</Text>
            <View style={customerStyles.issueGrid}>
              {QUICK_ISSUES.map((item) => (
                <Pressable
                  key={item.value}
                  accessibilityRole="button"
                  accessibilityLabel={c(item.key)}
                  onPress={() => {
                    setService(item.value);
                    changeTab('request');
                  }}
                  style={({ pressed }) => [customerStyles.issue, pressed && styles.buttonPressed]}
                >
                  <Icon name={item.icon} size={24} />
                  <Text style={customerStyles.issueText}>{c(item.key)}</Text>
                </Pressable>
              ))}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={c('vehicleType.other')}
                onPress={() => changeTab('request')}
                style={({ pressed }) => [customerStyles.issue, pressed && styles.buttonPressed]}
              >
                <Icon name="ellipsis-horizontal" size={24} />
                <Text style={customerStyles.issueText}>{c('vehicleType.other')}</Text>
              </Pressable>
            </View>
          </View>
          <SectionTitle title={c('customer.home_active')} right={refreshButton} />
          {!loading && !error && !currentJobs.length && (
            <Text style={styles.mutedText}>
              {c(jobs.length ? 'customer.home_nothing_active' : 'customer.no_requests_yet')}
            </Text>
          )}
          {currentJobs.map((j) => renderJob(j, false))}
          <Button
            title={c('ui.call_national_sos')}
            variant="dangerOutline"
            icon="call"
            onPress={() => void Linking.openURL('tel:999').catch(() => undefined)}
          />
        </>
      )}

      {tab === 'requests' && (
        <>
          <SectionTitle title={c('customer.my_requests')} right={refreshButton} />
          <Text accessibilityRole="header" style={customerStyles.groupTitle}>
            {c('customer.current_requests')}
          </Text>
          {!loading && !error && !currentJobs.length && (
            <Text style={styles.mutedText}>{c('customer.no_current_requests')}</Text>
          )}
          {currentJobs.map((j) => renderJob(j, true))}
          <Text accessibilityRole="header" style={customerStyles.groupTitle}>
            {c('customer.previous_requests')}
          </Text>
          {!loading && !error && !previousJobs.length && (
            <Text style={styles.mutedText}>{c('customer.no_previous_requests')}</Text>
          )}
          {previousJobs.map((j) => renderJob(j, true))}
        </>
      )}

      {tab === 'nearby' && (
        <>
          <SectionTitle
            title={c('customer.nearby_mechanics')}
            subtitle={c('customer.search_nearby_prompt')}
          />
          <Card>
            <Button
              title={c('customer.find_nearby_mechanics')}
              icon="search"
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
                <View style={customerStyles.ratingRow}>
                  <Icon name="star" size={15} color={palette.warning} />
                  <Text style={customerStyles.ratingText}>
                    {m.averageRating.toFixed(1)} · {m.reviewCount} {c('engagement.rating_count')}
                  </Text>
                </View>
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
          <SectionTitle title={c('customer.your_vehicles')} />
          {!loading && !error && !vehicles.length && (
            <Text style={styles.mutedText}>
              {c('customer.add_your_first_vehicle_to_request_help')}
            </Text>
          )}
          {vehicles.map((v) => (
            <Card key={v.id} style={customerStyles.vehicleRow}>
              <View style={customerStyles.roundIcon}>
                <Icon name={VEHICLE_ICONS[v.type] ?? 'car-outline'} />
              </View>
              <View style={customerStyles.flexTitle}>
                <Text style={styles.cardTitle}>{v.label}</Text>
                <Text style={styles.mutedText}>{vehicleTypeLabel(v.type)}</Text>
              </View>
            </Card>
          ))}
          <Card>
            <Text accessibilityRole="header" style={styles.cardTitle}>
              {c('customer.new_vehicle')}
            </Text>
            <Field
              label={c('customer.vehicle_name')}
              value={label}
              onChangeText={setLabel}
              maxLength={100}
            />
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>{c('customer.vehicle_type')}</Text>
              <View style={styles.chipRow}>
                {VEHICLE_TYPES.map((t) => (
                  <SelectChip
                    key={t}
                    title={c(`vehicleType.${t}`)}
                    selected={type === t}
                    onPress={() => setType(t)}
                  />
                ))}
              </View>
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
            subtitle={c('ui.hero_need_help_subtitle')}
          />
          <Card>
            {vehicles.length > 0 && (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>{c('customer.choose_vehicle')}</Text>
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
              </View>
            )}
            {blockingJob && (
              <View style={customerStyles.missingBanner}>
                <Text style={customerStyles.missingBannerText}>{c('customer.vehicle_busy')}</Text>
                <Button
                  title={c('customer.see_request')}
                  variant="secondary"
                  size="sm"
                  onPress={() => openRequest(blockingJob.id)}
                />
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
              value={issueLabel(service)}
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
              icon="locate"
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
              if (!missingHint || blockingJob) return null;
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
                !!blockingJob ||
                !point ||
                !vehicles.some((v) => v.id === vehicleId) ||
                !validText(service, 50) ||
                !validText(description, 1000)
              }
              onPress={() =>
                void run(async () => {
                  if (!point) return;
                  try {
                    await api('/service-requests', {
                      vehicleId,
                      serviceType: service.trim(),
                      description: description.trim(),
                      ...point,
                    });
                  } catch (e) {
                    if (!(e instanceof ApiError && e.status === 409)) throw e;
                    // Another phone or an earlier tap got there first.
                    await refresh();
                    setConflict('vehicle');
                    return;
                  }
                  setPoint(null);
                  setDescription('');
                  setService('');
                  changeTab('requests');
                  await refresh();
                })
              }
            />
          </Card>
        </>
      )}

      <ConfirmModal
        visible={Boolean(confirm)}
        title={c(
          confirm?.action === 'cancel' ? 'customer.cancel_title' : 'customer.confirm_this_action',
        )}
        detail={
          confirm
            ? c(
                confirm.action !== 'cancel'
                  ? 'customer.confirm_cash_paid'
                  : confirm.job.status === 'open'
                    ? 'customer.cancel_open_detail'
                    : 'customer.cancel_accepted_detail',
              )
            : undefined
        }
        confirmLabel={c(
          confirm?.action === 'cancel' ? 'customer.cancel_request' : 'customer.confirm',
        )}
        cancelLabel={c(confirm?.action === 'cancel' ? 'customer.keep_request' : 'customer.go_back')}
        confirmVariant={confirm?.action === 'cancel' ? 'danger' : 'primary'}
        disabled={busy}
        onConfirm={() => {
          if (!confirm) return;
          const { job, action } = confirm;
          void run(async () => {
            let changed = false;
            try {
              await api(
                '/service-requests/' + encodeURIComponent(job.id) + '/' + action,
                action === 'cancel' && cancelReason ? { reason: cancelReason } : {},
              );
            } catch (e) {
              if (!(e instanceof ApiError && e.status === 409)) throw e;
              changed = true;
            }
            setConfirm(null);
            await refresh();
            if (changed) setConflict('request');
          });
        }}
        onCancel={() => setConfirm(null)}
        confirmDisabled={needsCancelReason && !cancelReason}
      >
        {needsCancelReason && (
          <View style={customerStyles.reasonList}>
            <Text style={styles.bodyText}>{c('customer.cancel_reason_question')}</Text>
            {cancelReasons.map((reason) => (
              <SelectChip
                key={reason}
                title={c(`customer.cancel_reason_${reason}`)}
                selected={cancelReason === reason}
                onPress={() => setCancelReason(reason)}
              />
            ))}
            {['arrived', 'in_progress'].includes(confirm.job.status) && (
              <Text style={styles.mutedText}>{c('customer.cancel_review_notice')}</Text>
            )}
          </View>
        )}
      </ConfirmModal>
    </Screen>
  );
}

const customerStyles = StyleSheet.create({
  reasonList: {
    gap: 8,
  },
  hero: {
    backgroundColor: palette.ink,
    borderRadius: 18,
    padding: 18,
    gap: 6,
  },
  heroTitle: {
    fontSize: 24,
    lineHeight: 31,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  heroSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: '#CFE3DA',
  },
  issueGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  issue: {
    flexGrow: 1,
    flexBasis: '30%',
    minHeight: 84,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 8,
    borderRadius: 12,
    backgroundColor: palette.surface,
  },
  issueText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '600',
    color: palette.text,
    textAlign: 'center',
  },
  groupTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.textSecondary,
    marginTop: 4,
  },
  cardActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  cardAction: {
    flexGrow: 1,
  },
  vehicleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  roundIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.accentSoft,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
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
