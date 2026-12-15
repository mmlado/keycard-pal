import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

import QuietButton from '../src/components/QuietButton';
import theme from '../src/theme';

jest.mock('../src/assets/icons', () => require('../__mocks__/iconsMock'));

const { Icons } = require('../src/assets/icons');

// Test ids and text in the order they are drawn.
function drawOrder(node: unknown, out: string[] = []): string[] {
  if (typeof node === 'string') {
    out.push(node);
  } else if (Array.isArray(node)) {
    node.forEach(child => drawOrder(child, out));
  } else if (node && typeof node === 'object') {
    const { props, children } = node as {
      props?: { testID?: string };
      children?: unknown[];
    };
    if (props?.testID) {
      out.push(`#${props.testID}`);
    }
    children?.forEach(child => drawOrder(child, out));
  }
  return out;
}

describe('QuietButton', () => {
  it('shows its label and calls onPress', () => {
    const onPress = jest.fn();
    render(<QuietButton label="Factory reset" onPress={onPress} />);

    fireEvent.press(screen.getByText('Factory reset'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is a button for a screen reader', () => {
    render(<QuietButton label="Factory reset" onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Factory reset' })).toBeTruthy();
  });

  it('draws its icon before the label', () => {
    render(
      <QuietButton
        label="Read another Keycard"
        onPress={jest.fn()}
        icon={Icons.nfcActivate}
      />,
    );

    const drawn = drawOrder(screen.toJSON());

    expect(drawn.indexOf('#icon-nfcActivate')).toBeGreaterThan(-1);
    expect(drawn.indexOf('#icon-nfcActivate')).toBeLessThan(
      drawn.indexOf('Read another Keycard'),
    );
    expect(screen.getByTestId('icon-nfcActivate').props.color).toBe(
      theme.colors.onSurfaceVariant,
    );
  });

  it('draws no icon when none is given', () => {
    render(<QuietButton label="Factory reset" onPress={jest.fn()} />);
    expect(screen.queryByTestId('icon-nfcActivate')).toBeNull();
  });

  it('does not call onPress while disabled, and dims itself', () => {
    const onPress = jest.fn();
    render(
      <QuietButton
        label="Read another Keycard"
        onPress={onPress}
        icon={Icons.nfcActivate}
        disabled
      />,
    );

    fireEvent.press(screen.getByText('Read another Keycard'));

    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByTestId('icon-nfcActivate').props.color).toBe(
      theme.colors.onSurfaceDisabled,
    );
  });
});
