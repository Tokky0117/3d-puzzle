// Generic quality metrics; callers own proof, gameplay interpretation and calibration.
export function choiceMetrics(counts){
 let sum=0,logSum=0;
 for(const count of counts){if(!Number.isSafeInteger(count)||count<0)throw RangeError('invalid choice count');sum+=count;logSum+=Math.log2(Math.max(1,count));}
 return {meanDistinctChoices:counts.length?sum/counts.length:0,meanLog2Choices:counts.length?logSum/counts.length:0};
}
// Ordered terms retain the caller's exact floating-point addition order.
export function weightedScore(terms){
 let score=0;
 for(const [value,weight] of terms){if(!Number.isFinite(value)||!Number.isFinite(weight))throw RangeError('invalid score term');score+=value*weight;}
 return score;
}
export function scaledLevel(score,reference,referenceLevel=100){
 if(!Number.isFinite(score)||!(reference>0&&Number.isFinite(reference))||!Number.isSafeInteger(referenceLevel)||referenceLevel<1)throw RangeError('invalid calibration');
 return Math.max(1,Math.round(referenceLevel*score/reference));
}
export function ratioCeiling(moves,numerator,denominator){
 if(!Number.isSafeInteger(moves)||moves<0||!Number.isSafeInteger(numerator)||numerator<0||!Number.isSafeInteger(denominator)||denominator<=0||!Number.isSafeInteger(moves*numerator))throw RangeError('invalid ratio');
 return Math.ceil(numerator*moves/denominator);
}
