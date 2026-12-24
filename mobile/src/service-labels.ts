import { useCopy } from './ui';

export const VEHICLE_TYPES = ['car', 'motorcycle', 'cng', 'truck', 'other'] as const;
export const QUICK_ISSUES = [
  { value: 'flat_tire', key: 'ui.issue_flat_tire', icon: 'disc-outline' },
  { value: 'battery', key: 'ui.issue_battery', icon: 'battery-dead-outline' },
  { value: 'engine_start', key: 'ui.issue_engine', icon: 'cog-outline' },
  { value: 'brake_issue', key: 'ui.issue_brake', icon: 'warning-outline' },
  { value: 'towing', key: 'ui.issue_towing', icon: 'link-outline' },
] as const;

/** Turns stored codes such as `flat_tire` into words; anything typed by hand stays as it is. */
export function useServiceLabels() {
  const c = useCopy();
  return {
    issueLabel(value: string) {
      const known = QUICK_ISSUES.find((item) => item.value === value);
      return known ? c(known.key) : value;
    },
    vehicleTypeLabel(value: string) {
      const known = VEHICLE_TYPES.find((type) => type === value);
      return known ? c(`vehicleType.${known}`) : value;
    },
  };
}
