// Shared browser utilities for fixed-screen touch games.
// Keep dialog/textarea single-finger scrolling and text selection available.
export function lockGameViewport(doc=document){
 const win=doc.defaultView;
 const multi=e=>{if(e.touches?.length>1&&e.cancelable)e.preventDefault();};
 const gesture=e=>{if(e.cancelable)e.preventDefault();};
 const wheel=e=>{if((e.ctrlKey||e.metaKey||!e.target?.closest?.('dialog,textarea,select'))&&e.cancelable)e.preventDefault();};
 const touchmove=e=>{if((e.touches?.length>1||!e.target?.closest?.('dialog,textarea,select'))&&e.cancelable)e.preventDefault();};
 const opts={passive:false,capture:true};
 const listeners=[['touchstart',multi],['touchmove',touchmove],['gesturestart',gesture],['gesturechange',gesture],['gestureend',gesture],['wheel',wheel]];
 for(const [type,fn] of listeners)doc.addEventListener(type,fn,opts);
 return ()=>{for(const [type,fn] of listeners)doc.removeEventListener(type,fn,opts);};
}
export async function copyText(text,field){
 // Clipboard permission may be denied in installed mobile web apps.
 try{if(typeof navigator.clipboard?.writeText==='function'){await navigator.clipboard.writeText(text);return true;}}catch{}
 if(!field)return false;
 field.focus();field.select();field.setSelectionRange(0,field.value.length);
 try{return !!field.ownerDocument.execCommand('copy');}catch{return false;}
}
