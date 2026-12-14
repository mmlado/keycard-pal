/* istanbul ignore file */
import { Platform } from 'react-native';

import NativeBuildConfig from '@/native/NativeBuildConfig';

const constants = NativeBuildConfig?.getConstants();

// iOS has no offline flavor — internet is always available there
export const INTERNET_ENABLED: boolean =
  Platform.OS === 'android' ? constants?.INTERNET_ENABLED ?? true : true;

export const WC_PROJECT_ID: string = constants?.WC_PROJECT_ID ?? '';
