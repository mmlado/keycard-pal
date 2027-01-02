import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import AddressText, { isDisplayAddress } from '../src/components/AddressText';
import theme from '../src/theme';

const initialWindow = { width: 400, height: 800, scale: 2, fontScale: 1 };
let mockWindow = initialWindow;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

describe('AddressText', () => {
  beforeEach(() => {
    mockWindow = initialWindow;
  });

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
    const fitted = (410 / 420) * 0.99;
    const fit = () => {
      render(<AddressText address={address} style={{ fontSize: 14 }} />);
      fireEvent(outer(), 'textLayout', layout([410, 10]));
    };
    const resize = (change: Partial<typeof initialWindow>) => {
      mockWindow = { ...mockWindow, ...change };
      screen.rerender(
        <AddressText address={address} style={{ fontSize: 14 }} />,
      );
    };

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

    describe('when its row gets narrower', () => {
      it('shrinks it further when it wraps again', () => {
        fit();
        fireEvent(outer(), 'textLayout', layout([360, 46]));
        expect(fontSize()).toBeCloseTo(14 * fitted * (360 / 406) * 0.99);
      });

      it('wraps it at full size when one line would need it below the floor', () => {
        fit();
        fireEvent(outer(), 'textLayout', layout([280, 126]));
        expect(fontSize()).toBe(14);
        fireEvent(outer(), 'textLayout', layout([300, 120]));
        expect(fontSize()).toBe(14);
      });

      it('does not fit again from the measurement whose fit wrapped', () => {
        render(<AddressText address={address} style={{ fontSize: 14 }} />);
        fireEvent(outer(), 'textLayout', layout([340, 80]));
        expect(fontSize()).toBeCloseTo(14 * (340 / 420) * 0.99);
        fireEvent(outer(), 'textLayout', layout([333.5, 8.1]));
        expect(fontSize()).toBe(14);
        fireEvent(outer(), 'textLayout', layout([340, 80]));
        expect(fontSize()).toBe(14);
        fireEvent(outer(), 'textLayout', layout([350, 70]));
        expect(fontSize()).toBeCloseTo(14 * (350 / 420) * 0.99);
      });

      it('does not fit again from the measurement a further shrink started from', () => {
        render(<AddressText address={address} style={{ fontSize: 14 }} />);
        fireEvent(outer(), 'textLayout', layout([360, 60]));
        fireEvent(outer(), 'textLayout', layout([353, 8.6]));
        expect(fontSize()).toBeCloseTo(
          14 * (360 / 420) * 0.99 * (353 / 361.6) * 0.99,
        );
        fireEvent(outer(), 'textLayout', layout([352.1, 8.6]));
        expect(fontSize()).toBe(14);
        fireEvent(outer(), 'textLayout', layout([360, 60]));
        expect(fontSize()).toBe(14);
      });

      it('fits it again when its row widens back from a width too narrow for a fit', () => {
        fit();
        fireEvent(outer(), 'textLayout', layout([280, 126]));
        fireEvent(outer(), 'textLayout', layout([280, 140]));
        expect(fontSize()).toBe(14);
        fireEvent(outer(), 'textLayout', layout([410, 10]));
        expect(fontSize()).toBeCloseTo(14 * fitted);
      });

      it('fits it again when its row was narrower only for a moment', () => {
        fit();
        fireEvent(outer(), 'textLayout', layout([280, 126]));
        expect(fontSize()).toBe(14);
        fireEvent(outer(), 'textLayout', layout([410, 10]));
        expect(fontSize()).toBeCloseTo(14 * fitted);
      });
    });

    describe('when its window changes', () => {
      it('measures it again at full size when the window gets wider', () => {
        fit();
        resize({ width: 800 });
        expect(fontSize()).toBe(14);
        fireEvent(outer(), 'textLayout', layout([420]));
        expect(fontSize()).toBe(14);
      });

      it('fits it again to a narrower window', () => {
        fit();
        resize({ width: 360 });
        expect(fontSize()).toBe(14);
        fireEvent(outer(), 'textLayout', layout([360, 60]));
        expect(fontSize()).toBeCloseTo(14 * (360 / 420) * 0.99);
      });

      it('fits it again when a window too narrow for a fit widens back', () => {
        fit();
        resize({ width: 300 });
        fireEvent(outer(), 'textLayout', layout([280, 140]));
        expect(fontSize()).toBe(14);
        resize({ width: 400 });
        fireEvent(outer(), 'textLayout', layout([410, 10]));
        expect(fontSize()).toBeCloseTo(14 * fitted);
      });

      it('fits it again when the window changes and changes back', () => {
        fit();
        resize({ width: 360 });
        resize({ width: 400 });
        expect(fontSize()).toBe(14);
        fireEvent(outer(), 'textLayout', layout([410, 10]));
        expect(fontSize()).toBeCloseTo(14 * fitted);
      });

      it('measures it again at full size when the text size changes', () => {
        fit();
        resize({ fontScale: 1.3 });
        expect(fontSize()).toBe(14);
      });

      it('keeps the fit when only the window height changes', () => {
        fit();
        resize({ height: 500 });
        expect(fontSize()).toBeCloseTo(14 * fitted);
      });

      it('keeps a fit reported before the effects of a window change', () => {
        function WindowReporter({ lines }: { lines?: number[] }) {
          React.useLayoutEffect(() => {
            if (lines) outer().props.onTextLayout(layout(lines));
          }, [lines]);
          return <AddressText address={address} style={{ fontSize: 14 }} />;
        }
        render(<WindowReporter />);
        fireEvent(outer(), 'textLayout', layout([410, 10]));
        mockWindow = { ...mockWindow, width: 360 };
        screen.rerender(<WindowReporter lines={[360, 60]} />);
        expect(fontSize()).toBeCloseTo(14 * (360 / 420) * 0.99);
      });
    });

    describe('when reports arrive together', () => {
      it('keeps a fit the last of them shows on one line', () => {
        render(<AddressText address={address} style={{ fontSize: 14 }} />);
        fireEvent(outer(), 'textLayout', layout([410, 10]));
        act(() => {
          outer().props.onTextLayout(layout([360, 46]));
          outer().props.onTextLayout(layout([406]));
        });
        expect(fontSize()).toBeCloseTo(14 * (410 / 420) * 0.99);
      });

      it('keeps full size when the last of them fits on one line', () => {
        render(<AddressText address={address} style={{ fontSize: 14 }} />);
        act(() => {
          outer().props.onTextLayout(layout([410, 10]));
          outer().props.onTextLayout(layout([420]));
        });
        expect(fontSize()).toBe(14);
      });
    });

    describe('in a row that reports lines like Fabric', () => {
      const reported = new WeakMap<object, string>();
      // A text reports its lines only when they differ from the last it reported.
      const report = (row: number, density = 1000) => {
        const text = outer();
        const size = Math.ceil((fontSize() as number) * density) / density;
        const character = (size / 14) * 10;
        const perLine = Math.min(42, Math.floor(row / character));
        const lines = Array.from(
          { length: Math.ceil(42 / perLine) },
          (_, i) => character * Math.min(perLine, 42 - i * perLine),
        );
        if (reported.get(text) === lines.join()) return false;
        reported.set(text, lines.join());
        fireEvent(text, 'textLayout', layout(lines));
        return true;
      };
      const settle = (row: number, density?: number) => {
        for (let reports = 0; report(row, density); reports++) {
          if (reports > 10) throw new Error(`never settles in a row of ${row}`);
        }
      };

      it('fits it when its report and the window change render together', () => {
        mockWindow = { ...initialWindow, width: 500 };
        render(<AddressText address={address} style={{ fontSize: 14 }} />);
        settle(500);
        act(() => {
          report(410);
          resize({ width: 410 });
        });
        settle(410);
        expect(fontSize()).toBeCloseTo(14 * fitted);
      });

      it.each([341, 344, 351, 358])(
        'keeps it at full size in a row of %s, where whole pixels wrap its fit',
        row => {
          render(<AddressText address={address} style={{ fontSize: 14 }} />);
          settle(row, 2);
          expect(fontSize()).toBe(14);
        },
      );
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
