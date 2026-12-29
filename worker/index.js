/* wasl relay, for anyone who wants the codes on their own account instead of
   a public ntfy instance. Cloudflare Worker + KV, free tier, no card.

   PUT /<CODE>  body: ciphertext, 12h life, refuses to overwrite
   GET /<CODE>  -> ciphertext, or 404
   The page encrypts before it gets here; this only stores bytes. */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,PUT,OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
};
const ALPHABET = '2346789ACDEFGHJKMNPQRTVWXYZ';
const TTL = 43200;
const MAX = 4096;

const IMAGE_MAX_WIRE = 2 * 1024 * 1024 + 20 * 1024 + 32;
async function imageRequest(request,env,key){
  const headers={...CORS,'Cache-Control':'no-store','Content-Type':'application/octet-stream'};
  if(request.method==='GET'){
    const bytes=await env.WASL.get(key,'arrayBuffer');
    return new Response(bytes,{status:bytes===null?404:200,headers});
  }
  if(request.method!=='PUT')return new Response(null,{status:405,headers});
  if(!request.body)return new Response(null,{status:400,headers});
  if(Number(request.headers.get('Content-Length'))>IMAGE_MAX_WIRE)return new Response(null,{status:413,headers});
  if(await env.WASL.get(key,'arrayBuffer')!==null)return new Response(null,{status:409,headers});
  const reader=request.body.getReader(), chunks=[];let total=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;
      if(total>IMAGE_MAX_WIRE){await reader.cancel();return new Response(null,{status:413,headers});}chunks.push(value);}
  }finally{reader.releaseLock();}
  if(total<29)return new Response(null,{status:400,headers});
  const all=new Uint8Array(total);let at=0;for(const c of chunks){all.set(c,at);at+=c.length;}
  await env.WASL.put(key,all.buffer,{expirationTtl:10800});
  return new Response(null,{status:204,headers});
}
function valid(code) {
  if (code.length !== 6) return false;
  for (const ch of code) if (!ALPHABET.includes(ch)) return false;
  return true;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });

    const path=new URL(request.url).pathname;
    if(/^\/image\/wasl-img-[a-f0-9]{32}$/.test(path))return imageRequest(request,env,path.slice(1));
    const code = path.slice(1).toUpperCase();
    if (!valid(code)) return new Response('bad code', { status: 400, headers: CORS });

    if (request.method === 'PUT') {
      const body = await request.text();
      if (!body) return new Response('empty', { status: 400, headers: CORS });
      if (body.length > MAX) return new Response('too long', { status: 413, headers: CORS });
      if (await env.WASL.get(code)) return new Response('taken', { status: 409, headers: CORS });
      await env.WASL.put(code, body, { expirationTtl: TTL });
      return new Response(null, { status: 204, headers: CORS });
    }

    if (request.method === 'GET') {
      const value = await env.WASL.get(code);
      if (value === null) return new Response(null, { status: 404, headers: CORS });
      return new Response(value, {
        headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    return new Response('method not allowed', { status: 405, headers: CORS });
  },
};
