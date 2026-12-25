import { render, fireEvent, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { Text } from 'react-native';
import { Customer } from '../src/customer';
import { AppLocaleProvider } from '../src/i18n/app-locale';
import { createApi, ApiError, readList, isJob } from '../src/api';
import { MapProvider } from '../src/map/map-provider';

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Balanced: 3 },
}));
jest.mock('../src/map/map-provider', () => ({
  MapProvider: jest.fn(() => null),
}));
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(MapProvider).mockImplementation(({ title }) => <Text>{title}</Text>);
});

const vehicle = { id: 'vehicle-1', label: 'Family car', type: 'car' };
function customerApi() {
  return jest.fn(async (path: string): Promise<unknown> => (path === '/vehicles' ? [vehicle] : []));
}
async function requestForm(api = customerApi()) {
  const ui = await render(
    <AppLocaleProvider initialLanguage="en">
      <Customer api={api} expired={jest.fn()} />
    </AppLocaleProvider>,
  );
  await waitFor(() => expect(ui.getByText('No requests yet.')).toBeOnTheScreen());
  await fireEvent.press(ui.getByRole('button', { name: 'Request help' }));
  await fireEvent.press(ui.getByRole('button', { name: 'Family car' }));
  await fireEvent.changeText(ui.getByLabelText('Service needed'), 'flat_tire');
  await fireEvent.changeText(ui.getByLabelText('Describe the problem'), 'Rear tire is flat');
  return ui;
}

it.each([
  { latitude: NaN, longitude: 90 },
  { latitude: 91, longitude: 90 },
  { latitude: 23, longitude: 181 },
])('rejects invalid native coordinates %j', async (coords) => {
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
  jest
    .mocked(Location.getCurrentPositionAsync)
    .mockResolvedValue({ coords } as Location.LocationObject);
  const ui = await requestForm();
  await fireEvent.press(ui.getByRole('button', { name: 'Use my current location' }));
  await waitFor(() => expect(ui.getByRole('alert')).toHaveTextContent(/Location unavailable/));
  expect(ui.getByRole('button', { name: 'Send request' })).toBeDisabled();
});

it('discards an in-flight location after leaving the request form', async () => {
  let finish!: (location: Location.LocationObject) => void;
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
  jest.mocked(Location.getCurrentPositionAsync).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const ui = await requestForm();
  await fireEvent.press(ui.getByRole('button', { name: 'Use my current location' }));
  await waitFor(() => expect(finish).toBeDefined());
  await fireEvent.press(ui.getByRole('button', { name: 'My requests' }));
  finish({ coords: { latitude: 23.75, longitude: 90.37 } } as Location.LocationObject);
  await waitFor(() => expect(ui.getByRole('button', { name: 'Refresh' })).toBeEnabled());
  await fireEvent.press(ui.getByRole('button', { name: 'Request help' }));
  expect(ui.queryByText(/Pickup coordinates/)).toBeNull();
  expect(ui.getByRole('button', { name: 'Send request' })).toBeDisabled();
});

it('validates request lengths before submission even when input exceeds the native limit', async () => {
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue({
    coords: { latitude: 23.75, longitude: 90.37 },
  } as Location.LocationObject);
  const ui = await requestForm();
  await fireEvent.press(ui.getByRole('button', { name: 'Use my current location' }));
  await waitFor(() => expect(ui.getByRole('button', { name: 'Send request' })).toBeEnabled());
  await fireEvent.changeText(ui.getByLabelText('Service needed'), 'x'.repeat(51));
  expect(ui.getByRole('button', { name: 'Send request' })).toBeDisabled();
  await fireEvent.changeText(ui.getByLabelText('Service needed'), 'flat_tire');
  await fireEvent.changeText(ui.getByLabelText('Describe the problem'), 'x'.repeat(1001));
  expect(ui.getByRole('button', { name: 'Send request' })).toBeDisabled();
});

it('does not claim the request list is empty when loading fails', async () => {
  const api = jest.fn(async () => {
    throw new Error('offline');
  });
  const ui = await render(
    <AppLocaleProvider initialLanguage="en">
      <Customer api={api} expired={jest.fn()} />
    </AppLocaleProvider>,
  );
  await waitFor(() => expect(ui.getByRole('alert')).toBeOnTheScreen());
  expect(ui.queryByText('No requests yet.')).toBeNull();
});
it('adds a vehicle and submits a request only after selecting a pickup', async () => {
  const vehicle = { id: 'vehicle-1', label: 'Family car', type: 'car' };
  let vehicles: object[] = [];
  const api = jest.fn(async (path: string, body?: object) => {
    if (path === '/vehicles' && body) {
      vehicles = [vehicle];
      return vehicle;
    }
    if (path === '/vehicles') return vehicles;
    if (path === '/service-requests/mine') return [];
    return {};
  });
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue({
    coords: { latitude: 23.75, longitude: 90.37 },
  } as Location.LocationObject);
  const ui = await render(
    <AppLocaleProvider initialLanguage="en">
      <Customer api={api} expired={jest.fn()} />
    </AppLocaleProvider>,
  );
  await waitFor(() => expect(ui.getByText('No requests yet.')).toBeOnTheScreen());
  await fireEvent.press(ui.getByRole('button', { name: 'Your vehicles' }));
  await fireEvent.changeText(ui.getByLabelText('Vehicle name'), 'Family car');
  await fireEvent.press(ui.getByRole('button', { name: 'Save vehicle' }));
  await waitFor(() => expect(ui.getByText('Where do you need help?')).toBeOnTheScreen());
  await fireEvent.press(ui.getByRole('button', { name: 'Family car' }));
  await fireEvent.changeText(ui.getByLabelText('Service needed'), 'flat_tire');
  await fireEvent.changeText(ui.getByLabelText('Describe the problem'), 'Rear tire is flat');
  expect(ui.getByRole('button', { name: 'Send request' })).toBeDisabled();
  await fireEvent.press(ui.getByRole('button', { name: 'Use my current location' }));
  await waitFor(() => expect(ui.getByRole('button', { name: 'Send request' })).toBeEnabled());
  await fireEvent.press(ui.getByRole('button', { name: 'Send request' }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/service-requests', {
      vehicleId: 'vehicle-1',
      serviceType: 'flat_tire',
      description: 'Rear tire is flat',
      latitude: 23.75,
      longitude: 90.37,
    }),
  );
});
it('does not send a protected request without a session', async () => {
  const api = createApi('https://example.test', async () => undefined);
  await expect(api('/vehicles')).rejects.toEqual(new ApiError(401));
});
it.each(['denied', 'unavailable'])('allows recovery when location is %s', async (failure) => {
  const api = customerApi();
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValue({ granted: failure !== 'denied' } as Location.LocationPermissionResponse);
  jest.mocked(Location.getCurrentPositionAsync).mockRejectedValue(new Error('Location disabled'));
  const ui = await requestForm(api);
  await fireEvent.press(ui.getByRole('button', { name: 'Use my current location' }));
  await waitFor(() => expect(ui.getByRole('alert')).toHaveTextContent(/Location unavailable/));
  expect(ui.getByRole('button', { name: 'Send request' })).toBeDisabled();
  expect(api.mock.calls.some(([path]) => path === '/service-requests')).toBe(false);
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue({
    coords: { latitude: 23.75, longitude: 90.37 },
  } as Location.LocationObject);
  await fireEvent.press(ui.getByRole('button', { name: 'Use my current location' }));
  await waitFor(() => expect(ui.getByRole('button', { name: 'Send request' })).toBeEnabled());
  expect(ui.queryByRole('alert')).toBeNull();
});

it.each([
  'open',
  'assigned',
  'en_route',
  'arrived',
  'in_progress',
  'completed',
  'paid',
  'cancelled',
])('shows permitted actions and private details for %s requests', async (status) => {
  let currentStatus = status;
  const api = jest.fn(async (path: string) => {
    if (path === '/vehicles') return [vehicle];
    if (path === '/service-requests/mine')
      return [
        {
          id: 'request-1',
          status: currentStatus,
          vehicle: { ...vehicle, registrationNumber: 'PRIVATE-REG' },
          serviceType: 'flat_tire',
          description: 'Private description',
          latitude: 23.75,
          longitude: 90.37,
          mechanic: { displayName: 'Rahim Auto Care' },
        },
      ];
    currentStatus = path.endsWith('/cancel') ? 'cancelled' : 'paid';
    return {};
  });
  const ui = await render(
    <AppLocaleProvider initialLanguage="en">
      <Customer api={api} expired={jest.fn()} />
    </AppLocaleProvider>,
  );
  await waitFor(() => expect(ui.getByRole('button', { name: 'Refresh' })).toBeEnabled());
  await fireEvent.press(ui.getByRole('button', { name: 'My requests' }));
  await waitFor(() => expect(ui.getByText(status.replaceAll('_', ' '))).toBeOnTheScreen());
  expect(ui.queryByText('PRIVATE-REG')).toBeNull();
  expect(ui.queryByText('23.75, 90.37')).toBeNull();
  await fireEvent.press(ui.getByRole('button', { name: 'View details' }));
  expect(ui.getByText('PRIVATE-REG')).toBeOnTheScreen();
  expect(ui.getByText('23.75, 90.37')).toBeOnTheScreen();
  expect(ui.getByText('Rahim Auto Care')).toBeOnTheScreen();
  const cancellable = !['completed', 'paid', 'cancelled'].includes(status);
  if (cancellable || status === 'completed') {
    const action = cancellable ? 'Cancel request' : 'Confirm cash paid';
    await fireEvent.press(ui.getByRole('button', { name: action }));
    expect(api).not.toHaveBeenCalledWith(expect.stringContaining('/request-1/'), {});
    const asksWhy = cancellable && status !== 'open';
    const atPickup = status === 'arrived' || status === 'in_progress';
    expect(Boolean(ui.queryByText('Why are you cancelling?'))).toBe(asksWhy);
    expect(Boolean(ui.queryByText(/support team may call you both/))).toBe(atPickup);
    if (asksWhy) {
      expect(ui.getAllByRole('button', { name: action }).at(-1)!).toBeDisabled();
      await fireEvent.press(ui.getByText('The mechanic asked me to cancel'));
    }
    // The dialog repeats "Cancel request", so its button is the last one.
    await fireEvent.press(
      ui.getAllByRole('button', { name: cancellable ? action : 'Confirm' }).at(-1)!,
    );
    await waitFor(() => expect(ui.getByText(cancellable ? 'cancelled' : 'paid')).toBeOnTheScreen());
    expect(api).toHaveBeenCalledWith(
      '/service-requests/request-1/' + (cancellable ? 'cancel' : 'confirm-cash-payment'),
      asksWhy ? { reason: 'mechanic_asked' } : {},
    );
  } else {
    expect(ui.queryByRole('button', { name: 'Cancel request' })).toBeNull();
    expect(ui.queryByRole('button', { name: 'Confirm cash paid' })).toBeNull();
  }
});

it('expires the customer session when loading returns unauthorized', async () => {
  const expired = jest.fn();
  const api = jest.fn(async () => {
    throw new ApiError(401);
  });
  await render(
    <AppLocaleProvider initialLanguage="en">
      <Customer api={api} expired={expired} />
    </AppLocaleProvider>,
  );
  await waitFor(() => expect(expired).toHaveBeenCalled());
});
it('rejects malformed request lists before rendering', () => {
  expect(() => readList([{ status: 'unknown' }], isJob)).toThrow('Invalid server response');
});

it('discovers nearby online mechanics with map view and privacy-safe distance info', async () => {
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue({
    coords: { latitude: 23.7525, longitude: 90.3742 },
  } as Location.LocationObject);
  const api = jest.fn(async (path: string) => {
    if (path === '/vehicles') return [vehicle];
    if (path === '/service-requests/mine') return [];
    if (path.startsWith('/mechanics/nearby?')) {
      return [
        {
          userId: 'm1',
          displayName: 'Rahim Auto Care',
          bio: 'Dhaka roadside help',
          serviceTypes: ['car', 'motorcycle'],
          distanceMeters: 420,
          locationUpdatedAt: '2026-11-25T10:00:00.000Z',
        },
      ];
    }
    return [];
  });

  const ui = await render(
    <AppLocaleProvider initialLanguage="en">
      <Customer api={api} expired={jest.fn()} />
    </AppLocaleProvider>,
  );
  await waitFor(() => expect(ui.getByText('No requests yet.')).toBeOnTheScreen());
  await fireEvent.press(ui.getByRole('button', { name: 'Nearby mechanics' }));
  await fireEvent.press(ui.getByRole('button', { name: 'Find nearby mechanics' }));

  await waitFor(() => expect(ui.getByText('Rahim Auto Care')).toBeOnTheScreen());
  expect(ui.getByText('Search area around you')).toBeOnTheScreen();
  expect(ui.getByText('420 m away')).toBeOnTheScreen();
  expect(api).toHaveBeenCalledWith(
    '/mechanics/nearby?latitude=23.7525&longitude=90.3742&radiusMeters=50000',
  );
});

it('separates current and previous requests on the My requests page', async () => {
  const api = jest.fn(async (path: string) => {
    if (path === '/vehicles') return [vehicle];
    if (path === '/service-requests/mine') {
      return [
        {
          id: 'req-open',
          status: 'open',
          vehicle,
          serviceType: 'battery',
          description: 'Active battery request',
          latitude: 23.75,
          longitude: 90.37,
          mechanic: null,
          createdAt: '2026-12-05T10:00:00.000Z',
        },
        {
          id: 'req-paid',
          status: 'paid',
          vehicle,
          serviceType: 'flat_tire',
          description: 'Finished tire repair',
          latitude: 23.75,
          longitude: 90.37,
          mechanic: { displayName: 'Dhaka Test Garage' },
          paidAt: '2026-12-05T14:20:00.000Z',
        },
      ];
    }
    return [];
  });

  const ui = await render(
    <AppLocaleProvider initialLanguage="en">
      <Customer api={api} expired={jest.fn()} />
    </AppLocaleProvider>,
  );
  await waitFor(() => expect(ui.getByText('open')).toBeOnTheScreen());
  // The home page only shows what is still going on.
  expect(ui.queryByText('paid')).toBeNull();
  await fireEvent.press(ui.getByRole('button', { name: 'My requests' }));

  expect(ui.getByText('Current')).toBeOnTheScreen();
  expect(ui.getByText('Previous')).toBeOnTheScreen();
  expect(ui.getByText('open')).toBeOnTheScreen();
  expect(ui.getByText('Mechanic: Dhaka Test Garage')).toBeOnTheScreen();
  expect(ui.getByText('paid')).toBeOnTheScreen();
  expect(ui.getAllByRole('button', { name: 'Cancel request' })).toHaveLength(1);
});

const openJob = {
  id: 'req-open',
  status: 'open',
  vehicle,
  serviceType: 'battery',
  description: 'Battery is dead',
  latitude: 23.75,
  longitude: 90.37,
  mechanic: null,
};
const BUSY_VEHICLE =
  'This vehicle already has a request in progress. Finish or cancel it before sending another.';

it('blocks a second request for a vehicle that already has one', async () => {
  const bike = { id: 'vehicle-2', label: 'Bike', type: 'motorcycle' };
  const api = jest.fn(async (path: string) =>
    path === '/vehicles' ? [vehicle, bike] : path === '/service-requests/mine' ? [openJob] : {},
  );
  const ui = await render(
    <AppLocaleProvider initialLanguage="en">
      <Customer api={api} expired={jest.fn()} />
    </AppLocaleProvider>,
  );
  await waitFor(() => expect(ui.getByText('open')).toBeOnTheScreen());
  await fireEvent.press(ui.getByRole('button', { name: 'Request help' }));
  // The free vehicle is chosen first.
  expect(ui.getByRole('button', { name: 'Bike' })).toBeSelected();
  expect(ui.queryByText(BUSY_VEHICLE)).toBeNull();

  await fireEvent.press(ui.getByRole('button', { name: 'Family car' }));
  expect(ui.getByText(BUSY_VEHICLE)).toBeOnTheScreen();
  expect(ui.getByRole('button', { name: 'Send request' })).toBeDisabled();
  await fireEvent.press(ui.getByRole('button', { name: 'See that request' }));
  expect(ui.getByText('Battery is dead')).toBeOnTheScreen();
});

it('explains a refused duplicate that was sent from another phone', async () => {
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue({
    coords: { latitude: 23.75, longitude: 90.37 },
  } as Location.LocationObject);
  let refused = false;
  const api = jest.fn(async (path: string) => {
    if (path === '/vehicles') return [vehicle];
    if (path === '/service-requests/mine') return refused ? [openJob] : [];
    refused = true;
    throw new ApiError(409);
  });
  const ui = await requestForm(api);
  await fireEvent.press(ui.getByRole('button', { name: 'Use my current location' }));
  await waitFor(() => expect(ui.getByRole('button', { name: 'Send request' })).toBeEnabled());
  await fireEvent.press(ui.getByRole('button', { name: 'Send request' }));
  await waitFor(() => expect(ui.getByRole('alert')).toHaveTextContent(BUSY_VEHICLE));
  expect(ui.getByRole('button', { name: 'See that request' })).toBeOnTheScreen();
});

it('auto-selects the saved vehicle and shows clear hints until all fields are ready', async () => {
  const api = customerApi();
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue({
    coords: { latitude: 23.75, longitude: 90.37 },
  } as Location.LocationObject);

  const ui = await render(
    <AppLocaleProvider initialLanguage="en">
      <Customer api={api} expired={jest.fn()} />
    </AppLocaleProvider>,
  );
  await waitFor(() => expect(ui.getByText('No requests yet.')).toBeOnTheScreen());
  await fireEvent.press(ui.getByRole('button', { name: 'Request help' }));

  expect(ui.getByText('Select a quick issue or enter the service needed above.')).toBeOnTheScreen();
  await fireEvent.changeText(ui.getByLabelText('Service needed'), 'flat_tire');
  expect(ui.getByText('Describe the problem above before sending.')).toBeOnTheScreen();
  await fireEvent.changeText(ui.getByLabelText('Describe the problem'), 'Tire flat near Mirpur');
  expect(ui.getByText('Tap "Use my current location" above to set your pickup.')).toBeOnTheScreen();
  await fireEvent.press(ui.getByRole('button', { name: 'Use my current location' }));
  await waitFor(() => expect(ui.getByRole('button', { name: 'Send request' })).toBeEnabled());
});
