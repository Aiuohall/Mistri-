import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ApiError, type UserProfileSummary, type createApi } from './api';
import { Button, Card, ConfirmModal, Field, Heading, Notice, palette, styles, useCopy } from './ui';

const PHONE_PATTERN = /^\+?[0-9\s\-()]{8,20}$/;

export function AccountProfile({
  api,
  profile,
  onUpdated,
  onDeleted,
  onClose,
}: {
  api: ReturnType<typeof createApi>;
  profile: UserProfileSummary;
  onUpdated: (updated: UserProfileSummary) => void;
  onDeleted: () => void;
  onClose: () => void;
}) {
  const c = useCopy();
  const [fullName, setFullName] = useState(profile.fullName ?? '');
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [cityArea, setCityArea] = useState(profile.cityArea ?? '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleSave() {
    if (saving || deleting) return;
    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();
    const trimmedCity = cityArea.trim();

    if (trimmedName.length < 2 || !PHONE_PATTERN.test(trimmedPhone) || trimmedCity.length < 2) {
      setSaved(false);
      setSaveError(c('profile.validation_error'));
      return;
    }

    setSaving(true);
    setSaved(false);
    setSaveError(null);
    try {
      const response = (await api(
        '/auth/me/profile',
        {
          fullName: trimmedName,
          phone: trimmedPhone,
          cityArea: trimmedCity,
        },
        'PATCH',
      )) as Partial<UserProfileSummary>;

      onUpdated({
        ...profile,
        fullName: typeof response.fullName === 'string' ? response.fullName : trimmedName,
        phone: typeof response.phone === 'string' ? response.phone : trimmedPhone,
        cityArea: typeof response.cityArea === 'string' ? response.cityArea : trimmedCity,
      });
      setSaved(true);
    } catch {
      setSaveError(c('profile.save_failed'));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (deleting || saving) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api('/auth/me', undefined, 'DELETE');
      setConfirmDelete(false);
      onDeleted();
    } catch (failure) {
      setConfirmDelete(false);
      if (failure instanceof ApiError && failure.status === 409) {
        setDeleteError(c('profile.delete_active_job'));
      } else {
        setDeleteError(c('profile.delete_failed'));
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <View style={profileStyles.stack}>
      <Card style={profileStyles.card}>
        <View style={styles.rowBetween}>
          <View style={profileStyles.titleWrap}>
            <Heading>{c('profile.title')}</Heading>
            <Text style={styles.subtitle}>{c('profile.subtitle')}</Text>
          </View>
          <Button
            title={c('profile.back')}
            variant="secondary"
            size="sm"
            disabled={saving || deleting}
            onPress={onClose}
          />
        </View>

        <View style={profileStyles.metaGrid}>
          {profile.email && (
            <View style={profileStyles.metaItem}>
              <Text style={profileStyles.metaLabel}>{c('profile.email_label')}</Text>
              <Text style={profileStyles.metaValue}>{profile.email}</Text>
            </View>
          )}
          <View style={profileStyles.metaItem}>
            <Text style={profileStyles.metaLabel}>{c('profile.role_label')}</Text>
            <Text style={profileStyles.metaValue}>
              {profile.role === 'mechanic' ? c('ui.mechanic_mode') : c('ui.customer_mode')}
            </Text>
          </View>
        </View>

        <Field
          label={c('onboarding.full_name')}
          value={fullName}
          onChangeText={(value) => {
            setFullName(value);
            if (saved) setSaved(false);
            if (saveError) setSaveError(null);
          }}
          autoCapitalize="words"
          maxLength={120}
        />
        <Field
          label={c('onboarding.phone')}
          value={phone}
          onChangeText={(value) => {
            setPhone(value);
            if (saved) setSaved(false);
            if (saveError) setSaveError(null);
          }}
          keyboardType="phone-pad"
          maxLength={32}
        />
        <Field
          label={c('onboarding.city_area')}
          value={cityArea}
          onChangeText={(value) => {
            setCityArea(value);
            if (saved) setSaved(false);
            if (saveError) setSaveError(null);
          }}
          maxLength={120}
        />

        {saveError && <Notice>{saveError}</Notice>}
        {saved && (
          <View style={profileStyles.successBanner}>
            <Text style={profileStyles.successText}>{c('profile.saved')}</Text>
          </View>
        )}

        <Button
          title={c(saving ? 'profile.saving' : 'profile.save')}
          variant="primary"
          disabled={saving || deleting}
          onPress={() => void handleSave()}
        />
      </Card>

      <Card style={profileStyles.dangerCard}>
        <Text style={profileStyles.dangerTitle}>{c('profile.danger_title')}</Text>
        <Text style={profileStyles.dangerBody}>{c('profile.danger_body')}</Text>
        {deleteError && <Notice>{deleteError}</Notice>}
        <Button
          title={c(deleting ? 'profile.deleting' : 'profile.delete_button')}
          variant="danger"
          disabled={deleting || saving}
          onPress={() => {
            setDeleteError(null);
            setConfirmDelete(true);
          }}
        />
      </Card>

      <ConfirmModal
        visible={confirmDelete}
        title={c('profile.delete_confirm_title')}
        detail={c('profile.delete_confirm_body')}
        confirmLabel={c('profile.delete_confirm_yes')}
        cancelLabel={c('profile.delete_cancel')}
        confirmVariant="danger"
        disabled={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setConfirmDelete(false)}
      />
    </View>
  );
}

const profileStyles = StyleSheet.create({
  stack: {
    gap: 14,
  },
  card: {
    padding: 18,
    gap: 12,
  },
  titleWrap: {
    flex: 1,
    gap: 2,
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    backgroundColor: palette.surfaceMuted,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 12,
  },
  metaItem: {
    minWidth: 130,
    flex: 1,
    gap: 2,
  },
  metaLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: palette.textMuted,
    textTransform: 'uppercase',
  },
  metaValue: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.text,
  },
  successBanner: {
    backgroundColor: palette.accentSoft,
    borderWidth: 1,
    borderColor: palette.accentBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  successText: {
    color: palette.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  dangerCard: {
    padding: 18,
    gap: 10,
    backgroundColor: palette.dangerSoft,
    borderColor: palette.dangerBorder,
  },
  dangerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: palette.danger,
  },
  dangerBody: {
    fontSize: 13,
    lineHeight: 19,
    color: palette.textSecondary,
  },
});
