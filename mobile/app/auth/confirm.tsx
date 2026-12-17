import { useEffect } from 'react';
import { router } from 'expo-router';
import { Image, StyleSheet, Text, View } from 'react-native';

import brandLogo from '../../assets/icon.png';

import { useAppLocale } from '../../src/i18n/app-locale';
import { Button, Card, Heading, Screen, palette, styles } from '../../src/ui';

export default function AuthConfirmScreen() {
  const { t } = useAppLocale();

  useEffect(() => {
    const timer = setTimeout(() => {
      router.replace('/?confirmed=1');
    }, 800);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Screen>
      <Card style={confirmStyles.card}>
        <View style={confirmStyles.logoWrap}>
          <Image
            source={brandLogo}
            accessibilityIgnoresInvertColors
            style={confirmStyles.logoImage}
          />
        </View>
        <Heading>{t('account.email_confirmed_title')}</Heading>
        <Text style={styles.bodyText}>{t('account.email_confirmed_body')}</Text>
        <Button
          title={t('account.sign_in')}
          variant="primary"
          onPress={() => router.replace('/?confirmed=1')}
        />
      </Card>
    </Screen>
  );
}

const confirmStyles = StyleSheet.create({
  card: {
    marginTop: 24,
    padding: 20,
    borderColor: palette.accentBorder,
    alignItems: 'center',
  },
  logoWrap: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: '#0B251E',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  logoImage: {
    width: 64,
    height: 64,
  },
});
