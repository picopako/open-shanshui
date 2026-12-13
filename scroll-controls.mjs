// Coordinates belong to the art and drive the same hit tests.
export const SCROLL_WIDTH=1200,SCROLL_HEIGHT=310;
export const BUTTONS=Object.freeze([
 ['prev','play','fly','next','hide','exit'].map((id,i)=>({id,x:63+i*180,y:135,w:174,h:72})),
 ['back','forward','up','down'].map((id,i)=>({id,x:143+i*231,y:221,w:213,h:66}))
].flat());
export function hitScroll(u,v,fly=false){
 if(!Number.isFinite(u)||!Number.isFinite(v))return null;
 const x=u*SCROLL_WIDTH,y=(1-v)*SCROLL_HEIGHT;
 return BUTTONS.find(b=>(fly||b.y<221)&&x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h)?.id??null;
}
export function dwell(now,started,threshold=1000){
 return Number.isFinite(started)?Math.max(0,Math.min(1,(now-started)/threshold)):0;
}
