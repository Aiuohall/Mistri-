# Mistri mobile app

Phase 7 adds live job refresh, opt-in push, private job chat, and reviews.
For provider setup and the two-device verification checklist, see
[Phase 7 job engagement](../docs/PHASE_7_SPEC.md).

For a standalone Android build, set `GOOGLE_MAPS_API_KEY` in the build environment.
Restrict the key to Maps SDK for Android and the app's package name and signing
certificate. The key is embedded in the Android binary. See the
[Expo Maps setup instructions](https://docs.expo.dev/versions/v58.0.0/sdk/map-view/).

## Run on a physical phone

### Option 1: Instant preview with Expo Go (same Wi-Fi)

1. Install **Expo Go** on Android (Play Store) or iPhone (App Store) and connect your phone to the same Wi-Fi as your PC.
2. Confirm `mobile/.env` points `EXPO_PUBLIC_API_URL` at your reachable API (for staging: `https://mistri-api-staging.onrender.com`).
3. Run `npm run start --workspace=mobile` from the repository root and scan the QR code or enter the printed `exp://<pc-lan-ip>:8081` URL in Expo Go.

### Option 2: Installable Android APK via EAS Build

Use [mobile/eas.json](eas.json) when testing standalone native maps, background location, and push notifications without your PC running:

```powershell
cd mobile
npx eas-cli login
npx eas-cli build -p android --profile preview
```

Download the finished `.apk` link from Expo onto your Android phone and install it.

### Option 3: iOS Development, Testing & App Store Builds (Works from Windows via EAS Cloud)

No Mac is required to build or distribute the iOS app:

1. **Instant free preview on a real iPhone (Expo Go)**:
   - Install **Expo Go** from the iOS App Store and join the same Wi-Fi as your PC.
   - Run `npm run start --workspace=mobile` from the repo root and scan the QR code with the iPhone Camera app.
   - Supports the full UI, free live OpenStreetMap/Leaflet maps, native Google Maps app handoff (`comgooglemaps://`), foreground call alert sound, and live GPS.

2. **Full native iOS build for physical iPhones (Ad Hoc / Internal Preview — requires an Apple Developer account)**:

   ```powershell
   cd mobile
   npx eas-cli login
   npx eas-cli device:create
   npx eas-cli build -p ios --profile preview
   ```

   EAS runs Xcode in Expo's macOS cloud, signs the `.ipa`, and gives you an installable link for registered iPhones (with full APNs background push sound `new_job_alert.wav` and background CoreLocation tracking).

3. **iOS Simulator build (no Apple Developer account required — for testing on a Mac Simulator)**:

   ```powershell
   cd mobile
   npx eas-cli build -p ios --profile ios-simulator
   ```

4. **TestFlight & App Store release**:
   ```powershell
   cd mobile
   npx eas-cli build -p ios --profile production
   npx eas-cli submit -p ios
   ```

Expo SDK 58, React Native, and Expo Router customer application with English and
Bangla interfaces. Customers can sign in with email/password, add vehicles, request
roadside help using foreground location, view requests, cancel requests that are not completed yet, and
confirm cash payment after completion.

## Run locally

From the repository root:

```powershell
npm install
Copy-Item mobile/.env.example mobile/.env
npm run start --workspace=mobile
```

Fill in the three public values in `mobile/.env`. Use the Supabase publishable key,
never a service-role key. Follow [Supabase setup](../docs/SUPABASE_SETUP.md) for the
project and Email provider. Email confirmation must complete before signing in;
Google sign-in and app redirect handling remain deferred. Restart Expo after changing
environment variables.

`EXPO_PUBLIC_API_URL` must point to the NestJS API, with its migrations applied and
JWT verification configured for the same Supabase project. A physical device needs
the development computer's LAN address rather than `localhost`. For the web app,
include its origin in the backend CORS configuration. Use HTTPS for hosted APIs and
for browser geolocation outside localhost.

Without configuration the application displays a setup notice. After sign-in,
`GET /auth/me` must verify a customer profile before customer screens mount. Browser
sessions stay in memory and require sign-in after reloading; native sessions use
OS-protected SecureStore. Signing out clears the local session and customer state.

## Customer flow

1. Choose English or Bangla, then sign in or create an email account.
2. Choose **Add vehicle**, enter a name, select a vehicle type, and save.
3. Choose **Request help**, select your vehicle, and describe the required service.
4. Choose **Use my current location**, grant foreground permission, review the
   coordinates, and send the request. If permission is denied or positioning fails,
   enable location in device settings and retry. No partial request is sent.
5. Open **My requests**, refresh for updates, and expand **View details** for pickup,
   vehicle registration, assigned mechanic, and available actions. Confirm a
   cancellation or cash-payment action before submitting it.

Expo Router hosts one session-aware screen. Verified `customer` accounts access
requests, nearby mechanic discovery (with `react-native-maps` on native and a list/map
fallback on web), vehicles, and request creation. Verified `mechanic` accounts access
profile setup, online/offline availability with foreground/background location publishing
(`expo-task-manager` + `expo-location`), available-job acceptance, and assigned-job
lifecycle transitions. Both participants receive live job updates and can chat on
assigned jobs. After completion, the conversation becomes read-only and the
customer can review the mechanic. Device push notifications are opt-in.

To provision a test mechanic account locally (after the user signs in once via `/auth/me`):

```powershell
npm run db:set-role --workspace=backend -- mechanic@example.com mechanic
```

## Verification

```powershell
npm run lint --workspace=mobile
npm run test --workspace=mobile
npm run typecheck --workspace=mobile
npm run build --workspace=mobile
```

Component tests mock the Supabase, HTTP, and native-location boundaries. Complete
the following on a configured device before release: email sign-in and session
restoration; vehicle creation; permission denial and retry; request submission;
request refresh and status actions; sign-out; and the same flow in Bangla. Web
export does not verify native permission prompts or native installation.
