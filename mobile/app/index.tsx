import { useLocalSearchParams } from 'expo-router';

import { Account } from '../src/account';

export default function HomeScreen() {
  const params = useLocalSearchParams<{ confirmed?: string | string[] }>();
  const confirmed = Array.isArray(params.confirmed) ? params.confirmed[0] : params.confirmed;

  return <Account initialEmailConfirmed={confirmed === '1'} />;
}
