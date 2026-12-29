import assert from 'node:assert/strict';
import test from 'node:test';
import { IMAGE_MAX, packImage, unpackImage, putImage, getImage, imageType, linkParts } from '../attachments.js';
const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9l5pcAAAAASUVORK5CYII=', 'base64'));
const caption = '  مرحبا\nhttps://example.org/a?q=A&B=1\t🔭  ';
const relay = 'https://ntfy.example';
function localRelay(){
  const rows=new Map(), files=new Map(), calls=[];
  const fetcher=async (url, opts={})=>{
    const u=new URL(url); calls.push([u.href,opts]); assert.equal(u.origin,relay);
    if(opts.method==='POST'){
      assert.ok(opts.body instanceof Uint8Array); assert.doesNotMatch(u.href,/private-photo/);
      const file=relay+'/file/test123.bin'; files.set(file,opts.body);
      const row={event:'message',topic:u.pathname.slice(1),attachment:{url:file,size:opts.body.length,expires:Math.floor(Date.now()/1000)+3600}};
      rows.set(u.pathname,JSON.stringify(row)); return Response.json(row);
    }
    if(u.pathname.startsWith('/file/'))return new Response(files.get(u.href)??null,{status:files.has(u.href)?200:404});
    return new Response(rows.get(u.pathname.replace(/\/json$/,'')) || '');
  };
  return {fetcher,rows,files,calls};
}
test('image envelope preserves original bytes and mixed-language caption; unsupported types and sizes rejected',()=>{
  const now=Date.now(); const packet=packImage({bytes:png,name:'private-photo.png',caption},now);
  const out=unpackImage(packet,now); assert.deepEqual(out.bytes,png); assert.equal(out.caption,caption); assert.equal(out.type,'image/png');
  assert.match(out.name,/\.png$/); assert.throws(()=>unpackImage(packet,now+3*3600e3+1));
  assert.throws(()=>packImage({bytes:new TextEncoder().encode('<svg>'),name:'p.png'})); assert.throws(()=>packImage({bytes:new Uint8Array(IMAGE_MAX+1)}));
  assert.equal(imageType(new Uint8Array([0x47,0x49,0x46,0x38,0x39,0x61])), 'image/gif');
});
test('ciphertext round trip and same-origin download; no code/name/caption in relay request',async()=>{
  const lab=localRelay(), cfg={relays:[relay],fetcher:lab.fetcher,pause:async()=>{}}; const code=await putImage({bytes:png,name:'private-photo.png',caption},cfg);
  assert.match(code,/^[A-Z2-9]{18}$/); assert.ok(!lab.calls[0][0].includes(code)); assert.ok(!Buffer.from(lab.calls[0][1].body).includes(Buffer.from('private-photo')));
  const out=await getImage(code,cfg); assert.deepEqual(out.bytes,png); assert.equal(out.caption,caption);
  const k=[...lab.rows.keys()][0]; const row=JSON.parse(lab.rows.get(k)); row.attachment.url='https://unrelated.example/file/other.bin'; lab.rows.set(k,JSON.stringify(row)); await assert.rejects(getImage(code,cfg)); assert.ok(lab.calls.every(([u])=>new URL(u).origin===relay));
});
test('link boundaries and contents remain exact; no automatic navigation or active markup',()=>{
  const raw='  قبل https://example.org/a_(b).\n<script>plain</script> javascript:alert(1) ftp://bad.test ، بعد  ';
  const parts=linkParts(raw); assert.equal(parts.map(p=>p.text).join(''),raw); assert.deepEqual(parts.filter(p=>p.href).map(p=>p.text),['https://example.org/a_(b)']);
  assert.equal(linkParts('https://a.example/One?x=3#p')[0].href,'https://a.example/One?x=3#p');
  assert.ok(linkParts('https://user:pass@example.org').every(p=>!p.href));
});
test('stops at a relay quota; no attempts to bypass it',async()=>{
  let requests=0;await assert.rejects(putImage({bytes:png,caption},{relays:[relay,'https://second.example'],fetcher:async()=>{requests++;return new Response(null,{status:429});}}),/IMAGE_LIMIT/);
  assert.equal(requests,1);
});
test('self-hosted Worker stores bounded binary data with its own lifetime, no public fallback',async()=>{
  const {default:worker}=await import('../worker/index.js'), db=new Map();let ttl;
  const env={WASL:{get:async k=>db.get(k)??null,put:async(k,v,o)=>{db.set(k,v);ttl=o.expirationTtl;}}};
  const fetcher=(u,opts)=>{assert.equal(new URL(u).origin,relay);return worker.fetch(new Request(u,opts),env);}, cfg={worker:relay,fetcher};
  const code=await putImage({bytes:png,name:'screenshot.png',caption},cfg); const out=await getImage(code,cfg);
  assert.equal(ttl,10800);assert.deepEqual(out.bytes,png);assert.equal(out.caption,caption);assert.ok(![...db.keys()][0].includes(code));
  assert.equal((await worker.fetch(new Request(relay+'/image/wasl-img-'+'0'.repeat(32),{method:'PUT',body:new Uint8Array(IMAGE_MAX+30000)}),env)).status,413);
});
