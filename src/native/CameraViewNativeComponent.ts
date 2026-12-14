import type { HostComponent, ViewProps } from 'react-native';
import { codegenNativeComponent } from 'react-native';
import type { CodegenTypes } from 'react-native';

type ReadCodeEvent = Readonly<{
  codeStringValue: string;
  codeBytesBase64?: string | null;
}>;

export interface NativeProps extends ViewProps {
  onReadCode?: CodegenTypes.DirectEventHandler<ReadCodeEvent>;
}

export default codegenNativeComponent<NativeProps>(
  'CameraView',
) as HostComponent<NativeProps>;
