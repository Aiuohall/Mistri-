import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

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
  return (
    <AppLocaleProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }} />
    </AppLocaleProvider>
  );
}

const boundaryStyles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    gap: 12,
    backgroundColor: '#f6f7f3',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#163c32',
  },
  message: {
    fontSize: 14,
    color: '#5a2b1d',
  },
  button: {
    backgroundColor: '#17624e',
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
});
