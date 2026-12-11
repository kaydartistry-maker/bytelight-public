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
test('glass border accepts private library assets and preserves patterned border styles',()=>{
 const dotted=buildGlassBorderCss({borderTextureAssetId:'opal-123',borderStyle:'dotted',borderWidth:2});
 assert.match(dotted,/\/api\/theme-assets\/opal-123\/file/);
 assert.doesNotMatch(dotted,/border-color:transparent!important/);
 assert.match(dotted,/border-style:dotted!important/);
 assert.equal(buildGlassBorderCss({borderTextureAssetId:'..\/evil'}),'');
});
