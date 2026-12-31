import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import AddressText, { isDisplayAddress } from '../src/components/AddressText';
import theme from '../src/theme';

describe('AddressText', () => {
  it('recognizes Ethereum and Bitcoin addresses', () => {
    expect(isDisplayAddress('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBe(
      true,
    );
    expect(isDisplayAddress('bc1qpncfjnresszndse506zmvjya05xcs6493cm8xf')).toBe(
      true,
    );
    expect(isDisplayAddress('0xa9059cbb')).toBe(false);
  });

  it('renders Ethereum addresses in alternating four-character chunks after the prefix', () => {
    const address = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
    const { UNSAFE_getAllByType } = render(<AddressText address={address} />);

    expect(screen.getByText(address)).toBeTruthy();

    const spans = UNSAFE_getAllByType(Text).filter(
      span => typeof span.props.children === 'string',
    );
    expect(spans.map(span => span.props.children)).toEqual([
      '0x',
      'd8dA',
      '6BF2',
      '6964',
      'aF9D',
      '7eEd',
      '9e03',
      'E534',
      '15D3',
      '7aA9',
      '6045',
    ]);
    expect(StyleSheet.flatten(spans[0].props.style).color).toBe(
      theme.colors.onSurfaceMuted,
    );
    expect(StyleSheet.flatten(spans[1].props.style).color).toBe(
      theme.colors.onSurface,
    );
    expect(StyleSheet.flatten(spans[2].props.style).color).toBe(
      theme.colors.onSurfaceSubtle,
    );
    expect(StyleSheet.flatten(spans[1].props.style).fontWeight).toBe('600');
    expect(
      StyleSheet.flatten(spans[1].props.style).backgroundColor,
    ).toBeUndefined();
    expect(StyleSheet.flatten(spans[2].props.style).fontWeight).toBeUndefined();
    expect(
      StyleSheet.flatten(spans[2].props.style).backgroundColor,
    ).toBeUndefined();
  });

  describe('fitting an Ethereum address to one line', () => {
    const address = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
    const other = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
    const layout = (widths: number[]) => ({
      nativeEvent: { lines: widths.map(width => ({ width })) },
    });
    const outer = (value = address) => screen.getByText(value);
    const fontSize = (value = address) =>
      StyleSheet.flatten(outer(value).props.style).fontSize;

    // Fabric can report a layout before the effects of a render no user event started.
    function Reporter({ value }: { value?: string }) {
      React.useLayoutEffect(() => {
        if (value) outer(value).props.onTextLayout(layout([410, 10]));
      }, [value]);
      return value ? (
        <AddressText address={value} style={{ fontSize: 14 }} />
      ) : null;
    }

    it('shrinks an address that wraps by a character', () => {
      render(<AddressText address={address} style={{ fontSize: 14 }} />);
      fireEvent(outer(), 'textLayout', layout([410, 10]));
      expect(fontSize()).toBeCloseTo(14 * (410 / 420) * 0.99);
    });

    it('keeps a fit reported before its mount effects run', () => {
      render(<Reporter />);
      screen.rerender(<Reporter value={address} />);
      expect(fontSize()).toBeCloseTo(14 * (410 / 420) * 0.99);
    });

    it('keeps a fit reported before the effects of an address change', () => {
      render(<Reporter />);
      screen.rerender(<Reporter value={address} />);
      screen.rerender(<Reporter value={other} />);
      expect(fontSize(other)).toBeCloseTo(14 * (410 / 420) * 0.99);
    });

    it('starts a new address at full size', () => {
      render(<AddressText address={address} style={{ fontSize: 14 }} />);
      fireEvent(outer(), 'textLayout', layout([410, 10]));
      screen.rerender(<AddressText address={other} style={{ fontSize: 14 }} />);
      expect(fontSize(other)).toBe(14);
    });

    it('measures an address again when it comes back', () => {
      render(<AddressText address={address} style={{ fontSize: 14 }} />);
      fireEvent(outer(), 'textLayout', layout([410, 10]));
      screen.rerender(<AddressText address={other} style={{ fontSize: 14 }} />);
      fireEvent(outer(other), 'textLayout', layout([420]));
      screen.rerender(
        <AddressText address={address} style={{ fontSize: 14 }} />,
      );
      expect(fontSize()).toBe(14);
      fireEvent(outer(), 'textLayout', layout([380, 40]));
      expect(fontSize()).toBeCloseTo(14 * (380 / 420) * 0.99);
    });

    it('keeps wrapping when one line would need it much smaller', () => {
      render(<AddressText address={address} style={{ fontSize: 14 }} />);
      fireEvent(outer(), 'textLayout', layout([200, 200, 20]));
      expect(fontSize()).toBe(14);
    });

    it('leaves an address that fits alone', () => {
      render(<AddressText address={address} />);
      fireEvent(outer(), 'textLayout', layout([380]));
      expect(fontSize()).toBeUndefined();
    });

    it('leaves a Bitcoin address wrapping', () => {
      const btc = 'bc1qpncfjnresszndse506zmvjya05xcs6493cm8xf';
      render(<AddressText address={btc} style={{ fontSize: 14 }} />);
      fireEvent(screen.getByText(btc), 'textLayout', layout([300, 20]));
      expect(
        StyleSheet.flatten(screen.getByText(btc).props.style).fontSize,
      ).toBe(14);
    });
  });
});
