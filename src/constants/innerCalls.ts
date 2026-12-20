import { MAX_DESCRIBED_CALLS } from '@/utils/callDescription';

export const TOO_MANY_CALLS_WARNING = `This request holds more than ${MAX_DESCRIBED_CALLS} calls. Every call after the first ${MAX_DESCRIBED_CALLS} is shown as written, not decoded.`;
