import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

// #566 Compose passes only the keys compose.yaml names: a key that is only in .env never reaches the api container.
const read = (name: string) => readFile(new URL(`../../${name}`, import.meta.url), 'utf8');

/** Keys of .env.example the api container does not get, with the reason. */
const notForApi = new Map([
  ['POSTGRES_DB', 'the db service; the api gets DATABASE_URL'],
  ['POSTGRES_USER', 'the db service; the api gets DATABASE_URL'],
  ['POSTGRES_PASSWORD', 'the db service; the api gets DATABASE_URL'],
  ['PRICE_SOURCE', 'local only: the production image refuses the fake prices'],
]);
/** Keys compose.yaml sets itself instead of taking them from .env. */
const setByCompose = new Set(['DATABASE_URL', 'PORT']);

async function exampleKeys() {
  const text = await read('.env.example');
  const keys = [...text.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((match) => String(match[1]));
  assert.ok(keys.length > 0, '.env.example has no keys');
  return keys;
}

/** The environment of the api service in compose.yaml, by key. */
async function apiEnvironment() {
  const text = (await read('compose.yaml')).replaceAll('\r\n', '\n');
  const block = /^ {2}api:\n(?:(?: {3,}.*)?\n)*? {4}environment:\n((?: {6}.*\n)+)/m.exec(text)?.[1];
  assert.ok(block, 'compose.yaml has no api environment');
  return new Map(
    [...block.matchAll(/^ {6}([A-Z][A-Z0-9_]*): *(.*)$/gm)].map((match) => [
      String(match[1]),
      String(match[2]),
    ]),
  );
}

test('every key in .env.example reaches the api container or is listed as not for it', async () => {
  const environment = await apiEnvironment();
  const missing = (await exampleKeys()).filter((key) => {
    if (notForApi.has(key) || (setByCompose.has(key) && environment.has(key))) return false;
    return !environment.get(key)?.startsWith(`\${${key}:-`);
  });
  assert.deepEqual(missing, []);
});

test('.env.example names each key once, so a filled-in value is not overridden by a later empty one', async () => {
  const keys = await exampleKeys();
  assert.deepEqual(
    keys.filter((key, index) => keys.indexOf(key) !== index),
    [],
  );
});
