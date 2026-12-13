import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAppLocale } from '../src/i18n/app-locale';
import { Account } from '../src/account';
import { Screen, palette } from '../src/ui';

export default function HomeScreen() {
  const { language, setLanguage, t } = useAppLocale();
  const switchLanguage = language === 'en' ? 'bn' : 'en';
  const languageLabel = t(
    language === 'en' ? 'language.switchToBangla' : 'language.switchToEnglish',
  );

  return (
    <Screen>
      <View style={headerStyles.topBar}>
        <View style={headerStyles.brandRow}>
          <View style={headerStyles.logoBadge}>
            <Text style={headerStyles.logoMark}>M</Text>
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
      <Account />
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
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoMark: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.5,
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
