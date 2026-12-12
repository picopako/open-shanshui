// Silk-scroll hit UVs use the same rectangle table as the artwork. v=1 is top.
export const SCROLL_WIDTH=1200,SCROLL_HEIGHT=400;
export const BUTTONS=Object.freeze([
 {id:'prev',x:88,y:240,w:280,h:98},
 {id:'next',x:460,y:240,w:280,h:98},
 {id:'exit',x:832,y:240,w:280,h:98}
]);
export function hitScroll(u,v){
 if(!Number.isFinite(u)||!Number.isFinite(v))return null;
 const x=u*SCROLL_WIDTH,y=(1-v)*SCROLL_HEIGHT;
 return BUTTONS.find(b=>x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h)?.id??null;
}
export function dwell(now,started,threshold=1250){
 return Number.isFinite(started)?Math.max(0,Math.min(1,(now-started)/threshold)):0;
}
