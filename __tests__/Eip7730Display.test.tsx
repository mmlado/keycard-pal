import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import React from 'react';
import { encodeFunctionData, parseAbiItem, type AbiFunction } from 'viem';

import Eip7730Display, {
  DisplayNodes,
} from '../src/components/SignRequestDetail/eth/DataTabPanel/Eip7730Display';

import * as callDescription from '../src/utils/callDescription';
import * as displayModel from '../src/utils/eip7730/display';
import type {
  DescriptorDisplay,
  DisplayNode,
} from '../src/utils/eip7730/display';
import { setSavedIndex } from '../src/utils/eip7730/lookup';
import {
  BUNDLED_SOURCE_TEXT,
  NOT_REVIEWED_TEXT,
} from '../src/utils/eip7730/source';

jest.mock('../src/components/InfoRow', () => {
  const { Text, View } = require('react-native');
  return ({ label, value, name }: any) => (
    <View testID={`info-${label}`}>
      {name}
      <Text>{`${label}: ${value}`}</Text>
    </View>
  );
});

jest.mock('../src/components/ens/AddressInfoRow.online', () => {
  const { Text, View } = require('react-native');
  return ({ label, value, ens = true, name }: any) => (
    <View testID={`address-${label}`}>
      {name}
      <Text>{`${label}: ${value}${ens ? '' : ' (no ENS)'}`}</Text>
    </View>
  );
});

jest.mock('../src/utils/buildConfig', () => ({ INTERNET_ENABLED: false }));

const mockNavigate = jest.fn();

jest.mock('../src/navigation/navigationRef', () => ({
  navigationRef: {
    isReady: () => true,
    navigate: (...args: unknown[]) => mockNavigate(...args),
  },
}));

jest.mock('../src/hooks/useTokenImagesEnabled.online', () => ({
  __esModule: true,
  default: () => false,
}));

const USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const RECIPIENT = '0xD3CDa913deb6F4967B2eF3Aa68F5a843da74c4Ef';
const transfer = encodeFunctionData({
  abi: [
    parseAbiItem(
      'function transfer(address to, uint256 amount)',
    ) as AbiFunction,
  ],
  args: [RECIPIENT, 1_500_000n],
});

const display = (overrides: Partial<DescriptorDisplay>): DescriptorDisplay => ({
  heading: 'Send',
  interpolated: false,
  source: true,
  review: NOT_REVIEWED_TEXT,
  nodes: [],
  ...overrides,
});

describe('Eip7730Display', () => {
  it('draws a text row through InfoRow and an address row through AddressInfoRow, with its token, ENS choice, caption and warnings', () => {
    const nodes: DisplayNode[] = [
      { kind: 'text', label: 'Amount', value: '1.5', warnings: ['Watch it'] },
      {
        kind: 'address',
        label: 'Spender',
        value: RECIPIENT,
        ens: false,
        token: { symbol: 'USDC', decimals: 6 },
        caption: 'The address signing this',
        warnings: [],
      },
    ];
    render(<DisplayNodes nodes={nodes} />);
    expect(
      within(screen.getByTestId('info-Amount')).getByText('Amount: 1.5'),
    ).toBeTruthy();
    expect(screen.getByText('Watch it')).toBeTruthy();
    const spender = screen.getByTestId('address-Spender');
    expect(within(spender).getByText('USDC')).toBeTruthy();
    expect(
      within(spender).getByText(`Spender: ${RECIPIENT} (no ENS)`),
    ).toBeTruthy();
    expect(screen.getByText('The address signing this')).toBeTruthy();
  });

  it("draws headings, titled and untitled blocks, a call's own warning, a token line and a group of rows", () => {
    const row = (label: string): DisplayNode => ({
      kind: 'text',
      label,
      value: 'x',
      warnings: [],
    });
    const nodes: DisplayNode[] = [
      { kind: 'section', title: 'Details' },
      { kind: 'item', title: 'Item 1 of 2', nodes: [row('First')] },
      { kind: 'item', nodes: [row('Second')] },
      { kind: 'warning', text: 'The entry does not fit' },
      { kind: 'token', token: { symbol: 'USDT', decimals: 6 }, warnings: [] },
      {
        kind: 'group',
        rows: [
          { kind: 'text', label: 'Command 1', value: 'Wrap ETH', warnings: [] },
          {
            kind: 'address',
            label: 'recipient (address)',
            value: RECIPIENT,
            ens: true,
            warnings: [],
          },
        ],
      },
    ];
    render(<DisplayNodes nodes={nodes} />);
    for (const text of [
      'Details',
      'Item 1 of 2',
      'First: x',
      'Second: x',
      'The entry does not fit',
      'USDT',
      'Command 1: Wrap ETH',
      `recipient (address): ${RECIPIENT}`,
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
  });

  it('offers to add a token beside its contract and opens the editor with its chain and address', () => {
    render(
      <DisplayNodes
        nodes={[
          {
            kind: 'address',
            label: 'Token contract',
            value: USDT,
            ens: true,
            warnings: [],
            addToken: { chainId: 10, address: USDT },
          },
          { kind: 'text', label: 'Amount', value: '7', warnings: [] },
        ]}
      />,
    );
    expect(screen.getAllByText('Add token')).toHaveLength(1);
    fireEvent.press(screen.getByText('Add token'));
    expect(mockNavigate).toHaveBeenCalledWith('CustomToken', {
      mode: 'add',
      chainId: 10,
      address: USDT,
    });
  });

  it("draws a custom token's caption and warnings under its symbol", () => {
    render(
      <DisplayNodes
        nodes={[
          {
            kind: 'token',
            token: { symbol: 'FOO', decimals: 6, custom: true },
            caption: 'Symbol and decimals added by you',
            warnings: ['Another token uses FOO'],
          },
        ]}
      />,
    );
    expect(screen.getByText('FOO')).toBeTruthy();
    expect(screen.getByText('Symbol and decimals added by you')).toBeTruthy();
    expect(screen.getByText('Another token uses FOO')).toBeTruthy();
  });

  it('heads an entry, says where it came from at the top level, and follows a change of registry', () => {
    render(
      <Eip7730Display display={display({ review: 'Reviewed by Cyfrin' })} />,
    );
    expect(screen.getByText('Send')).toBeTruthy();
    expect(screen.getByText(BUNDLED_SOURCE_TEXT)).toBeTruthy();
    expect(screen.getByText('Reviewed by Cyfrin')).toBeTruthy();
    try {
      act(() =>
        setSavedIndex({
          generatedAt: '2026-10-13T12:00:00.000Z',
          source: 'import',
        }),
      );
      expect(screen.getByText(/^From a registry imported on /)).toBeTruthy();
    } finally {
      act(() => setSavedIndex(null));
    }
  });

  it('leaves the source out below the top level', () => {
    render(<Eip7730Display display={display({ source: false })} />);
    expect(screen.queryByTestId('descriptor-source')).toBeNull();
    expect(screen.getByTestId('descriptor-review')).toBeTruthy();
  });

  it('describes an inner call on its own and draws its entry', () => {
    render(
      <DisplayNodes
        nodes={[
          {
            kind: 'call',
            request: { chainId: 1, contract: USDT, data: transfer, depth: 1 },
          },
        ]}
      />,
    );
    expect(screen.getByText('Send')).toBeTruthy();
    expect(screen.getByText('Amount: 1.5 USDT')).toBeTruthy();
    expect(screen.queryByTestId('descriptor-source')).toBeNull();
  });

  it("describes an entry's inner calls before drawing it", () => {
    render(
      <Eip7730Display
        display={display({
          heading: 'Batch',
          nodes: [
            {
              kind: 'call',
              request: { chainId: 1, contract: USDT, data: transfer, depth: 1 },
            },
          ],
        })}
      />,
    );
    expect(screen.getByText('Batch')).toBeTruthy();
    expect(screen.getByText('Amount: 1.5 USDT')).toBeTruthy();
  });

  it('draws nothing of an entry while a saved slice of its calls is read', async () => {
    setSavedIndex({ generatedAt: '2026-10-12T00:00:00.000Z' });
    try {
      const view = render(
        <Eip7730Display
          display={display({
            heading: 'Batch',
            nodes: [
              {
                kind: 'call',
                request: {
                  chainId: 1,
                  contract: USDT,
                  data: transfer,
                  depth: 1,
                },
              },
            ],
          })}
        />,
      );
      expect(view.toJSON()).toBeNull();
      await act(async () => {});
      expect(screen.getByText('Batch')).toBeTruthy();
      expect(screen.getByText('ERC-20 Transfer')).toBeTruthy();
    } finally {
      act(() => setSavedIndex(null));
    }
  });

  it('describes no call again when it is drawn again, until the registry changes', async () => {
    const nodes = (): DisplayNode[] => [
      {
        kind: 'call',
        request: { chainId: 1, contract: USDT, data: transfer, depth: 1 },
      },
    ];
    const described = jest.spyOn(callDescription, 'describeCall');
    try {
      const view = render(<DisplayNodes nodes={nodes()} />);
      view.rerender(<DisplayNodes nodes={nodes()} />);
      expect(screen.getByText('Amount: 1.5 USDT')).toBeTruthy();
      expect(described).toHaveBeenCalledTimes(1);
      act(() => setSavedIndex({ generatedAt: '2026-10-12T00:00:00.000Z' }));
      await act(async () => {});
      expect(described).toHaveBeenCalledTimes(2);
    } finally {
      act(() => setSavedIndex(null));
      described.mockRestore();
    }
  });

  it('draws nothing for an inner call while its saved slice is read', async () => {
    setSavedIndex({ generatedAt: '2026-10-12T00:00:00.000Z' });
    try {
      const view = render(
        <DisplayNodes
          nodes={[
            {
              kind: 'call',
              request: { chainId: 1, contract: USDT, data: transfer, depth: 1 },
            },
          ]}
        />,
      );
      expect(view.toJSON()).toBeNull();
      // No slice file here, so no entry: the app's own section follows.
      await act(async () => {});
      expect(screen.getByText('ERC-20 Transfer')).toBeTruthy();
    } finally {
      act(() => setSavedIndex(null));
    }
  });

  it('draws nothing for a call the walk left undescribed', () => {
    const walk = jest
      .spyOn(displayModel, 'describeInnerCalls')
      .mockImplementation(nodes => nodes);
    try {
      render(
        <DisplayNodes
          nodes={[
            { kind: 'text', label: 'Amount', value: '7', warnings: [] },
            {
              kind: 'call',
              request: { chainId: 1, contract: USDT, data: transfer, depth: 1 },
            },
          ]}
        />,
      );
      expect(screen.getByText('Amount: 7')).toBeTruthy();
      expect(screen.queryByText(/Transfer|Contract|Data/)).toBeNull();
    } finally {
      walk.mockRestore();
    }
  });
});
