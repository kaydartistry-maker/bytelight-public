import test from 'node:test';
import assert from 'node:assert/strict';
import { splitGifTag } from './gif-tag.js';

test('finds a GIF the picker sent, with or without words before it', () => {
  assert.deepEqual(splitGifTag('[GIF]:https://i.giphy.com/media/x/giphy.gif'), { text: '', url: 'https://i.giphy.com/media/x/giphy.gif' });
  assert.deepEqual(splitGifTag('lol [GIF]:https://media.tenor.com/a.gif'), { text: 'lol', url: 'https://media.tenor.com/a.gif' });
});

test('leaves words that only mention the label alone', () => {
  assert.equal(splitGifTag('a GIF arrives as a link with a label on it (`[GIF]: giphy...`), and nothing opens it'), null);
  assert.equal(splitGifTag('just words'), null);
});

test('keeps words typed after the GIF link', () => {
  assert.deepEqual(splitGifTag('[GIF]:https://i.giphy.com/x.gif lol look at him'), { text: 'lol look at him', url: 'https://i.giphy.com/x.gif' });
  assert.deepEqual(splitGifTag('omg [GIF]:https://media.tenor.com/a.gif same'), { text: 'omg\nsame', url: 'https://media.tenor.com/a.gif' });
});
