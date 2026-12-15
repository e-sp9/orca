// Metro removes the health settings module from official native bundles.
export const PodHealthConnectSection: typeof import('./PodHealthConnectSection').PodHealthConnectSection =
  process.env.EXPO_PUBLIC_ORCA_POD_CHAT === '1'
    ? require('./PodHealthConnectSection.tsx').PodHealthConnectSection
    : () => null
