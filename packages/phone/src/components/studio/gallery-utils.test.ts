// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import assert from 'node:assert/strict';
import test from 'node:test';
import { filterGallery, galleryItemToImage, toggleFavorite } from './gallery-utils.js';

const items = [
  galleryItemToImage({ filename: 'a.png', url: '/a', folderId: 'f1', references: ['fern'] }),
  galleryItemToImage({ filename: 'b.png', url: '/b', folderId: 'f2', references: ['fern', 'nim'] }),
  galleryItemToImage({ filename: 'c.png', url: '/c', folderId: null, references: null }),
];

test('no filter shows the whole gallery', () => {
  assert.deepEqual(filterGallery(items, '', '').map((i) => i.id), ['a.png', 'b.png', 'c.png']);
});

test('folder and subject filters narrow the one fetched list', () => {
  assert.deepEqual(filterGallery(items, 'f2', '').map((i) => i.id), ['b.png']);
  assert.deepEqual(filterGallery(items, '', 'fern').map((i) => i.id), ['a.png', 'b.png']);
  assert.deepEqual(filterGallery(items, 'f1', 'nim').map((i) => i.id), []);
});

test('gallery rows map the fields the route really returns', () => {
  const image = galleryItemToImage({
    filename: 'x.mp4', url: '/api/studio/gallery/x.mp4', mediaType: 'video',
    createdAt: '2026-10-23T00:00:00.000Z', folderId: 'f1', references: ['fern'],
  });
  assert.equal(image.id, 'x.mp4');
  assert.equal(image.mediaType, 'video');
  assert.equal(image.folderId, 'f1');
  assert.deepEqual(image.references, ['fern']);
  assert.equal(image.timestamp, Date.parse('2026-10-23T00:00:00.000Z'));
});

test('gallery rows keep the chat message they came from, when there is one', () => {
  const fromChat = galleryItemToImage({ filename: 'a.png', threadId: 't1', messageId: 'm1', threadName: 'Home' });
  assert.equal(fromChat.threadId, 't1');
  assert.equal(fromChat.messageId, 'm1');
  assert.equal(fromChat.threadName, 'Home');
  const loose = galleryItemToImage({ filename: 'b.png', threadId: null, messageId: null, threadName: null });
  assert.equal(loose.threadId, undefined);
  assert.equal(loose.messageId, undefined);
});

test('sound files keep their kind and how they were made', () => {
  const song = galleryItemToImage({ filename: 'snd_1.wav', url: '/s', mediaType: 'audio', sound: { room: 'song', engine: 'openart', prompt: 'ballad' } });
  assert.equal(song.mediaType, 'audio');
  assert.deepEqual(song.sound, { room: 'song', engine: 'openart', prompt: 'ballad' });
  assert.equal(galleryItemToImage({ filename: 'a.png', url: '/a', sound: null }).sound, undefined);
});

test('the Visual, Sound and All chips cut the same one list, folders included', () => {
  const mixed = [
    galleryItemToImage({ filename: 'pic.png', url: '/p', folderId: 'beach' }),
    galleryItemToImage({ filename: 'clip.mp4', url: '/c', mediaType: 'video', folderId: 'beach' }),
    galleryItemToImage({ filename: 'scored.mp4', url: '/v', mediaType: 'video', folderId: 'beach', sound: { room: 'video', engine: 'openart', part: 'video' } }),
    galleryItemToImage({ filename: 'mix.mp3', url: '/m', mediaType: 'audio', folderId: 'beach', sound: { room: 'video', engine: 'openart', part: 'audio' } }),
    galleryItemToImage({ filename: 'song.wav', url: '/s', mediaType: 'audio', sound: { room: 'song', engine: 'openart' } }),
  ];
  assert.deepEqual(filterGallery(mixed, '', '', 'visual').map((i) => i.id), ['pic.png', 'clip.mp4', 'scored.mp4']);
  assert.deepEqual(filterGallery(mixed, '', '', 'sound').map((i) => i.id), ['scored.mp4', 'mix.mp3', 'song.wav']);
  assert.equal(filterGallery(mixed, '', '', 'all').length, 5);
  assert.deepEqual(filterGallery(mixed, 'beach', '', 'sound').map((i) => i.id), ['scored.mp4', 'mix.mp3']);
});

test('a video\'s separate tracks never show as tiles', () => {
  const items = [
    galleryItemToImage({ filename: 'vid_1.mp4', mediaType: 'video', sound: { room: 'video', engine: 'openart', part: 'video', run: 'r' } }),
    galleryItemToImage({ filename: 'snd_2.mp3', mediaType: 'audio', sound: { room: 'video', engine: 'openart', part: 'track', track: 'Music', run: 'r' } }),
  ];
  assert.deepEqual(filterGallery(items, '', '', 'all').map((i) => i.id), ['vid_1.mp4']);
  assert.deepEqual(filterGallery(items, '', '', 'sound').map((i) => i.id), ['vid_1.mp4']);
});

test('hearting adds a creation once, and tapping again takes it off', () => {
  assert.deepEqual(toggleFavorite(['a.png'], 'snd_1.mp3'), ['snd_1.mp3', 'a.png']);
  assert.deepEqual(toggleFavorite(['snd_1.mp3', 'a.png'], 'snd_1.mp3'), ['a.png']);
});
