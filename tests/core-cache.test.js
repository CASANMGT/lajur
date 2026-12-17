import test from 'node:test';
import assert from 'node:assert/strict';
import { byId } from '../src/domain/core.js';

test('byId cache rebuilds on length change and detects in-place replacement at the same length', () => {
  const list = [{ id: 'a', v: 1 }, { id: 'b', v: 2 }];
  assert.equal(byId(list, 'a').v, 1);
  assert.equal(byId(list, 'b').v, 2);

  // Replace an element at the same index without changing array length.
  list[0] = { id: 'a', v: 9 };
  assert.equal(byId(list, 'a').v, 9);

  // Replace an element with a different id at the same length.
  list[1] = { id: 'c', v: 3 };
  assert.equal(byId(list, 'b'), null);
  assert.equal(byId(list, 'c').v, 3);

  // Length change forces a rebuild.
  list.push({ id: 'd', v: 4 });
  assert.equal(byId(list, 'd').v, 4);
  assert.equal(byId(list, 'a').v, 9);
});
