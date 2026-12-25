import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ApiError, readProfileChange, type UserProfileSummary, type createApi } from './api';
import { Avatar, pickAvatar } from './avatar';
import { TermsText } from './terms';
import {
  Button,
  Card,
  ConfirmModal,
  Field,
  Heading,
  InfoNotice,
  Notice,
  Screen,
  palette,
  styles,
  useCopy,
} from './ui';

const PHONE_PATTERN = /^\+?[0-9\s\-()]{8,20}$/;

export function AccountProfile({
  api,
  profile,
  avatar,
  push,
  onAvatar,
  onUpdated,
  onSignOut,
  onDeleted,
  onClose,
}: {
  api: ReturnType<typeof createApi>;
  profile: UserProfileSummary;
  avatar: string | null;
  push?: { enabled: boolean; busy: boolean; failed: boolean; onToggle: () => void };
  onAvatar: (image: string | null) => void;
  onSignOut: () => void;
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
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState(false);
  const change = profile.profileChange;
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showTerms, setShowTerms] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function savePhoto(work: () => Promise<string | null | undefined>) {
    if (photoBusy) return;
    setPhotoBusy(true);
    setPhotoError(false);
    try {
      const image = await work();
      if (image !== undefined) onAvatar(image);
    } catch {
      setPhotoError(true);
    } finally {
      setPhotoBusy(false);
    }
  }
  const choosePhoto = () =>
    savePhoto(async () => {
      const image = await pickAvatar();
      if (!image) return undefined;
      await api('/auth/me/avatar', { image }, 'PUT');
      return 'data:image/jpeg;base64,' + image;
    });
  const removePhoto = () =>
    savePhoto(async () => {
      await api('/auth/me/avatar', undefined, 'DELETE');
      return null;
    });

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

      const updated = {
        ...profile,
        fullName: typeof response.fullName === 'string' ? response.fullName : trimmedName,
        phone: typeof response.phone === 'string' ? response.phone : trimmedPhone,
        cityArea: typeof response.cityArea === 'string' ? response.cityArea : trimmedCity,
        profileChange: readProfileChange(response),
      };
      onUpdated(updated);
      // Name and phone go back to the approved values while staff look at the change.
      setFullName(updated.fullName);
      setPhone(updated.phone);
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
        setDeleteError(
          c(
            failure.code === 'ACCOUNT_UNDER_REVIEW'
              ? 'profile.delete_under_review'
              : 'profile.delete_active_job',
          ),
        );
      } else {
        setDeleteError(c('profile.delete_failed'));
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Screen
      header={
        <View style={profileStyles.header}>
          <Button
            title={c('profile.back')}
            variant="ghost"
            size="sm"
            icon="arrow-back"
            disabled={saving || deleting}
            onPress={onClose}
          />
        </View>
      }
    >
      <View style={profileStyles.identity}>
        <Avatar image={avatar} name={profile.fullName} size={96} />
        <Heading>{profile.fullName ?? c('profile.my_account')}</Heading>
        <Text style={styles.subtitle}>
          {(profile.email ? profile.email + ' · ' : '') +
            c(profile.role === 'mechanic' ? 'ui.mechanic_mode' : 'ui.customer_mode')}
        </Text>
        <View style={profileStyles.photoActions}>
          <Button
            title={c(avatar ? 'profile.photo_change' : 'profile.photo_add')}
            variant="secondary"
            size="sm"
            icon="camera-outline"
            disabled={photoBusy}
            onPress={() => void choosePhoto()}
          />
          {avatar && (
            <Button
              title={c('profile.photo_remove')}
              variant="ghost"
              size="sm"
              disabled={photoBusy}
              onPress={() => void removePhoto()}
            />
          )}
        </View>
      </View>
      {photoError && <Notice>{c('profile.photo_failed')}</Notice>}

      <Card>
        <View style={profileStyles.titleWrap}>
          <Text accessibilityRole="header" style={styles.cardTitle}>
            {c('profile.title')}
          </Text>
          <Text style={styles.subtitle}>{c('profile.approval_hint')}</Text>
        </View>
        {change?.status === 'pending' && (
          <InfoNotice icon="time">
            <Text style={profileStyles.pendingTitle}>{c('profile.pending_title')}</Text>
            <Text style={styles.infoText}>
              {[change.fullName, change.phone].filter(Boolean).join(' · ')}
            </Text>
          </InfoNotice>
        )}
        {change?.status === 'rejected' && <Notice>{c('profile.rejected')}</Notice>}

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
          <InfoNotice icon="checkmark-circle">
            <Text accessibilityLiveRegion="polite" style={styles.infoText}>
              {c(change?.status === 'pending' ? 'profile.pending_saved' : 'profile.saved')}
            </Text>
          </InfoNotice>
        )}

        <Button
          title={c(saving ? 'profile.saving' : 'profile.save')}
          variant="primary"
          disabled={saving || deleting}
          onPress={() => void handleSave()}
        />
      </Card>

      <Card>
        <Text accessibilityRole="header" style={styles.cardTitle}>
          {c('profile.settings')}
        </Text>
        {push && (
          <Button
            title={c(push.enabled ? 'engagement.disable_push' : 'engagement.enable_push')}
            variant="secondary"
            icon={push.enabled ? 'notifications-off-outline' : 'notifications-outline'}
            disabled={push.busy}
            onPress={push.onToggle}
          />
        )}
        {push?.failed && <Notice>{c('engagement.push_unavailable')}</Notice>}
        <Button
          title={c(showTerms ? 'terms.hide' : 'terms.show')}
          variant="secondary"
          icon="document-text-outline"
          onPress={() => setShowTerms((value) => !value)}
        />
        {showTerms && <TermsText role={profile.role === 'mechanic' ? 'mechanic' : 'customer'} />}
        <Button
          title={c('account.sign_out')}
          variant="secondary"
          icon="log-out-outline"
          disabled={saving || deleting || push?.busy}
          onPress={onSignOut}
        />
      </Card>

      <Card>
        <Text accessibilityRole="header" style={styles.cardTitle}>
          {c('profile.danger_title')}
        </Text>
        <Text style={styles.mutedText}>{c('profile.danger_body')}</Text>
        {deleteError && <Notice>{deleteError}</Notice>}
        <Button
          title={c(deleting ? 'profile.deleting' : 'profile.delete_button')}
          variant="dangerOutline"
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
    </Screen>
  );
}

const profileStyles = StyleSheet.create({
  header: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    alignItems: 'flex-start',
    paddingVertical: 8,
  },
  identity: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  photoActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
  },
  titleWrap: {
    gap: 2,
  },
  pendingTitle: {
    color: palette.primary,
    fontSize: 14,
    fontWeight: '700',
  },
});
