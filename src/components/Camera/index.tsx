import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import NativeCameraView from '@/native/CameraViewNativeComponent';

export interface ReadCodeEvent {
  nativeEvent: {
    codeStringValue: string;
    // A binary QR is only readable here: the string is guessed on Android, nil on iOS.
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
