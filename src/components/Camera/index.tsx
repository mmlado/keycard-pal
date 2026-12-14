import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import NativeCameraView from '@/native/CameraViewNativeComponent';

export interface ReadCodeEvent {
  nativeEvent: {
    codeStringValue: string;
    // Byte-mode payloads only (empty on iOS otherwise). codeStringValue is
    // charset-guessed on Android and nil on iOS for anything that is not valid
    // UTF-8, so binary QRs arrive here.
    codeBytesBase64?: string | null;
  };
}

interface CameraProps {
  style?: StyleProp<ViewStyle>;
  onReadCode?: (event: ReadCodeEvent) => void;
}

export function Camera({ style, onReadCode }: CameraProps) {
  return <NativeCameraView style={style} onReadCode={onReadCode} />;
}
