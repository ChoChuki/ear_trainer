/* One sampler per task, independent of the answer interface. No fixed blocks or quotas. */
(function(root){
'use strict';
const octave=m=>Math.floor(m/12)-1;
const limits={piano:[21,108],violin:[55,88]};
const range=(lo,hi)=>Array.from({length:Math.max(0,hi-lo+1)},(_,i)=>lo+i);
const names=APFocusModel.notes;
const choose=TrainingCore.choose;
// A mixed question keeps one sampled timbre for its entire lifetime.
function drawTimbre(mode,rng=Math.random){return mode==='mixed'?(rng()<.5?'piano':'violin'):mode;}
function pitches(instrument,octaves){const [lo,hi]=limits[instrument];return range(lo,hi).filter(p=>octaves.includes(octave(p)));}
// A selectable octave must contain at least one learning pitch, not just any
// pitch of the instrument. Other-note foils still use the full selected octave.
function apOctaves(instrument,known){const [lo,hi]=limits[instrument];return [...new Set(range(lo,hi).filter(m=>known.includes(m%12)).map(octave))];}
function apPoolValid(pool,known){const pcs=new Set(pool.map(p=>p%12));return pcs.size>=2&&known.length>0&&known.every(pc=>pcs.has(pc));}
function drawAP(pool,known,previous,recent=[],blind=false,label=null){
 // Only an exact MIDI pitch can never be repeated. Split the alternatives
 // before choosing a name: this gives a genuine 10% chance of the same name
 // in another octave whenever both branches exist, even after feedback.
 const legal=pool.filter(m=>m!==previous);
 if(!legal.length)return null;
 const same=Number.isInteger(previous)?legal.filter(m=>m%12===previous%12):[];
 const different=legal.filter(m=>!Number.isInteger(previous)||m%12!==previous%12);
 const candidates=same.length&&(!different.length||Math.random()<.10)?same:different;
 const names=[...new Set(candidates.map(m=>m%12))];
 const target=names.filter(pc=>known.includes(pc)),foil=names.filter(pc=>!known.includes(pc));
 const history=[...recent].reverse();
 const anti=pc=>{const age=history.findIndex(m=>m%12===pc);return age===1?.35:age===2||age===3?.8:1;};
 // Recent labelled notes are a soft preference, not a second prohibition.
 // In particular, a previous question's feedback must not cancel the 10% branch.
 const labelWeight=pc=>Number.isInteger(label)&&label!==previous&&pc===label%12?.35:1;
 let pc;
 if(blind)pc=choose(names,names.map(labelWeight));
 else{
  let run=0;for(const m of history){if(!known.includes(m%12))break;run++;}
  const share=known.length===1?.83:known.length===2?([.86,.77,.67,.54,.42][Math.min(run,4)]):Math.max(.80,known.length/12);
  const group=target.length&&foil.length?(Math.random()<share?target:foil):(target.length?target:foil);
  pc=choose(group,group.map(n=>{const proximity=known.includes(n)?1:Math.min(...known.map(k=>APPitchScience.chromaDistance(n,k)))===1?2:1;return proximity*anti(n)*labelWeight(n);}));
 }
 const choices=candidates.filter(m=>m%12===pc);
 if(blind)return choose(choices);
 return choose(choices,choices.map(m=>{
  const distance=Number.isInteger(previous)&&Math.abs(m-previous)>=13?1.5:1;
  const age=history.indexOf(m);
  return distance*(age>=0&&age<=1?(known.length<=2?.10:.25):age>=2&&age<=3?.65:1);
 }));
}
function rpGroups(lo,hi,min,max,direction,previous=null){
 const groups=[];
 for(const distance of range(min,Math.min(max??hi-lo,hi-lo))){
  for(const dir of direction==='both'?['higher','lower']:[direction]){
   const signed=dir==='higher'?distance:-distance;
   const refs=range(lo+(signed<0?distance:0),hi-(signed>0?distance:0)).filter(r=>!TrainingCore.sameNoteName(r+signed,previous?.target));
   if(refs.length)groups.push({distance,direction:dir,signed,refs});
  }
 }
 return groups;
}
function rpPoolValid(groups){return new Set(groups.flatMap(g=>g.refs.map(r=>(r+g.signed)%12))).size>=2;}
function drawRP(groups,previous){if(!groups.length)return null;const old=previous?.reference==null?null:Math.abs(previous.target-previous.reference);
 const group=choose(groups,groups.map(g=>g.distance===old ? .55 : 1));const reference=choose(group.refs);return {reference,target:reference+group.signed,size:group.distance,direction:group.direction};}
function gradeAP(target,guess,guessOctave,known){const correct=TrainingCore.matchesLearningSet(target%12,guess,known,0,11);
 return {correct,octaveCorrect:known.includes(target%12)&&guess===target%12&&Number.isInteger(guessOctave)?guessOctave===octave(target):null};}
// Review is independent of the question pool: choose real pitches only.
function apReviewPitch(pc,o,lo,hi){
 if(!Number.isInteger(pc)||pc<0||pc>11||!Number.isInteger(o)||o<0||o>8)return null;
 const pitch=12*(o+1)+pc;
 return pitch>=lo&&pitch<=hi?pitch:null;
}
function rpReviewPair(reference,target,distance,lo,hi){
 if(!Number.isInteger(distance)||distance<1||distance>hi-lo)return null;
 const signed=target<reference?-distance:distance;
 const r=Math.max(lo+Math.max(0,-signed),Math.min(hi-Math.max(0,signed),reference));
 return [r,r+signed];
}
root.UnifiedModel={octave,limits,range,names,pitches,apOctaves,apPoolValid,drawAP,rpGroups,rpPoolValid,drawRP,gradeAP,apReviewPitch,rpReviewPair,drawTimbre};
})(typeof window==='undefined'?globalThis:window);
