// A grip is armed by an observed open hand, and must reopen to fire again.
// Ratios are normalized to wrist→index knuckle, not fixed world distances.
export function stepPinch(state,ratio,now){
 if(!Number.isFinite(ratio)||ratio<0||!Number.isFinite(now)){
  return [{...state,trackedAt:-Infinity,armed:false,closed:false},false];
 }
 const prev=now-(state?.trackedAt??-Infinity)>150 ? {...state,armed:false,closed:false} : state;
 if(ratio>=.35)return [{...prev,trackedAt:now,armed:true,closed:false},false];
 if(ratio<=.21&&prev?.armed&&!prev.closed){
  return [{...prev,trackedAt:now,armed:false,closed:true,handledAt:now},true];
 }
 return [{...prev,trackedAt:now},false];
}
export function nativeHandSelectIsDuplicate(state,now){
 return Boolean(state&&Number.isFinite(state.handledAt)&&(now-state.handledAt<=750||(state.closed&&now-state.trackedAt<=150)));
}
