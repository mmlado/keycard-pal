import NativeScanDisplay from '@/native/NativeScanDisplay';

export function raiseScanDisplay(): void {
  NativeScanDisplay?.raise();
}

export function restoreScanDisplay(): void {
  NativeScanDisplay?.restore();
}
