import { SCHEMA_2_1_0 } from '../src/utils/eip7730/schema';

import schema from './fixtures/eip7730/specs/erc7730-v2.1.0.schema.json';

type Node = Record<string, unknown>;

// JSON pointers in the schema are `#/$format/field`; the fixture is read as data.
function at(pointer: string): Node {
  return pointer
    .replace(/^#\//, '')
    .split('/')
    .reduce<Node>((node, key) => node[key] as Node, schema as Node);
}

const keysOf = (node: Node) => Object.keys(node.properties as Node);
const sorted = (list: readonly string[]) => [...new Set(list)].sort();
const enumOf = (node: Node) => node.enum as string[];

describe('the ERC-7730 2.1.0 table', () => {
  it('lists the keys the schema defines at each place the app reads', () => {
    const contract = at('#/$context/contract/properties/contract');
    const eip712 = at('#/$context/EIP712/properties/eip712');
    const formats = at('#/$display/main/properties/formats');
    const { main: metadataMain, ...metadataParts } = at('#/$metadata');
    expect(sorted(SCHEMA_2_1_0.root)).toEqual(sorted(keysOf(schema as Node)));
    expect(sorted(SCHEMA_2_1_0.context)).toEqual(
      sorted([
        ...keysOf(at('#/$context/main')),
        ...keysOf(at('#/$context/contract')),
        ...keysOf(at('#/$context/EIP712')),
      ]),
    );
    expect(sorted(SCHEMA_2_1_0.contract)).toEqual(sorted(keysOf(contract)));
    expect(sorted(SCHEMA_2_1_0.eip712)).toEqual(sorted(keysOf(eip712)));
    // `maps` is defined beside `main` but not listed in it.
    expect(sorted(SCHEMA_2_1_0.metadata)).toEqual(
      sorted([...keysOf(metadataMain as Node), ...Object.keys(metadataParts)]),
    );
    expect(sorted(SCHEMA_2_1_0.display)).toEqual(
      sorted(keysOf(at('#/$display/main'))),
    );
    expect(sorted(SCHEMA_2_1_0.entry)).toEqual(
      sorted(keysOf(formats.additionalProperties as Node)),
    );
    expect(sorted(SCHEMA_2_1_0.group)).toEqual(
      sorted(keysOf(at('#/$display/fieldGroup'))),
    );
    expect(sorted(SCHEMA_2_1_0.encryption)).toEqual(
      sorted(keysOf(at('#/$format/encryptionParameters'))),
    );
    expect(sorted(SCHEMA_2_1_0.mapReference)).toEqual(
      sorted(keysOf(at('#/$format/mapReference'))),
    );
  });

  it('lists the keys of a field, a reference and its params', () => {
    const field = at('#/$format/field');
    const conditions = field.allOf as Node[];
    const params = conditions.flatMap(c =>
      c.then ? Object.keys((c.then as Node).properties as Node) : [],
    );
    expect(sorted(SCHEMA_2_1_0.field)).toEqual(
      sorted([
        ...keysOf(field),
        ...keysOf(at('#/$display/reference')),
        ...params,
      ]),
    );
  });

  it('lists every format with the params the schema gives it', () => {
    const names = (at('#/$format/names').anyOf as Node[]).map(
      n => n.const as string,
    );
    const given: Record<string, string[]> = Object.fromEntries(
      names.map(name => [name, []]),
    );
    for (const condition of at('#/$format/field').allOf as Node[]) {
      const format = (
        (condition.if as Node | undefined)?.properties as Node | undefined
      )?.format as Node | undefined;
      if (!format) continue;
      const ref = (((condition.then as Node).properties as Node).params as Node)
        .$ref as string;
      given[format.const as string] = keysOf(at(ref));
    }
    expect(
      Object.fromEntries(
        Object.entries(SCHEMA_2_1_0.params).map(([k, v]) => [k, sorted(v)]),
      ),
    ).toEqual(
      Object.fromEntries(Object.entries(given).map(([k, v]) => [k, sorted(v)])),
    );
  });

  it('lists the values of every enumeration the app checks', () => {
    const rules = at('#/$format/rules').oneOf as Node[];
    expect(sorted(SCHEMA_2_1_0.visible)).toEqual(sorted(enumOf(rules[0])));
    expect(sorted(SCHEMA_2_1_0.visibleRule)).toEqual(sorted(keysOf(rules[1])));
    expect(sorted(SCHEMA_2_1_0.iteration)).toEqual(
      sorted(enumOf(at('#/$display/fieldGroup/properties/iteration'))),
    );
    expect(sorted(SCHEMA_2_1_0.dateEncoding)).toEqual(
      sorted(enumOf(at('#/$format/dateParameters/properties/encoding'))),
    );
    for (const format of [
      'addressNameParameters',
      'interoperableAddressNameParameters',
    ]) {
      expect(sorted(SCHEMA_2_1_0.addressTypes)).toEqual(
        sorted(enumOf(at(`#/$format/${format}/properties/types/items`))),
      );
    }
  });
});
