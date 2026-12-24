// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Two checks mean we have seen her message: a reply from us came after it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markSeen } from './adapter';

type M = Parameters<typeof markSeen>[0][number];
const her = (id: string): M => ({ id, direction: 'inbound', status: 'delivered' } as M);
const us = (id: string, extra: Partial<M> = {}): M => ({ id, direction: 'outbound', status: 'delivered', ...extra } as M);
const statuses = (l: M[]) => l.map((m) => `${m.id}:${m.direction === 'inbound' ? m.status : '-'}`).join(' ');

test('her messages before our reply get two checks, the ones after it one', () => {
  assert.equal(statuses(markSeen([her('a'), her('b'), us('r'), her('c')])), 'a:read b:read r:- c:delivered');
});

test('nothing from us yet: one check', () => {
  assert.equal(statuses(markSeen([her('a')])), 'a:delivered');
});

test('a system line or a Discord reply in the room is not an answer to her', () => {
  const room = markSeen([
    her('a'),
    us('sys', { isSystem: true }),
    us('dc', { discordRoom: { channelId: '1', guildId: null } } as Partial<M>),
  ]);
  assert.equal(statuses(room), 'a:delivered sys:- dc:-');
});

test('a message she sent earlier that we answered stays seen even if she sends more later', () => {
  assert.equal(statuses(markSeen([her('a'), us('r1'), her('b'), us('r2'), her('c')])), 'a:read r1:- b:read r2:- c:delivered');
});
