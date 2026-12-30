const fs = require('fs');
const os = require('os');
const path = require('path');

const { loadDotEnv } = require('../scripts/lib/dotenv');

const KEYS = ['DOTENV_TEST_A', 'DOTENV_TEST_B', 'DOTENV_TEST_C'];

describe('loadDotEnv', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dotenv-'));
  });

  afterEach(() => {
    KEYS.forEach(key => delete process.env[key]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('sets only what the environment does not already set, without quotes', () => {
    process.env.DOTENV_TEST_C = 'shell';
    const file = path.join(dir, '.env');
    fs.writeFileSync(
      file,
      '# comment\n\nNO_SEPARATOR\nDOTENV_TEST_A="quoted value"\nDOTENV_TEST_B = plain \nDOTENV_TEST_C=file\n',
    );
    loadDotEnv(file);
    expect(KEYS.map(key => process.env[key])).toEqual([
      'quoted value',
      'plain',
      'shell',
    ]);
  });

  it('does nothing when there is no file', () => {
    loadDotEnv(path.join(dir, 'missing'));
    expect(process.env.DOTENV_TEST_A).toBeUndefined();
  });
});
