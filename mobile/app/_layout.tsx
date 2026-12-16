import { useEffect } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { ensureNotificationChannels } from '../src/alert-sound';
import { warmUpApi } from '../src/api';
import { AppUpdatePrompt } from '../src/app-update';
import { apiUrl } from '../src/auth';
import { AppLocaleProvider } from '../src/i18n/app-locale';

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={boundaryStyles.container}>
      <Text style={boundaryStyles.title}>Mistri encountered an unexpected error</Text>
      <Text style={boundaryStyles.message}>{error.message || 'Please try opening again.'}</Text>
      <Pressable accessibilityRole="button" onPress={retry} style={boundaryStyles.button}>
        <Text style={boundaryStyles.buttonText}>Try again</Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  useEffect(() => {
    void ensureNotificationChannels();
    warmUpApi(apiUrl);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') warmUpApi(apiUrl);
    });
    return () => {
      sub.remove();
    };
  }, []);

  return (
    <AppLocaleProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }} />
      <AppUpdatePrompt />
    </AppLocaleProvider>
  );
}

const boundaryStyles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    gap: 12,
    backgroundColor: '#F4F6F8',
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111827',
  },
  message: {
    fontSize: 14,
    color: '#B91C1C',
  },
  button: {
    backgroundColor: '#0F5C47',
    padding: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
});
