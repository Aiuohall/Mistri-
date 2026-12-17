import { useLocalSearchParams } from 'expo-router';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import brandLogo from '../assets/icon.png';
import { useAppLocale } from '../src/i18n/app-locale';
import { Account } from '../src/account';
import { Screen, palette } from '../src/ui';

export default function HomeScreen() {
  const { language, setLanguage, t } = useAppLocale();
  const params = useLocalSearchParams<{ confirmed?: string | string[] }>();
  const confirmedParam = Array.isArray(params.confirmed) ? params.confirmed[0] : params.confirmed;
  const switchLanguage = language === 'en' ? 'bn' : 'en';
  const languageLabel = t(
    language === 'en' ? 'language.switchToBangla' : 'language.switchToEnglish',
  );

  return (
    <Screen>
      <View style={headerStyles.topBar}>
        <View style={headerStyles.brandRow}>
          <View style={headerStyles.logoBadge}>
            <Image
              source={brandLogo}
              accessibilityIgnoresInvertColors
              style={headerStyles.logoImage}
            />
          </View>
          <View style={headerStyles.brandTextWrap}>
            <Text accessibilityRole="header" style={headerStyles.title}>
              {t('app.name')}
            </Text>
            <Text style={headerStyles.tagline}>{t('home.tagline')}</Text>
          </View>
        </View>
        <Pressable
          accessibilityLabel={languageLabel}
          accessibilityRole="button"
          onPress={() => setLanguage(switchLanguage)}
          style={({ pressed }) => [headerStyles.langPill, pressed && { opacity: 0.8 }]}
        >
          <Text style={headerStyles.langPillText}>{languageLabel}</Text>
        </Pressable>
      </View>
      <Account initialEmailConfirmed={confirmedParam === '1'} />
    </Screen>
  );
}

const headerStyles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: palette.border,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  logoBadge: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#0B251E',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImage: {
    width: 42,
    height: 42,
  },
  brandTextWrap: {
    flex: 1,
    gap: 1,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: palette.text,
    letterSpacing: -0.4,
  },
  tagline: {
    fontSize: 12,
    color: palette.textMuted,
  },
  langPill: {
    backgroundColor: palette.accentSoft,
    borderWidth: 1,
    borderColor: palette.accentBorder,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  langPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.primary,
  },
});
