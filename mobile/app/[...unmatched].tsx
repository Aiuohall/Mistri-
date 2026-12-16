import { Redirect } from 'expo-router';

export default function UnmatchedRouteFallback() {
  return <Redirect href="/" />;
}
