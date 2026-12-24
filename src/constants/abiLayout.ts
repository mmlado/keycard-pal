import type { Misencoding } from '@/utils/abiLayout';

export const MISENCODED_CALL_WARNING: Record<Misencoding, string> = {
  layout:
    'This call is shown as written, not decoded, because its data is not laid out the way an encoder writes it.',
  value:
    'This call is shown as written, not decoded, because one of its values is not one an encoder writes.',
};

export const MISENCODED_INPUT_WARNING: Record<Misencoding, string> = {
  layout:
    'This input is shown as written, not decoded, because its data is not laid out the way an encoder writes it.',
  value:
    'This input is shown as written, not decoded, because one of its values is not one an encoder writes.',
};
