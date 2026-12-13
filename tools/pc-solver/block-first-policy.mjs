// First post-feedback experiment: prioritize sliding-block interaction.
// Trial targets are adjustable, not universal rules or learned thresholds.
import {qualityAudit,geometryMetrics,shortestRouteMetrics} from './quality-audit.mjs';
export const blockFirstProfiles=[
 {id:'ordinary-one',depth:1,pieces:4,fixed:1,minShape:2,maxShape:3,min:8,slideBias:0.8,required:[]},
 {id:'ordinary-two',depth:2,pieces:7,fixed:1,minShape:2,maxShape:3,min:10,slideBias:0.8,required:[]},
 {id:'ordinary-three',depth:3,pieces:10,fixed:2,minShape:2,maxShape:3,min:12,slideBias:0.8,required:[]},
 {id:'stone-one',depth:1,pieces:3,fixed:1,minShape:2,maxShape:3,min:8,slideBias:0.8,stones:1,required:['stone-stop']},
 {id:'ice-one',depth:1,pieces:3,fixed:1,minShape:2,maxShape:3,min:8,slideBias:0.8,ice:1,required:['ice-break']},
 {id:'water-two',depth:2,pieces:6,fixed:1,minShape:2,maxShape:3,min:10,slideBias:0.8,waters:1,required:['rise']},
 {id:'cave-one',depth:1,pieces:3,fixed:1,minShape:2,maxShape:3,min:8,slideBias:0.8,caves:1,required:['cave-exit']}
];
export function assessBlockFirst(audit,{minSlides=4,minEssentialMovables=2,maxSameLengthFixed=0,requireSpecialImpact=true}={}){
 const reasons=[];
 const {route,ablation}=audit;
 if(route.status!=='solved')reasons.push('route-unverified');
 else if(route.minimumSlides<minSlides)reasons.push('too-few-necessary-slides');
 const objects=ablation?.objects??[];
 const essential=objects.filter(o=>o.kind==='movable'&&o.immobilized?.status==='longer-or-unsolvable').length;
 if(essential<minEssentialMovables)reasons.push('too-few-proven-movable-roles');
 const sameLengthFixed=objects.filter(o=>o.kind==='fixed'&&o.deletion.status==='same-length').length;
 if(sameLengthFixed>maxSameLengthFixed)reasons.push('fixed-block-removal-audit');
 const sameLengthSpecial=objects.filter(o=>['stone','water','ice','cave'].includes(o.kind)&&
     (o.deletion.status==='same-length'||o.ordinaryReplacement?.status==='same-length')).length;
 if(requireSpecialImpact&&sameLengthSpecial)reasons.push('special-removal-audit');
 const unresolved=objects.filter(o=>['unknown','invalid-initial'].includes(o.deletion.status)).length;
 const unusedMovable=objects.filter(o=>o.kind==='movable'&&o.deletion.status==='same-length'&&o.immobilized?.status==='same-length').length;
 if(unusedMovable)reasons.push('movable-removal-and-immobilization-audit');
 return {accepted:reasons.length===0,reasons,essential,sameLengthFixed,sameLengthSpecial,unresolved,unusedMovable,
   caveat:'Same-length variants are review flags; not equivalence proofs. Invalid starts are unknown.'};
}
export function blockFirstScreen(stage,proof,profile,cap=30000){
 const d=proof.normal.path.length,route=shortestRouteMetrics(stage,d,cap),geometry=geometryMetrics(stage);
 // Cheap necessary-slide test before object-level audits.
 if(route.status!=='solved'||route.minimumSlides<4)return {accepted:false,reasons:[route.status!=='solved'?'route-unverified':'too-few-necessary-slides'],route,geometry};
 const audit=qualityAudit(stage,d,cap);
 return {...assessBlockFirst(audit),audit};
}
