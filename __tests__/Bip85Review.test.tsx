import React from 'react';
import { StyleSheet } from 'react-native';
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';

import Bip85Review, {
  BIP85_INVALID_KEY,
  BIP85_RESULT_EXPLAINER,
} from '../src/components/Bip85Review';
import type { Bip85Format } from '../src/utils/bip85';

import { testPreferences as mockTestPreferences } from './preferences.testUtils';
import { decodeDrawnCode } from './qrImage.testUtils';

let mockCopyEnabled: boolean;
jest.mock('../src/hooks/usePreferences', () => ({
  usePreferences: () => ({
    preferences: mockTestPreferences({ secretCopyEnabled: mockCopyEnabled }),
    setPreference: jest.fn(),
  }),
}));

const mockCopySecret = jest.fn(async (_text: string) => {});
jest.mock('../src/utils/secretClipboard', () => ({
  copySecret: (text: string) => mockCopySecret(text),
}));

jest.mock('react-native-qrcode-svg', () => 'QRCode');

jest.mock('../src/components/BottomActionArea', () => {
  const { View } = require('react-native');
  return ({ children }: any) => (
    <View testID="bottom-action-area">{children}</View>
  );
});

jest.mock('react-native-paper', () => {
  const { Pressable, Text } = require('react-native');
  return {
    MD3DarkTheme: { colors: {} },
    Text,
    Button: ({ children, onPress }: any) => (
      <Pressable onPress={onPress}>
        <Text>{children}</Text>
      </Pressable>
    ),
  };
});

jest.mock('../src/assets/icons', () => require('../__mocks__/iconsMock'));

jest.mock('@react-native-community/blur', () => ({
  BlurView: 'BlurView',
}));

const onDone = jest.fn();
const onShowSeedQr = jest.fn();

function renderReview(format: Bip85Format, entropy: Uint8Array, index = 0) {
  return render(
    <Bip85Review
      format={format}
      index={index}
      entropy={entropy}
      onDone={onDone}
      onShowSeedQr={onShowSeedQr}
    />,
  );
}

async function reveal() {
  await act(async () => {
    fireEvent.press(screen.getByText('Reveal'));
  });
}

const hidden = { includeHiddenElements: true };

describe('Bip85Review', () => {
  beforeEach(() => {
    onDone.mockClear();
    onShowSeedQr.mockClear();
    mockCopySecret.mockClear();
    mockCopyEnabled = false;
  });

  it('keeps its button above the bottom inset in the bottom action area', () => {
    renderReview('words12', new Uint8Array(16));
    expect(
      within(screen.getByTestId('bottom-action-area')).getByText('Reveal'),
    ).toBeTruthy();
  });

  describe('recovery phrase', () => {
    // Sixteen zero bytes are the all-"abandon" phrase that ends in "about".
    const entropy = new Uint8Array(16);

    it('keeps the words from sight and from a screen reader until revealed', async () => {
      renderReview('words12', entropy);
      expect(screen.getByText(BIP85_RESULT_EXPLAINER)).toBeTruthy();
      expect(screen.queryByText('about')).toBeNull();
      expect(
        screen.getByLabelText('12-word BIP39 phrase hidden. Reveal shows it.'),
      ).toBeTruthy();
      expect(screen.UNSAFE_queryAllByType('BlurView' as any)).toHaveLength(1);

      await reveal();

      expect(screen.getByText('about')).toBeTruthy();
      expect(screen.UNSAFE_queryAllByType('BlurView' as any)).toHaveLength(0);
    });

    it('offers the SeedQR once the words are revealed', async () => {
      renderReview('words12', entropy);
      expect(screen.queryByText('Show SeedQR')).toBeNull();

      await reveal();
      fireEvent.press(
        within(screen.getByTestId('bottom-action-area')).getByText(
          'Show SeedQR',
        ),
      );

      expect(onShowSeedQr).toHaveBeenCalledWith(
        Array(11).fill('abandon').concat('about'),
      );
      expect(onDone).not.toHaveBeenCalled();
    });

    it('offers it for 24 words', async () => {
      renderReview('words24', new Uint8Array(32));
      await reveal();
      expect(screen.getByText('Show SeedQR')).toBeTruthy();
    });

    // The SeedQR specification defines 12 and 24 words only.
    it('offers none for 18 words', async () => {
      renderReview('words18', new Uint8Array(24));
      await reveal();
      expect(screen.getByText('Done')).toBeTruthy();
      expect(screen.queryByText('Show SeedQR')).toBeNull();
    });

    it('numbers the words across two columns', () => {
      renderReview('words12', entropy);
      expect(screen.getAllByText('abandon', hidden)).toHaveLength(11);
      expect(screen.getByText('1.', hidden)).toBeTruthy();
      expect(screen.getByText('12.', hidden)).toBeTruthy();
    });
  });

  describe('text', () => {
    it('shows a password as one block that cannot be selected', async () => {
      renderReview('password', new Uint8Array(64));
      await reveal();
      const secret = screen.getByTestId('bip85-secret');
      expect(secret.props.children).toBe('A'.repeat(21));
      expect(secret.props.selectable).toBeFalsy();
    });

    it('offers no SeedQR', async () => {
      renderReview('hex32', new Uint8Array(32));
      await reveal();
      expect(screen.queryByText('Show SeedQR')).toBeNull();
    });

    it('shows hex as it came from the card', async () => {
      renderReview('hex32', new Uint8Array(32).fill(0xab));
      await reveal();
      expect(screen.getByTestId('bip85-secret').props.children).toBe(
        'ab'.repeat(32),
      );
    });
  });

  // Entropy that is a valid key in every format.
  const ENTROPY: [Bip85Format, Uint8Array][] = [
    ['words12', new Uint8Array(16).fill(1)],
    ['words18', new Uint8Array(24).fill(1)],
    ['words24', new Uint8Array(32).fill(1)],
    ['wif', new Uint8Array(32).fill(1)],
    ['xprv', new Uint8Array(64).fill(1)],
    ['hex32', new Uint8Array(32).fill(1)],
    ['hex64', new Uint8Array(64).fill(1)],
    ['password', new Uint8Array(64).fill(1)],
  ];
  const entropyOf = (format: Bip85Format) =>
    ENTROPY.find(([name]) => name === format)![1];

  describe('QR code', () => {
    // Behind a blur it would be hidden, not gone.
    const code = () =>
      screen.queryByTestId('bip85-qr-code', { includeHiddenElements: true });
    const PATH = "m/83696968'/128169'/32'/0'";

    function layOut(width: number, visibleHeight: number, pathBottom: number) {
      fireEvent(screen.getByTestId('bip85-result'), 'layout', {
        nativeEvent: { layout: { width: width + 48, height: visibleHeight } },
      });
      fireEvent(screen.getByText(PATH), 'layout', {
        nativeEvent: {
          layout: { x: 24, y: pathBottom - 16, width, height: 16 },
        },
      });
    }

    it.each(['wif', 'xprv', 'hex32', 'hex64', 'password'] as const)(
      'draws %s exactly as shown, once revealed',
      async format => {
        renderReview(format, entropyOf(format));
        expect(code()).toBeNull();

        await reveal();
        const drawn = decodeDrawnCode(code()!.props as any);
        expect(drawn.text).toBe(
          screen.getByTestId('bip85-secret').props.children,
        );
        expect(drawn.quietModules).toBeGreaterThanOrEqual(4);
      },
    );

    it.each(['words12', 'words18', 'words24'] as const)(
      'draws none for %s',
      async format => {
        renderReview(format, entropyOf(format));
        await reveal();
        expect(code()).toBeNull();
      },
    );

    it('is drawn under the text', async () => {
      renderReview('hex32', entropyOf('hex32'));
      await reveal();
      expect(
        screen
          .getAllByTestId(/^bip85-(secret|qr-code)$/)
          .map(({ props }) => props.testID),
      ).toEqual(['bip85-secret', 'bip85-qr-code']);
    });

    it('draws none for an invalid key', () => {
      renderReview('xprv', new Uint8Array(64));
      expect(code()).toBeNull();
    });

    it('is named to a screen reader without the secret', async () => {
      renderReview('password', entropyOf('password'));
      await reveal();
      expect(screen.getByRole('image').props.accessibilityLabel).toBe(
        'QR code',
      );
    });

    it.each([
      ['the width, with room to spare', 363, 663, 235, 363],
      ['the height left under the path', 363, 663, 307, 316],
      [
        'its smallest size on a small screen, which scrolls',
        312,
        430,
        235,
        240,
      ],
      ['what a phone on its side shows at once', 800, 225, 235, 185],
      ['nothing in a window too low for any code', 363, 30, 235, 0],
    ])('takes %s', async (_, width, visibleHeight, pathBottom, size) => {
      renderReview('hex32', entropyOf('hex32'));
      layOut(width, visibleHeight, pathBottom);
      await reveal();
      expect(code()!.props.size).toBe(size);
    });
  });

  describe('Copy', () => {
    it.each(ENTROPY)(
      'is not there for %s while copying is off',
      async (format, entropy) => {
        renderReview(format, entropy);
        expect(screen.queryByText('Copy')).toBeNull();
        await reveal();
        expect(screen.queryByText('Copy')).toBeNull();
      },
    );

    it.each(['hex32', 'hex64', 'password'] as const)(
      'copies %s as shown, before and after Reveal',
      async format => {
        mockCopyEnabled = true;
        renderReview(format, entropyOf(format));
        const press = () =>
          act(async () => {
            fireEvent.press(
              within(screen.getByTestId('bottom-action-area')).getByText(
                /^Cop(y|ied)$/,
              ),
            );
          });

        await press();
        await reveal();
        await press();

        const shown = screen.getByTestId('bip85-secret').props.children;
        expect(mockCopySecret.mock.calls).toEqual([[shown], [shown]]);
      },
    );

    it('sits above the main button', async () => {
      mockCopyEnabled = true;
      renderReview('password', entropyOf('password'));
      const labels = () =>
        within(screen.getByTestId('bottom-action-area'))
          .getAllByText(/^(Copy|Reveal|Done)$/)
          .map(({ props }) => props.children);

      expect(labels()).toEqual(['Copy', 'Reveal']);
      await reveal();
      expect(labels()).toEqual(['Copy', 'Done']);
    });

    // A wallet's key or phrase never reaches the clipboard, whatever the setting.
    it.each(['words12', 'words18', 'words24', 'wif', 'xprv'] as const)(
      'is never there for %s',
      async format => {
        mockCopyEnabled = true;
        renderReview(format, entropyOf(format));
        expect(screen.queryByText('Copy')).toBeNull();
        await reveal();
        expect(screen.queryByText('Copy')).toBeNull();
      },
    );
  });

  it('shows the path, outside the blur', () => {
    renderReview('xprv', new Uint8Array(64).fill(1), 7);
    expect(screen.getByText("m/83696968'/32'/7'")).toBeTruthy();
  });

  // iOS has no font named monospace, and a password's I, l, 1, O and 0 must stay apart.
  it('sets the secret and the path in a monospace font that iOS has', async () => {
    renderReview('password', new Uint8Array(64));
    await reveal();
    const fontOf = (element: { props: { style: unknown } }) =>
      StyleSheet.flatten(element.props.style as any).fontFamily;
    expect(fontOf(screen.getByTestId('bip85-secret'))).toBe('ui-monospace');
    expect(fontOf(screen.getByText("m/83696968'/707764'/21'/0'"))).toBe(
      'ui-monospace',
    );
  });

  it('leaves on Done', async () => {
    renderReview('words12', new Uint8Array(16));
    await reveal();
    expect(onDone).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getByText('Done'));
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  // BIP85: such bytes are no key, and the user moves on to the next index.
  it('asks for the next index when the bytes are no key', async () => {
    renderReview('wif', new Uint8Array(32));
    expect(screen.getByText(BIP85_INVALID_KEY)).toBeTruthy();
    expect(screen.UNSAFE_queryAllByType('BlurView' as any)).toHaveLength(0);
    expect(screen.queryByText('Reveal')).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText('Done'));
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
