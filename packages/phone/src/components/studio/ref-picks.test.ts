import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cycleRefPick, removeRefPick, refRole } from './ref-picks';

describe('cycleRefPick', () => {
  const none = { people: [], settings: [] };
  const yes = { canBeSetting: true };

  it('cycles off -> person -> setting -> off', () => {
    const a = cycleRefPick(none, 'alpha', yes);
    assert.equal(refRole('alpha', a), 'person');
    const b = cycleRefPick(a, 'alpha', yes);
    assert.equal(refRole('alpha', b), 'setting');
    assert.deepEqual(b.people, []);
    const c = cycleRefPick(b, 'alpha', yes);
    assert.deepEqual(c, none);
  });

  it('allows several settings, up to the cap counting an upload', () => {
    let p = { people: [], settings: ['car', 'room'] };
    p = cycleRefPick({ ...p, people: ['bar'] }, 'bar', yes);
    assert.deepEqual(p.settings, ['car', 'room', 'bar']);
    const full = cycleRefPick({ people: ['x'], settings: ['car', 'room'] }, 'x', { canBeSetting: true, settingsTaken: 1 });
    assert.deepEqual(full, { people: [], settings: ['car', 'room'] }, 'no room: person goes straight to off');
  });

  it('a drawer with no picture skips the setting step', () => {
    const a = cycleRefPick(none, 'empty', { canBeSetting: false });
    assert.deepEqual(cycleRefPick(a, 'empty', { canBeSetting: false }), none);
  });

  it('a full cast sends a new tap straight to setting', () => {
    const p = { people: ['a', 'b'], settings: [] };
    assert.deepEqual(cycleRefPick(p, 'car', { canBeSetting: true, maxPeople: 2 }), { people: ['a', 'b'], settings: ['car'] });
    assert.deepEqual(cycleRefPick(p, 'car', { canBeSetting: false, maxPeople: 2 }), p);
  });

  it('removeRefPick clears either role', () => {
    assert.deepEqual(removeRefPick({ people: ['a'], settings: ['b'] }, 'b'), { people: ['a'], settings: [] });
  });
});
