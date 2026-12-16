import { useEffect } from 'react';
import { router } from 'expo-router';
import { StyleSheet, Text } from 'react-native';

import { useAppLocale } from '../../src/i18n/app-locale';
import { Button, Card, Heading, Screen, palette, styles } from '../../src/ui';

export default function AuthConfirmScreen() {
  const { t } = useAppLocale();

  useEffect(() => {
    const timer = setTimeout(() => {
      router.replace('/');
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Screen>
      <Card style={confirmStyles.card}>
        <Heading>{t('account.email_confirmed_title')}</Heading>
        <Text style={styles.bodyText}>{t('account.email_confirmed_body')}</Text>
        <Button
          title={t('account.sign_in')}
          variant="primary"
          onPress={() => router.replace('/')}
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
  },
});
