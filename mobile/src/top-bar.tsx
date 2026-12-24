import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import brandLogo from '../assets/icon.png';
import { Avatar } from './avatar';
import { useAppLocale } from './i18n/app-locale';
import { palette } from './ui';

/** Brand, language switch and, once signed in, the way to the profile page. */
export function TopBar({
  subtitle,
  profile,
}: {
  subtitle?: string;
  profile?: { image: string | null; name: string | null; onPress: () => void };
}) {
  const { language, setLanguage, t } = useAppLocale();
  return (
    <View style={styles.bar}>
      <Image source={brandLogo} accessibilityIgnoresInvertColors style={styles.logo} />
      <View style={styles.text}>
        <Text accessibilityRole="header" style={styles.title}>
          {t('app.name')}
        </Text>
        <Text numberOfLines={1} style={styles.subtitle}>
          {subtitle ?? t('home.tagline')}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(
          language === 'en' ? 'language.switchToBangla' : 'language.switchToEnglish',
        )}
        hitSlop={6}
        onPress={() => setLanguage(language === 'en' ? 'bn' : 'en')}
        style={({ pressed }) => [styles.language, pressed && styles.pressed]}
      >
        <Text style={styles.languageText}>{language === 'en' ? 'বাংলা' : 'EN'}</Text>
      </Pressable>
      {profile && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('profile.button')}
          hitSlop={4}
          onPress={profile.onPress}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <Avatar image={profile.image} name={profile.name} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  logo: {
    width: 40,
    height: 40,
    borderRadius: 10,
  },
  text: {
    flex: 1,
  },
  title: {
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '800',
    color: palette.text,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 17,
    color: palette.textMuted,
  },
  language: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
  },
  languageText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.textSecondary,
  },
  pressed: {
    opacity: 0.7,
  },
});
