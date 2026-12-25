import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ApiError, type createApi, type UserProfileSummary } from './api';
import { TERMS_VERSION, TermsText } from './terms';
import {
  Button,
  Card,
  Field,
  Heading,
  Icon,
  Notice,
  SelectChip,
  palette,
  styles,
  useBackAction,
  useCopy,
} from './ui';

type Api = ReturnType<typeof createApi>;

const MECHANIC_SERVICE_OPTIONS = [
  'car',
  'motorcycle',
  'cng',
  'truck',
  'flat_tire',
  'battery',
  'engine',
  'towing',
] as const;

export function Onboarding({
  api,
  email,
  onComplete,
}: {
  api: Api;
  email?: string | null;
  onComplete: (profile: UserProfileSummary) => void;
}) {
  const c = useCopy();
  const [step, setStep] = useState<'role' | 'details' | 'terms'>('role');
  const [agreed, setAgreed] = useState(false);
  const [role, setRole] = useState<'customer' | 'mechanic'>('customer');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [cityArea, setCityArea] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [workshopAddress, setWorkshopAddress] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [experienceYears, setExperienceYears] = useState('2');
  const [bio, setBio] = useState('');
  const [services, setServices] = useState<string[]>(['car', 'motorcycle']);
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<'validation' | 'save' | 'banned' | null>(null);

  const goBack = () => {
    setErrorKey(null);
    setStep(step === 'terms' ? 'details' : 'role');
  };
  useBackAction(step === 'role' || busy ? null : goBack);

  function toggleService(item: string) {
    setServices((prev) =>
      prev.includes(item) ? prev.filter((value) => value !== item) : [...prev, item],
    );
    if (errorKey) setErrorKey(null);
  }

  /** The form as the API expects it, or null when a required field is missing or invalid. */
  function buildPayload(): Record<string, unknown> | null {
    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();
    const trimmedArea = cityArea.trim();
    const validPhone = /^[+\d][\d\s-]{7,23}$/.test(trimmedPhone);

    if (trimmedName.length < 2 || !validPhone || trimmedArea.length < 2) {
      return null;
    }

    let payload: Record<string, unknown> = {
      role,
      fullName: trimmedName,
      phone: trimmedPhone,
      cityArea: trimmedArea,
    };

    if (role === 'mechanic') {
      const trimmedDisplay = displayName.trim();
      const trimmedAddress = workshopAddress.trim();
      const trimmedNid = nationalId.trim();
      const parsedExp = Number.parseInt(experienceYears.trim(), 10);
      if (
        trimmedDisplay.length < 2 ||
        trimmedAddress.length < 4 ||
        trimmedNid.length < 5 ||
        !Number.isInteger(parsedExp) ||
        parsedExp < 0 ||
        parsedExp > 60 ||
        services.length < 1
      ) {
        return null;
      }
      payload = {
        ...payload,
        displayName: trimmedDisplay,
        workshopAddress: trimmedAddress,
        nationalId: trimmedNid,
        experienceYears: parsedExp,
        serviceTypes: services,
        ...(bio.trim() ? { bio: bio.trim() } : {}),
      };
    }

    return payload;
  }

  async function submit() {
    const payload = buildPayload();
    if (busy || !agreed || !payload) return;
    setBusy(true);
    setErrorKey(null);
    try {
      const saved = await api(
        '/auth/onboarding',
        { ...payload, acceptedTermsVersion: TERMS_VERSION },
        'POST',
      );
      if (
        !saved ||
        typeof saved !== 'object' ||
        !('role' in saved) ||
        (saved.role !== 'customer' && saved.role !== 'mechanic')
      ) {
        throw new Error('Invalid onboarding response');
      }
      const record = saved as Partial<UserProfileSummary> & { role: 'customer' | 'mechanic' };
      onComplete({
        id: typeof record.id === 'string' ? record.id : '',
        email: typeof record.email === 'string' ? record.email : (email ?? null),
        phone: typeof record.phone === 'string' ? record.phone : phone.trim(),
        fullName: typeof record.fullName === 'string' ? record.fullName : fullName.trim(),
        cityArea: typeof record.cityArea === 'string' ? record.cityArea : cityArea.trim(),
        role: record.role,
        onboardingCompleted: true,
        walletSandbox: record.walletSandbox === true,
      });
    } catch (failure) {
      setErrorKey(
        failure instanceof ApiError && failure.code === 'DETAILS_BANNED' ? 'banned' : 'save',
      );
    } finally {
      setBusy(false);
    }
  }

  if (step === 'role') {
    return (
      <Card style={onboardingStyles.card}>
        <View style={onboardingStyles.stepPill}>
          <Text style={onboardingStyles.stepPillText}>1 / 3</Text>
        </View>
        <Heading>{c('onboarding.title')}</Heading>
        <Text style={styles.subtitle}>{c('onboarding.choose_role_subtitle')}</Text>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: role === 'customer' }}
          onPress={() => setRole('customer')}
          style={[
            onboardingStyles.roleCard,
            role === 'customer' && onboardingStyles.roleCardSelected,
          ]}
        >
          <View style={onboardingStyles.roleIconWrap}>
            <Icon name="car" size={24} />
          </View>
          <View style={onboardingStyles.roleTextWrap}>
            <Text style={onboardingStyles.roleTitle}>{c('onboarding.role_customer_title')}</Text>
            <Text style={styles.mutedText}>{c('onboarding.role_customer_desc')}</Text>
          </View>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: role === 'mechanic' }}
          onPress={() => setRole('mechanic')}
          style={[
            onboardingStyles.roleCard,
            role === 'mechanic' && onboardingStyles.roleCardSelected,
          ]}
        >
          <View style={onboardingStyles.roleIconWrap}>
            <Icon name="construct" size={24} />
          </View>
          <View style={onboardingStyles.roleTextWrap}>
            <Text style={onboardingStyles.roleTitle}>{c('onboarding.role_mechanic_title')}</Text>
            <Text style={styles.mutedText}>{c('onboarding.role_mechanic_desc')}</Text>
          </View>
        </Pressable>

        <Button
          title={c('onboarding.continue')}
          variant="primary"
          onPress={() => {
            setErrorKey(null);
            setStep('details');
          }}
        />
      </Card>
    );
  }

  if (step === 'terms') {
    return (
      <Card style={onboardingStyles.card}>
        <View style={styles.rowBetween}>
          <View style={onboardingStyles.stepPill}>
            <Text style={onboardingStyles.stepPillText}>3 / 3</Text>
          </View>
          <Button
            title={c('onboarding.back')}
            variant="ghost"
            size="sm"
            disabled={busy}
            onPress={goBack}
          />
        </View>
        <Heading>{c('terms.title')}</Heading>
        <Text style={styles.subtitle}>{c('terms.subtitle')}</Text>
        <TermsText role={role} />
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={c('terms.agree')}
          accessibilityState={{ checked: agreed, disabled: busy }}
          disabled={busy}
          onPress={() => setAgreed((value) => !value)}
          style={[onboardingStyles.agreeRow, agreed && onboardingStyles.roleCardSelected]}
        >
          <Icon name={agreed ? 'checkbox' : 'square-outline'} size={26} />
          <Text style={[styles.bodyText, onboardingStyles.agreeText]}>{c('terms.agree')}</Text>
        </Pressable>
        {errorKey === 'save' && <Notice>{c('onboarding.save_failed')}</Notice>}
        {errorKey === 'banned' && <Notice>{c('onboarding.details_banned')}</Notice>}
        <Button
          title={c(
            role === 'mechanic' ? 'onboarding.submit_mechanic' : 'onboarding.complete_customer',
          )}
          disabled={busy || !agreed}
          onPress={() => void submit()}
        />
      </Card>
    );
  }

  return (
    <Card style={onboardingStyles.card}>
      <View style={styles.rowBetween}>
        <View style={onboardingStyles.stepPill}>
          <Text style={onboardingStyles.stepPillText}>2 / 3</Text>
        </View>
        <Button
          title={c('onboarding.back')}
          variant="ghost"
          size="sm"
          disabled={busy}
          onPress={goBack}
        />
      </View>

      <Heading>
        {c(
          role === 'mechanic'
            ? 'onboarding.mechanic_details_title'
            : 'onboarding.customer_details_title',
        )}
      </Heading>
      <Text style={styles.subtitle}>
        {c(
          role === 'mechanic'
            ? 'onboarding.mechanic_details_subtitle'
            : 'onboarding.customer_details_subtitle',
        )}
      </Text>

      <Field
        label={c('onboarding.full_name')}
        value={fullName}
        onChangeText={(val) => {
          setFullName(val);
          if (errorKey) setErrorKey(null);
        }}
        maxLength={120}
      />
      <Field
        label={c('onboarding.phone')}
        value={phone}
        onChangeText={(val) => {
          setPhone(val);
          if (errorKey) setErrorKey(null);
        }}
        keyboardType="phone-pad"
        maxLength={24}
      />
      <Field
        label={c('onboarding.city_area')}
        value={cityArea}
        onChangeText={(val) => {
          setCityArea(val);
          if (errorKey) setErrorKey(null);
        }}
        maxLength={120}
      />

      {role === 'mechanic' && (
        <>
          <Field
            label={c('mechanic.display_name')}
            value={displayName}
            onChangeText={(val) => {
              setDisplayName(val);
              if (errorKey) setErrorKey(null);
            }}
            maxLength={100}
          />
          <Field
            label={c('onboarding.workshop_address')}
            value={workshopAddress}
            onChangeText={(val) => {
              setWorkshopAddress(val);
              if (errorKey) setErrorKey(null);
            }}
            maxLength={240}
          />
          <Field
            label={c('onboarding.national_id')}
            value={nationalId}
            onChangeText={(val) => {
              setNationalId(val);
              if (errorKey) setErrorKey(null);
            }}
            maxLength={60}
          />
          <Field
            label={c('onboarding.experience_years')}
            value={experienceYears}
            onChangeText={(val) => {
              setExperienceYears(val.replace(/[^0-9]/g, ''));
              if (errorKey) setErrorKey(null);
            }}
            keyboardType="number-pad"
            maxLength={2}
          />
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>{c('onboarding.select_services')}</Text>
            <View style={styles.chipRow}>
              {MECHANIC_SERVICE_OPTIONS.map((item) => {
                const selected = services.includes(item);
                return (
                  <SelectChip
                    key={item}
                    title={item.replace('_', ' ')}
                    selected={selected}
                    onPress={() => toggleService(item)}
                  />
                );
              })}
            </View>
          </View>
          <Field
            label={c('mechanic.bio')}
            value={bio}
            onChangeText={setBio}
            maxLength={500}
            multiline
          />
        </>
      )}

      {errorKey === 'validation' && <Notice>{c('onboarding.validation_error')}</Notice>}
      <Button
        title={c('onboarding.continue')}
        onPress={() => {
          if (!buildPayload()) {
            setErrorKey('validation');
            return;
          }
          setErrorKey(null);
          // The terms differ by role, so agree again after any change.
          setAgreed(false);
          setStep('terms');
        }}
      />
    </Card>
  );
}

const onboardingStyles = StyleSheet.create({
  agreeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: palette.border,
  },
  agreeText: {
    flex: 1,
    fontWeight: '700',
  },
  card: {
    padding: 20,
    gap: 14,
  },
  stepPill: {
    alignSelf: 'flex-start',
    backgroundColor: palette.accentSoft,
    borderWidth: 1,
    borderColor: palette.accentBorder,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  stepPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: palette.primary,
  },
  roleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: palette.border,
    backgroundColor: palette.surfaceMuted,
  },
  roleCardSelected: {
    borderColor: palette.accent,
    backgroundColor: palette.accentSoft,
  },
  roleIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleTextWrap: {
    flex: 1,
    gap: 3,
  },
  roleTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: palette.text,
  },
});
