import {themeAssetUrl, type GlassSettings} from './glass';

// Existing glass surfaces only. A message can also carry a panel class, so
// exclude all bubble markers explicitly, not merely the usual class list.
const surfaces='body :is(.bytelight-theme-panel,.bytelight-dock,.bytelight-dock-tile,.bytelight-app-tile,.bytelight-glass-button,.bytelight-app-label,.bytelight-field,.bytelight-composer):not(:where(.bytelight-message-bubble,.bytelight-theme-user-bubble,.bytelight-theme-comp-bubble,[data-appearance-bubble],[data-appearance-message],[data-appearance-column],input,textarea,select,img,video,canvas))';
const bounded=(value:unknown,fallback:number,min:number,max:number)=>typeof value==='number'&&Number.isFinite(value)?Math.min(max,Math.max(min,value)):fallback;
export function buildGlassBorderCss(glass?:GlassSettings):string {
 const picture=glass?.borderTexture;
 // A library picture first (served by the house), else the one-off upload,
 // which is normalized to a raster data URL; no remote URL or active SVG.
 const image=themeAssetUrl(glass?.borderTextureAssetId)
  ?? (typeof picture==='string'&&/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(picture)?picture:'');
 if(!image)return '';
 const width=bounded(glass?.borderWidth,1,0,3);
 const opacity=bounded(glass?.borderTextureOpacity,100,0,100)/100;
 const scale=bounded(glass?.borderTextureScale,100,10,400);
 const style=glass?.borderStyle==='dashed'||glass?.borderStyle==='dotted'||glass?.borderStyle==='double'?glass.borderStyle:'solid';
 const colour=style==='solid'?'border-color:transparent!important;':'';
 // The anchor for the frame goes in Tailwind's base layer, so a surface that is
 // absolute, fixed or sticky (the jump-down button, menus, sheets) keeps its
 // own position. Unlayered, it beat every position utility and moved them.
 return `@layer base{:where(${surfaces}){position:relative}}`+`${surfaces}{isolation:isolate;${colour}border-style:${style}!important}`+
 `${surfaces}::before{content:'';position:absolute;inset:0;padding:${width}px;border-radius:inherit;pointer-events:none;z-index:0;background-image:url("${image}");background-size:${scale}%;background-position:center;background-repeat:repeat;opacity:${opacity};-webkit-mask:linear-gradient(#fff 0 0) content-box,linear-gradient(#fff 0 0);mask:linear-gradient(#fff 0 0) content-box,linear-gradient(#fff 0 0);-webkit-mask-composite:xor;mask-composite:exclude}`;
}
