import { useMemo } from 'react';

import { displayAmbireTypedData } from '@/utils/ambire/display';
import type { AmbireTypedDataReview } from '@/utils/ambire/typedData';

import { DisplayNodes } from '../Eip7730Display';

export default function AmbireReviewSection({
  special,
  chainId,
}: {
  special: AmbireTypedDataReview;
  chainId: number | undefined;
}) {
  const nodes = useMemo(
    () => displayAmbireTypedData(special, chainId),
    [special, chainId],
  );
  return <DisplayNodes nodes={nodes} />;
}
