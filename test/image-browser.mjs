import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
const root=new URL('../',import.meta.url), blob=await fs.readFile(new URL('icons/icon-192.png',root));
const mimes={'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{try {const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
  const file=await fs.readFile(new URL(name,root));res.writeHead(200,{'Content-Type':mimes[name.slice(name.lastIndexOf('.'))]||'application/octet-stream'});res.end(file);
}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/';
const chrome=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const errors=[],rows=new Map(),files=new Map(), labOrigin='https://ntfy.adminforge.de';
let writes=0,delay=0;
async function tab(width){
  const ctx=await chrome.createBrowserContext(), p=await ctx.newPage();await p.setViewport({width,height:800});
  await p.setBypassServiceWorker(true);p.on('pageerror',e=>errors.push(e.message));await p.setRequestInterception(true);
  p.on('request',async r=>{const u=new URL(r.url());if(!u.origin.startsWith('https://ntfy.'))return r.continue();
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'};
    if(r.method()==='OPTIONS')return r.respond({status:200,headers});
    if(r.method()==='POST'&&u.pathname.startsWith('/wasl-img-')){
      writes++; const bytes=Buffer.from((await p.evaluate(()=>window._testWire))||[]);assert.ok(bytes.length>blob.length);
      const url=labOrigin+'/file/test.bin', row={event:'message',topic:u.pathname.slice(1),attachment:{url,size:bytes.length,expires:Math.floor(Date.now()/1000)+3600}};
      files.set(url,bytes);rows.set(u.pathname,JSON.stringify(row));if(delay)await new Promise(r=>setTimeout(r,delay));
      return r.respond({status:200,headers,contentType:'application/json',body:JSON.stringify(row)});
    }
    if(u.pathname.startsWith('/file/'))return r.respond({status:200,headers,body:files.get(u.origin+u.pathname)});
    return r.respond({status:200,headers,body:rows.get(u.pathname.replace(/\/json$/,''))||''});
  });
  await p.evaluateOnNewDocument(()=>{const orig=fetch;window.fetch=(url,options)=>{if(options?.method==='POST'&&options.body instanceof Uint8Array)window._testWire=[...options.body];return orig(url,options);};});
  await p.goto(base,{waitUntil:'domcontentloaded'});return p;
}
// A receiver should be able to find the empty field before it has focus.
async function checkCodeField(page) {
  for (const scheme of ['light', 'dark']) {
    await page.emulateMediaFeatures([{name:'prefers-color-scheme', value:scheme}]);
    const contrast = await page.$eval('#incode', input => {
      function luminance(rgb) {
        const [r,g,b] = rgb.match(/\d+/g).map(n => n/255)
          .map(v => v <= 0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4);
        return 0.2126*r + 0.7152*g + 0.0722*b;
      }
      const style = getComputedStyle(input);
      const edge = luminance(style.borderColor);
      const panel = luminance(getComputedStyle(input.closest('.enter')).backgroundColor);
      if (!input.placeholder || !input.labels.length || !parseFloat(style.borderWidth)) return 0;
      return (Math.max(edge,panel)+0.05)/(Math.min(edge,panel)+0.05);
    });
    assert.ok(contrast >= 3, scheme + ' code field needs a visible boundary');
    await page.click('#lang');
  }
  await page.click('#openbtn');
  assert.ok(await page.$('#incode:focus[aria-invalid="true"]'));
  assert.ok(await page.$('#file-notice[hidden]'), 'code errors stay with the receiver');
}
try{
  const sender=await tab(375), p=await tab(320);const f=await sender.$('input[type=file]');assert.ok(f,'image picker available');
  await checkCodeField(p);
  const message='  مرحبا\nSee https://example.org/a_(b).\n<script>literal</script>\t👍  ';
  await sender.$eval('#text',(el,msg)=>{el.value=msg;el.dispatchEvent(new Event('input',{bubbles:true}));},message);
  await f.uploadFile(fileURLToPath(new URL('icons/icon-192.png',root)));
  await sender.waitForFunction(()=>document.querySelector('#image-preview')?.naturalWidth===192);
  assert.equal(writes,0,'selecting does not transmit');await sender.click('#getcode');
  await sender.waitForFunction(()=>document.querySelector('#code')?.value?.replace(/\s/g,'').length===18);
  const code=(await sender.$eval('#code',el=>el.value)).replace(/\s/g,'');
  await p.type('#incode',code);
  assert.equal(await p.$eval('#incode',el=>el.getAttribute('aria-invalid')), 'false');
  await p.click('#openbtn');await p.waitForFunction(()=>document.querySelector('#received-image')?.naturalWidth===192);
  assert.equal(await p.$eval('#payload',el=>el.textContent),message);assert.equal(await p.$$eval('#payload a',els=>els.length),1);
  assert.equal(await p.$eval('#payload a',el=>el.href),'https://example.org/a_(b)');assert.equal(await p.$('#payload script'),null);
  const got=await p.$eval('#download-image',async a=>({name:a.download,data:[...new Uint8Array(await(await fetch(a.href)).arrayBuffer())]}));assert.equal(got.name,'icon-192.png');assert.deepEqual(Buffer.from(got.data),blob);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await sender.click('#remove-image');await sender.click('#getlink');await sender.waitForSelector('#linkpanel:not([hidden])');
  await p.goto(await sender.$eval('#link',el=>el.value));await p.waitForSelector('#read:not([hidden])');assert.equal(await p.$eval('#payload',el=>el.textContent),message);
  assert.equal(await p.$eval('#download-image',el=>el.hidden),true);assert.equal(writes,1);
  assert.deepEqual(errors,[]);console.log('PASS mobile sender → receiver, original PNG, caption, URL actions, no markup, offline text fragment, no upload on selection, no overflow.');
}finally{await chrome.close();server.close();}
