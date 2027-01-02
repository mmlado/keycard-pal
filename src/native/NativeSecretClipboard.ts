import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface Spec extends TurboModule {
  /** `endsAt` is in milliseconds since 1970, 0 for a copy that is never cleared. */
  write(text: string, endsAt: number, localOnly: boolean): Promise<void>;
  /** When this app's own copy is to be cleared; 0 when the clipboard holds none. */
  endsAt(): Promise<number>;
  /** Clears this app's own copy, unless another one with another end time took its place. */
  clear(endsAt: number): Promise<void>;
}

export default TurboModuleRegistry.get<Spec>('SecretClipboard');
