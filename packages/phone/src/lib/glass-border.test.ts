import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGlassBorderCss} from './glass-border';
test('glass border overlay is inert when absent and rejects unsafe images',()=>{
 assert.equal(buildGlassBorderCss(undefined),'');
 assert.equal(buildGlassBorderCss({borderTexture:'javascript:alert(1)'}),'');
});
test('glass border is a masked single ring and excludes every bubble marker',()=>{
 const css=buildGlassBorderCss({borderTexture:'data:image/png;base64,AAAA',borderTextureOpacity:55,borderWidth:3});
 assert.match(css,/mask-composite:exclude/);assert.match(css,/pointer-events:none/);
 assert.match(css,/opacity:0.55/);assert.match(css,/padding:3px/);
 for(const marker of ['.bytelight-message-bubble','.bytelight-theme-user-bubble','.bytelight-theme-comp-bubble','[data-appearance-bubble]'])assert.ok(css.includes(marker));
 assert.match(css,/border-color:transparent!important/);
});
test('glass border preserves patterned border styles',()=>{
 const dotted=buildGlassBorderCss({borderTexture:'data:image/png;base64,AAAA',borderStyle:'dotted',borderWidth:2});
 assert.doesNotMatch(dotted,/border-color:transparent!important/);
 assert.match(dotted,/border-style:dotted!important/);
 assert.equal(buildGlassBorderCss({borderTexture:'https://example.com/x.png'}),'');
});

test('the frame never overrides a surface that is absolute, fixed or sticky',()=>{
 const css=buildGlassBorderCss({borderTexture:'data:image/png;base64,AAAA'});
 assert.match(css,/^@layer base\{:where\(/);
 const unlayered=css.replace(/^@layer base\{[^}]*\}\}/,'');
 assert.doesNotMatch(unlayered,/position:relative/);
});

test('a library picture becomes the border, and a bad id is refused',()=>{
 const css=buildGlassBorderCss({borderTextureAssetId:'0b8f3c3e-1d2a-4c5b-9e6f-7a8b9c0d1e2f',borderWidth:2});
 assert.match(css,/url\("\/api\/theme-assets\/0b8f3c3e-1d2a-4c5b-9e6f-7a8b9c0d1e2f\/file"\)/);
 assert.equal(buildGlassBorderCss({borderTextureAssetId:'../evil'}),'');
});
