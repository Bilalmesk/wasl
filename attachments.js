// Binary image transfers use one attachment on an existing relay, never a stream of text messages.
import { newCode, RELAYS, WORKER } from './relay.js';
export const IMAGE_MAX = 2 * 1024 * 1024;
const TTL = 3 * 60 * 60 * 1000, META_MAX = 20 * 1024, WIRE_MAX = IMAGE_MAX + META_MAX + 32;
const utf = new TextEncoder(), text = new TextDecoder('utf-8', { fatal: true });
const TYPES = { 'image/png':'png','image/jpeg':'jpg','image/gif':'gif','image/webp':'webp' };
export function imageType(bytes) {
  const starts=(s,offset=0)=>s.every((v,i)=>bytes[offset+i]===v);
  if(starts([137,80,78,71,13,10,26,10])) return 'image/png';
  if(starts([255,216,255])) return 'image/jpeg';
  if(starts([71,73,70,56]) && (bytes[4]===55||bytes[4]===57) && bytes[5]===97) return 'image/gif';
  if(starts([82,73,70,70]) && starts([87,69,66,80],8)) return 'image/webp';
  throw Error('IMAGE_TYPE');
}
function safeName(name,type) {
  const stem=String(name||'image').split(/[\\/]/).at(-1).replace(/\.[^.]*$/,'').replace(/[<>:"|?*\p{Cc}\p{Cf}.]/gu,'_').trim().slice(0,100);
  return (stem||'image')+'.'+TYPES[type];
}
export function packImage({bytes,name,caption=''},now=Date.now()) {
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>IMAGE_MAX)throw Error('IMAGE_SIZE');
  const type=imageType(bytes), meta=utf.encode(JSON.stringify({v:1,name:safeName(name,type),caption,until:now+TTL}));
  if(meta.length>META_MAX || utf.encode(caption).length>16384) throw Error('CAPTION_SIZE');
  const data=new Uint8Array(4+meta.length+bytes.length);
  new DataView(data.buffer).setUint32(0,meta.length); data.set(meta,4); data.set(bytes,4+meta.length);
  return data;
}
export function unpackImage(data,now=Date.now()) {
  if(data.length<5||data.length>WIRE_MAX)throw Error('IMAGE_INVALID');
  const n=new DataView(data.buffer,data.byteOffset,data.byteLength).getUint32(0);
  if(n>META_MAX || n+4>=data.length)throw Error('IMAGE_INVALID');
  const m=JSON.parse(text.decode(data.subarray(4,n+4))), bytes=data.subarray(n+4);
  if(m.v!==1||typeof m.name!=='string'||typeof m.caption!=='string'||!Number.isSafeInteger(m.until)||bytes.length>IMAGE_MAX||utf.encode(m.caption).length>16384)throw Error('IMAGE_INVALID');
  if(now>=m.until)throw Error('IMAGE_EXPIRED');
  const type=imageType(bytes);
  return {bytes,name:safeName(m.name,type),caption:m.caption,type};
}
async function address(code) {
  if(!/^[2346789ACDEFGHJKMNPQRTVWXYZ]{18}$/.test(code)) throw Error('BAD_CODE');
  const raw=await crypto.subtle.importKey('raw',utf.encode(code),'PBKDF2',false,['deriveBits']);
  // Separate an opaque relay address from the encryption key. Do not send the code to a relay.
  const bits=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt:utf.encode('wasl.image.v1'),hash:'SHA-256',iterations:310000},raw,384));
  const key=await crypto.subtle.importKey('raw',bits.subarray(0,32),{name:'AES-GCM'},false,['encrypt','decrypt']);
  return {key,topic:'wasl-img-'+Array.from(bits.subarray(32),v=>v.toString(16).padStart(2,'0')).join('')};
}
async function limited(response,limit) {
  if(!response.ok||Number(response.headers.get('content-length'))>limit)throw Error('IMAGE_DOWNLOAD');
  const reader=response.body.getReader(), chunks=[];
  let size=0;
  try { for(;;){const {done,value}=await reader.read(); if(done)break; size+=value.length;
    if(size>limit){await reader.cancel(); throw Error('IMAGE_SIZE');} chunks.push(value);} }
  finally {reader.releaseLock();}
  const out=new Uint8Array(size);let offset=0;for(const c of chunks){out.set(c,offset);offset+=c.length;}return out;
}
function attachment(row,relay,topic) {
  const a=row?.attachment;
  if(row?.event!=='message'||row.topic!==topic||!a||!Number.isSafeInteger(a.size)||a.size<29||a.size>WIRE_MAX||
    !Number.isSafeInteger(a.expires)||a.expires*1000<=Date.now())return null;
  let u;try{u=new URL(a.url);}catch{return null;}
  if(u.origin!==new URL(relay).origin||u.protocol!=='https:'||u.username||u.password||!/^\/file\/[a-zA-Z0-9._-]+$/.test(u.pathname)||u.search||u.hash)return null;
  return u.href;
}
function options(extra={}){return {credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),...extra};}
export async function putImage(image,{relays=RELAYS,worker=WORKER,fetcher=fetch,onExpiry=()=>{}}={}) {
  const plain=packImage(image),code=newCode()+newCode()+newCode(),{key,topic}=await address(code);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain));
  const body=new Uint8Array(12+ct.length);body.set(iv);body.set(ct,12);
  if(worker){const r=await fetcher(worker+'/image/'+topic,options({method:'PUT',body}));if(r.status===204){onExpiry(Date.now()+TTL);return code;}throw Error('IMAGE_RELAY');}
  for(const relay of relays)try{
    const r=await fetcher(relay+'/'+topic+'?filename=wasl.bin&firebase=no',options({method:'POST',body}));
    if([413,429,507].includes(r.status))throw Error('IMAGE_LIMIT');
    if(r.status>=400&&r.status<500)throw Error('IMAGE_REFUSED');
    const row=JSON.parse(text.decode(await limited(r,16384)));
    if(attachment(row,relay,topic)&&row.attachment.size===body.length){onExpiry(Math.min(Date.now()+TTL,row.attachment.expires*1000));return code;}
  }catch(e){if(e.message==='IMAGE_LIMIT'||e.message==='IMAGE_REFUSED')throw e; /* Next configured relay for connection or capability failures only. */}
  throw Error('IMAGE_RELAY');
}
export async function getImage(code,{relays=RELAYS,worker=WORKER,fetcher=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms))}={}) {
  const {key,topic}=await address(code);
  async function open(wire){
    if(wire.length<29)throw Error('IMAGE_INVALID');
    return unpackImage(new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:wire.subarray(0,12)},key,wire.subarray(12))));
  }
  if(worker){const r=await fetcher(worker+'/image/'+topic,options());if(r.status===404)return null;return open(await limited(r,WIRE_MAX));}
  let empty=true;
  const unavailable=new Set();
  for(let attempt=0;attempt<3;attempt++){
  if(attempt)await pause(attempt*650);
  for(const relay of relays){if(unavailable.has(relay))continue;try{
    const r=await fetcher(relay+'/'+topic+'/json?poll=1&since=all&_='+Date.now(),options());
    const lines=text.decode(await limited(r,65536)).split('\n').filter(Boolean);
    // One attachment per topic and one body read per origin, irrespective of how many rows a server returns.
    for(const line of lines.slice(-8).reverse()){
      const row=JSON.parse(line); if(row.event!=='message')continue; empty=false;
      const url=attachment(row,relay,topic);if(!url)continue;
      const body=await limited(await fetcher(url,options()),WIRE_MAX); if(body.length!==row.attachment.size)throw Error('IMAGE_DOWNLOAD');
      return await open(body);
    }
  }catch{empty=false;unavailable.add(relay);}}
    if(unavailable.size===relays.length)break;
  }
  if(empty)return null; throw Error('IMAGE_DOWNLOAD');
}
// DOM callers create text nodes or anchors; no HTML/Markdown interpretation, URL fetch or auto-navigation.
export function linkParts(value) {
  const parts=[]; let cursor=0;
  for(const match of value.matchAll(/https?:\/\/[^\s<>"'\u0000-\u001f\u007f]+/giu)){
    let token=match[0].replace(/[.,!?;:،؛؟。！？，]+$/u,'');
    for(const [a,b] of [['(',')'],['[',']'],['{','}']]){
      let extra=token.split(b).length-token.split(a).length;
      while(extra-->0&&token.endsWith(b))token=token.slice(0,-1);
    }
    let url;try{url=new URL(token);}catch{continue;}
    if(!['http:','https:'].includes(url.protocol)||!url.hostname||url.username||url.password||/[\\\p{Cf}]/u.test(token))continue;
    if(match.index>cursor)parts.push({text:value.slice(cursor,match.index)});
    parts.push({text:token,href:url.href});cursor=match.index+token.length;
  }
  if(cursor<value.length)parts.push({text:value.slice(cursor)});return parts;
}
