// Local-only app callback cadence. One sample per XR animation, not per eye.
export function createXRFrameMeter() {
 const bins=new Uint32Array(5001);
 let last=null,intervals=0,total=0,max=0,long=0,over=0;
 return {
  interrupt(){last=null;},
  record(time){
   if(!Number.isFinite(time))return;
   if(last===null){last=time;return;}
   if(time<=last)return;
   const elapsed=time-last;last=time;intervals++;total+=elapsed;max=Math.max(max,elapsed);
   if(elapsed>=50)long++;
   const index=Math.round(elapsed*10);if(index>=bins.length)over++;else bins[index]++;
  },
  report(){
   let rank=Math.ceil(intervals*.95),p95Ms=null;
   if(rank)for(let i=0;i<bins.length;i++){rank-=bins[i];if(rank<=0){p95Ms=i/10;break;}}
   return {intervals,seconds:total/1000,fps:total?1000*intervals/total:null,p95Ms,maxMs:intervals?max:null,atLeast50Ms:long,overflow:over};
  }
 };
}
