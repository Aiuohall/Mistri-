import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { createApi, UserProfileSummary } from './api';
import { Button, Card, Field, Heading, Notice, SelectChip, palette, styles, useCopy } from './ui';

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
  const [step, setStep] = useState<'role' | 'details'>('role');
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
  const [errorKey, setErrorKey] = useState<'validation' | 'save' | null>(null);

  function toggleService(item: string) {
    setServices((prev) =>
      prev.includes(item) ? prev.filter((value) => value !== item) : [...prev, item],
    );
    if (errorKey) setErrorKey(null);
  }

  async function submit() {
    if (busy) return;
    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();
    const trimmedArea = cityArea.trim();
    const validPhone = /^[+\d][\d\s-]{7,23}$/.test(trimmedPhone);

    if (trimmedName.length < 2 || !validPhone || trimmedArea.length < 2) {
      setErrorKey('validation');
      return;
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
        setErrorKey('validation');
        return;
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

    setBusy(true);
    setErrorKey(null);
    try {
      const saved = await api('/auth/onboarding', payload, 'POST');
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
        phone: typeof record.phone === 'string' ? record.phone : trimmedPhone,
        fullName: typeof record.fullName === 'string' ? record.fullName : trimmedName,
        cityArea: typeof record.cityArea === 'string' ? record.cityArea : trimmedArea,
        role: record.role,
        onboardingCompleted: true,
        walletSandbox: record.walletSandbox === true,
      });
    } catch {
      setErrorKey('save');
    } finally {
      setBusy(false);
    }
  }

  if (step === 'role') {
    return (
      <Card style={onboardingStyles.card}>
        <View style={onboardingStyles.stepPill}>
          <Text style={onboardingStyles.stepPillText}>1 / 2</Text>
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
            <Text style={onboardingStyles.roleIcon}>🚗</Text>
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
            <Text style={onboardingStyles.roleIcon}>🔧</Text>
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

  return (
    <Card style={onboardingStyles.card}>
      <View style={styles.rowBetween}>
        <View style={onboardingStyles.stepPill}>
          <Text style={onboardingStyles.stepPillText}>2 / 2</Text>
        </View>
        <Button
          title={c('onboarding.back')}
          variant="ghost"
          size="sm"
          disabled={busy}
          onPress={() => {
            setErrorKey(null);
            setStep('role');
          }}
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
                    title={(selected ? '✓ ' : '') + item.replace('_', ' ')}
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
      {errorKey === 'save' && <Notice>{c('onboarding.save_failed')}</Notice>}

      <Button
        title={c(
          role === 'mechanic' ? 'onboarding.submit_mechanic' : 'onboarding.complete_customer',
        )}
        variant="accent"
        disabled={busy}
        onPress={() => void submit()}
      />
    </Card>
  );
}

const onboardingStyles = StyleSheet.create({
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
  roleIcon: {
    fontSize: 22,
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
