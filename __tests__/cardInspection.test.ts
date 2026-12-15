import {
  describeInspection,
  inspectCard,
  type CardFacts,
  type CardIdentity,
} from '../src/utils/cardInspection';

import {
  blankV3Select,
  filler,
  v3Select,
  v4Select,
} from './selectResponse.testUtils';

const READS = { name: null, genuine: true };

// Status byte: 0x10 initialized, 0x20 LEE mode, low nibble PIN attempts left.
const STATUS_BLANK = 0x00;
const STATUS_BLOCKED = 0x10;
const STATUS_ONE_ATTEMPT = 0x11;
const STATUS_THREE_ATTEMPTS = 0x13;
const STATUS_LEE = 0x33;

function inspected(...args: Parameters<typeof inspectCard>): CardFacts {
  const result = inspectCard(...args);
  if (result === null) {
    throw new Error('card not placed');
  }
  return result;
}

describe('inspectCard', () => {
  it('reads an initialized 3.x card with a key', () => {
    const result = inspected(
      v3Select(0x0301, { keyUID: filler(32), freePairingSlots: 3 }),
      { name: 'Savings', genuine: true },
    );
    expect(result).toEqual({
      generation: '3.1',
      cardKey: '01'.repeat(16),
      initialized: true,
      hasKey: true,
      lee: false,
      applet: '3.1',
      pinAttemptsLeft: null,
      freePairingSlots: 3,
      name: 'Savings',
      genuine: true,
    });
  });

  it('reads an initialized 3.x card with no key', () => {
    const result = inspected(v3Select(0x0301), READS);
    expect(result.initialized).toBe(true);
    expect(result.hasKey).toBe(false);
  });

  it('reads a blank 3.x card without touching the key UID it never sent', () => {
    const result = inspected(blankV3Select(), READS);
    expect(result).toEqual({
      generation: '3.1',
      cardKey: null,
      initialized: false,
      hasKey: false,
      lee: false,
      applet: null,
      pinAttemptsLeft: null,
      freePairingSlots: null,
      name: null,
      genuine: true,
    });
  });

  it('reads a 4.0 card with its PIN attempts and no pairing slots', () => {
    const result = inspected(
      v4Select(0x0400, { status: STATUS_THREE_ATTEMPTS, keyUID: filler(32) }),
      READS,
    );
    expect(result).toMatchObject({
      generation: '4.0',
      cardKey: '01'.repeat(33),
      initialized: true,
      hasKey: true,
      applet: '4.0',
      pinAttemptsLeft: 3,
      freePairingSlots: null,
    });
  });

  it('counts a 4.0 card with 0 attempts as blocked, not as blank', () => {
    expect(
      inspected(v4Select(0x0400, { status: STATUS_BLOCKED }), READS)
        .pinAttemptsLeft,
    ).toBe(0);
  });

  it('gives a blank 4.0 card no PIN attempts, whatever its status nibble says', () => {
    const result = inspected(v4Select(0x0400, { status: STATUS_BLANK }), READS);
    expect(result.initialized).toBe(false);
    expect(result.pinAttemptsLeft).toBeNull();
    expect(result.cardKey).toBe('01'.repeat(33));
  });

  it('reads LEE mode from the status byte', () => {
    const result = inspected(
      v4Select(0x0400, { status: STATUS_LEE, keyUID: filler(32) }),
      READS,
    );
    expect(result.lee).toBe(true);
    expect(result.pinAttemptsLeft).toBe(3);
  });

  it('says a card in LEE mode with no key has nothing to rebuild', () => {
    const result = inspected(v4Select(0x0400, { status: STATUS_LEE }), READS);
    expect(result.hasKey).toBe(false);
    expect(result.lee).toBe(false);
  });

  it('passes the plain reads through', () => {
    const result = inspected(v3Select(0x0301), {
      name: '',
      genuine: false,
    });
    expect(result.name).toBe('');
    expect(result.genuine).toBe(false);
  });

  it('places no card below the floor', () => {
    expect(inspectCard(v3Select(0x0300), READS)).toBeNull();
  });
});

describe('describeInspection', () => {
  describe('headline and actions', () => {
    it('not initialized: Initialize only, no reset', () => {
      const view = describeInspection(inspected(blankV3Select(), READS), null);
      expect(view.headline).toBe('This Keycard is not initialized.');
      expect(view.primary).toEqual({
        id: 'initialize',
        label: 'Initialize this Keycard',
        nfc: false,
      });
      expect(view.quiet.map(a => a.id)).toEqual(['read-another']);
    });

    it('a blank 4.0 card gets the same', () => {
      const view = describeInspection(
        inspected(v4Select(0x0400, { status: STATUS_BLANK }), READS),
        null,
      );
      expect(view.headline).toBe('This Keycard is not initialized.');
      expect(view.primary?.id).toBe('initialize');
    });

    it('set up with no key: Set up a key pair, then Factory reset', () => {
      const view = describeInspection(inspected(v3Select(0x0301), READS), null);
      expect(view.headline).toBe('This Keycard is set up but holds no key.');
      expect(view.primary).toEqual({
        id: 'key-pair',
        label: 'Set up a key pair',
        nfc: false,
      });
      expect(view.quiet.map(a => a.id)).toEqual([
        'factory-reset',
        'read-another',
      ]);
    });

    it('holds a key: Check fingerprint and name with the NFC mark', () => {
      const view = describeInspection(
        inspected(v3Select(0x0301, { keyUID: filler(32) }), READS),
        null,
      );
      expect(view.headline).toBe('This Keycard holds a key.');
      expect(view.primary).toEqual({
        id: 'check-identity',
        label: 'Check fingerprint and name',
        nfc: true,
      });
      expect(view.quiet.map(a => a.id)).toEqual([
        'factory-reset',
        'read-another',
      ]);
    });

    it('4.0 with 0 PIN attempts: Unblock PIN, never the PIN step', () => {
      const view = describeInspection(
        inspected(
          v4Select(0x0400, { status: STATUS_BLOCKED, keyUID: filler(32) }),
          READS,
        ),
        null,
      );
      expect(view.headline).toBe("This Keycard's PIN is blocked.");
      expect(view.primary?.id).toBe('unblock-pin');
      expect(view.quiet.map(a => a.id)).toEqual([
        'factory-reset',
        'read-another',
      ]);
    });

    it('4.0 blocked with no key still offers Unblock PIN', () => {
      const view = describeInspection(
        inspected(v4Select(0x0400, { status: STATUS_BLOCKED }), READS),
        null,
      );
      expect(view.headline).toBe("This Keycard's PIN is blocked.");
      expect(view.primary?.id).toBe('unblock-pin');
    });

    it('only Read another Keycard and Check fingerprint start a tap', () => {
      const withKey = describeInspection(
        inspected(v3Select(0x0301, { keyUID: filler(32) }), READS),
        null,
      );
      const marked = [withKey.primary, ...withKey.quiet]
        .filter(a => a?.nfc)
        .map(a => a?.id);
      expect(marked).toEqual(['check-identity', 'read-another']);
    });

    it('drops the filled button once the PIN step has read the card', () => {
      const identity: CardIdentity = { name: 'Savings', fingerprint: 1 };
      const view = describeInspection(
        inspected(v3Select(0x0301, { keyUID: filler(32) }), READS),
        identity,
      );
      expect(view.primary).toBeNull();
      expect(view.quiet.map(a => a.id)).toEqual([
        'factory-reset',
        'read-another',
      ]);
    });
  });

  describe('notice and caution', () => {
    it('shows the LEE notice for a card in LEE mode that holds a key', () => {
      const view = describeInspection(
        inspected(
          v4Select(0x0400, { status: STATUS_LEE, keyUID: filler(32) }),
          READS,
        ),
        null,
      );
      expect(view.notice).toBe(
        'Its key cannot be rebuilt from a recovery phrase.',
      );
    });

    it('shows no notice on an ordinary card', () => {
      const view = describeInspection(
        inspected(
          v4Select(0x0400, {
            status: STATUS_THREE_ATTEMPTS,
            keyUID: filler(32),
          }),
          READS,
        ),
        null,
      );
      expect(view.notice).toBeNull();
    });

    it('warns above the button at 1 PIN attempt left, key or not', () => {
      const caution =
        '1 PIN attempt left. A wrong PIN blocks this Keycard until you unblock it with the PUK.';
      expect(
        describeInspection(
          inspected(
            v4Select(0x0400, {
              status: STATUS_ONE_ATTEMPT,
              keyUID: filler(32),
            }),
            READS,
          ),
          null,
        ).caution,
      ).toBe(caution);
      expect(
        describeInspection(
          inspected(v4Select(0x0400, { status: STATUS_ONE_ATTEMPT }), READS),
          null,
        ).caution,
      ).toBe(caution);
    });

    it('warns at no other count', () => {
      for (const status of [STATUS_BLOCKED, STATUS_THREE_ATTEMPTS]) {
        expect(
          describeInspection(
            inspected(v4Select(0x0400, { status }), READS),
            null,
          ).caution,
        ).toBeNull();
      }
      expect(
        describeInspection(inspected(v3Select(0x0301), READS), null).caution,
      ).toBeNull();
    });

    // The PIN step changes the card's counter, so the first tap's count is stale.
    it('drops the PIN count and its caution once the PIN step has started', () => {
      const facts = inspected(
        v4Select(0x0400, { status: STATUS_ONE_ATTEMPT, keyUID: filler(32) }),
        READS,
      );
      const before = describeInspection(facts, null);
      const after = describeInspection(facts, null, true);
      expect(before.caution).not.toBeNull();
      expect(before.rows.map(r => r.id)).toContain('pin-attempts');
      expect(after.caution).toBeNull();
      expect(after.rows.map(r => r.id)).not.toContain('pin-attempts');
    });

    it('drops the free pairing slots once the PIN step has started, since it may pair', () => {
      const facts = inspected(v3Select(0x0301, { keyUID: filler(32) }), READS);
      expect(describeInspection(facts, null).rows.map(r => r.id)).toContain(
        'pairing-slots',
      );
      expect(
        describeInspection(facts, null, true).rows.map(r => r.id),
      ).not.toContain('pairing-slots');
    });

    it('keeps the other rows once the PIN step has started', () => {
      const facts = inspected(
        v4Select(0x0400, {
          status: STATUS_THREE_ATTEMPTS,
          keyUID: filler(32),
        }),
        READS,
      );
      expect(describeInspection(facts, null, true).rows.map(r => r.id)).toEqual(
        describeInspection(facts, null)
          .rows.map(r => r.id)
          .filter(id => id !== 'pin-attempts'),
      );
    });
  });

  describe('rows', () => {
    it('3.x: name, applet, free slots and genuine', () => {
      const view = describeInspection(
        inspected(
          v3Select(0x0301, { keyUID: filler(32), freePairingSlots: 4 }),
          { name: 'Savings', genuine: true },
        ),
        null,
      );
      expect(view.rows.map(r => [r.label, r.value])).toEqual([
        ['Name', 'Savings'],
        ['Applet', '3.1'],
        ['Free pairing slots', '4'],
        ['Genuine', 'Yes'],
      ]);
    });

    it('3.x: an empty name reads "No name"', () => {
      const view = describeInspection(
        inspected(v3Select(0x0301), { name: '', genuine: true }),
        null,
      );
      expect(view.rows[0]).toMatchObject({ label: 'Name', value: 'No name' });
    });

    it('3.x: leaves the name out when the card did not give it', () => {
      const view = describeInspection(
        inspected(v3Select(0x0301), { name: null, genuine: true }),
        null,
      );
      expect(view.rows.map(r => r.id)).not.toContain('name');
    });

    it('4.0: PIN attempts and genuine, never a name or pairing slots before the PIN', () => {
      const view = describeInspection(
        inspected(
          v4Select(0x0400, {
            status: STATUS_THREE_ATTEMPTS,
            keyUID: filler(32),
          }),
          READS,
        ),
        null,
      );
      expect(view.rows.map(r => [r.label, r.value])).toEqual([
        ['Applet', '4.0'],
        ['PIN attempts left', '3'],
        ['Genuine', 'Yes'],
      ]);
    });

    it('blank 3.x: genuine only, since it reports no version and has nothing else', () => {
      const view = describeInspection(inspected(blankV3Select(), READS), null);
      expect(view.rows.map(r => r.id)).toEqual(['genuine']);
    });

    it('blank 4.0: applet and genuine, no PIN attempts', () => {
      const view = describeInspection(
        inspected(v4Select(0x0400, { status: STATUS_BLANK }), READS),
        null,
      );
      expect(view.rows.map(r => r.id)).toEqual(['applet', 'genuine']);
    });

    it('leaves the genuine row out when the check could not run', () => {
      const view = describeInspection(
        inspected(v3Select(0x0301), { name: '', genuine: null }),
        null,
      );
      expect(view.rows.map(r => r.id)).not.toContain('genuine');
      expect(view.rows.filter(r => r.warning)).toHaveLength(0);
    });

    it('marks a card that was not verified as a warning', () => {
      const view = describeInspection(
        inspected(v3Select(0x0301), { name: '', genuine: false }),
        null,
      );
      const genuine = view.rows.find(r => r.id === 'genuine');
      expect(genuine).toMatchObject({ value: 'Not verified', warning: true });
      expect(view.rows.filter(r => r.warning)).toHaveLength(1);
    });

    it('after the PIN step: name and fingerprint come first, 4.0 included', () => {
      const view = describeInspection(
        inspected(
          v4Select(0x0400, {
            status: STATUS_THREE_ATTEMPTS,
            keyUID: filler(32),
          }),
          READS,
        ),
        { name: 'Savings', fingerprint: 0xabcdef12 },
      );
      expect(view.rows.map(r => [r.label, r.value])).toEqual([
        ['Name', 'Savings'],
        ['Fingerprint', 'abcdef12'],
        ['Applet', '4.0'],
        ['PIN attempts left', '3'],
        ['Genuine', 'Yes'],
      ]);
    });

    it('after the PIN step: the card read name replaces the earlier one and pads the fingerprint', () => {
      const view = describeInspection(
        inspected(v3Select(0x0301, { keyUID: filler(32) }), {
          name: 'Old',
          genuine: true,
        }),
        { name: '', fingerprint: 0x1f },
      );
      expect(view.rows.filter(r => r.id === 'name')).toEqual([
        { id: 'name', label: 'Name', value: 'No name', warning: false },
      ]);
      expect(view.rows.find(r => r.id === 'fingerprint')?.value).toBe(
        '0000001f',
      );
    });
  });
});
