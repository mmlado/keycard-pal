import { readFileSync } from 'fs';
import { join } from 'path';

import { SRC } from './platformGraph.testUtils';

const read = (file: string) =>
  readFileSync(join(SRC, 'navigation', file), 'utf8');

const names = (source: string, pattern: RegExp) =>
  [...source.matchAll(pattern)].map(match => match[1]).sort();

// A release build ignores a route without a screen: its menu entry does nothing.
it('every route has a screen', () => {
  const params = /RootStackParamList = \{\n([\s\S]*?)\n\};/.exec(
    read('types.ts'),
  )![1];
  const routes = names(params, /^ {2}(\w+):/gm);
  expect(routes).toContain('ClipboardSettings');
  expect(
    names(
      read('routes.ts') + read('onlineRoutes.online.ts'),
      /\bname: '(\w+)'/g,
    ),
  ).toEqual(routes);
});
