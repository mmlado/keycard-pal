import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface Spec extends TurboModule {
  getConstants(): {
    INTERNET_ENABLED: boolean;
    WC_PROJECT_ID: string;
  };
}

export default TurboModuleRegistry.get<Spec>('BuildConfig');
