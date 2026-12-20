import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import theme from '@/theme';

import AddressInfoRow from '@/components/ens/AddressInfoRow.online';
import InfoRow from '@/components/InfoRow';
import WithAddToken from '@/components/WithAddToken';

import { useDescriptorSource } from '@/hooks/useDescriptorSource';
import { useRegistryAnswer } from '@/hooks/useRegistryAnswer';

import {
  describeInnerCalls,
  type CallDescriptions,
  type DescriptorDisplay,
  type DisplayNode,
  type DisplayRow,
} from '@/utils/eip7730/display';
import { getSavedIndex, subscribeSavedIndex } from '@/utils/eip7730/lookup';

import TokenSymbolRow from './DecodedCallSection/TokenSymbolRow';
import { ElementBlock, SectionHeader, WarningRow } from './shared';

function Row({ row, padded = true }: { row: DisplayRow; padded?: boolean }) {
  const token = row.token && (
    <TokenSymbolRow token={row.token} style={styles.name} />
  );
  return (
    <>
      <View style={padded ? styles.row : undefined}>
        <WithAddToken place={row.addToken}>
          {row.kind === 'address' ? (
            <AddressInfoRow
              label={row.label}
              value={row.value}
              ens={row.ens}
              name={token}
            />
          ) : (
            <InfoRow label={row.label} value={row.value} name={token} />
          )}
        </WithAddToken>
        {row.caption && <Caption text={row.caption} />}
      </View>
      {row.warnings.map(warning => (
        <WarningRow key={warning} text={warning} />
      ))}
    </>
  );
}

function Caption({ text }: { text: string }) {
  return (
    <Text variant="labelSmall" style={styles.caption}>
      {text}
    </Text>
  );
}

// One walk per review, so the limit counts the calls of every level together.
function useShownNodes(nodes: DisplayNode[]): DisplayNode[] | null {
  const saved = useSyncExternalStore(subscribeSavedIndex, getSavedIndex);
  // Kept per registry, so a parent's re-render describes no call again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const descriptions: CallDescriptions = useMemo(() => new Map(), [saved]);
  const ask = useCallback(
    () => describeInnerCalls(nodes, descriptions),
    [nodes, descriptions],
  );
  return useRegistryAnswer(ask).answer;
}

function Node({ node }: { node: DisplayNode }) {
  switch (node.kind) {
    case 'text':
    case 'address':
      return <Row row={node} />;
    case 'warning':
      return <WarningRow text={node.text} />;
    case 'section':
      return <SectionHeader title={node.title} />;
    case 'item':
      return (
        <ElementBlock title={node.title}>
          <Nodes nodes={node.nodes} />
        </ElementBlock>
      );
    case 'group':
      return (
        <View style={styles.row}>
          {node.rows.map((row, i) => (
            <Row key={`${row.label}-${i}`} row={row} padded={false} />
          ))}
        </View>
      );
    case 'call':
      // describeInnerCalls has replaced every call before anything is drawn.
      return null;
    case 'token':
      return (
        <>
          <TokenSymbolRow token={node.token} />
          {node.caption && <Caption text={node.caption} />}
          {node.warnings.map(warning => (
            <WarningRow key={warning} text={warning} />
          ))}
        </>
      );
    case 'entry':
      return <Entry display={node.display} />;
  }
}

function Nodes({ nodes }: { nodes: DisplayNode[] }) {
  return (
    <>
      {nodes.map((node, i) => (
        <Node key={`${node.kind}-${i}`} node={node} />
      ))}
    </>
  );
}

/** Draws nothing while a saved slice is read. */
export function DisplayNodes({ nodes }: { nodes: DisplayNode[] }) {
  const shown = useShownNodes(nodes);
  return shown && <Nodes nodes={shown} />;
}

function SourceLine() {
  const text = useDescriptorSource();
  return (
    <Text variant="labelSmall" style={styles.source} testID="descriptor-source">
      {text}
    </Text>
  );
}

function Entry({ display }: { display: DescriptorDisplay }) {
  return (
    <View>
      {display.heading && (
        <View style={styles.row}>
          <Text variant="titleSmall" style={styles.heading}>
            {display.heading}
          </Text>
        </View>
      )}
      {display.source && <SourceLine />}
      <Text
        variant="labelSmall"
        style={styles.source}
        testID="descriptor-review"
      >
        {display.review}
      </Text>
      <Nodes nodes={display.nodes} />
    </View>
  );
}

/** Draws nothing while a saved slice is read. */
export default function Eip7730Display({
  display,
}: {
  display: DescriptorDisplay;
}) {
  return <DisplayNodes nodes={[{ kind: 'entry', display }]} />;
}

const styles = StyleSheet.create({
  row: {
    paddingVertical: 8,
  },
  name: {
    paddingVertical: 0,
  },
  caption: {
    color: theme.colors.onSurfaceVariant,
    paddingTop: 4,
  },
  heading: {
    color: theme.colors.primary,
    fontWeight: '600',
  },
  source: {
    color: theme.colors.onSurfaceVariant,
    paddingBottom: 4,
  },
});
