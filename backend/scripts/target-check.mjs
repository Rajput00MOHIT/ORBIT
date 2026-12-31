import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.__DEV__ = true;
process.env.EXPO_PUBLIC_ORBIT_MODE = 'mock';
process.env.EXPO_PUBLIC_MOCK_URL = 'http://127.0.0.1:4100';
const {resolveTarget, checkMode} = await import('../../apps/apiTarget.ts');
test('mock and live origins are separate',()=>{
 assert.equal(resolveTarget('live','https://api.example.org/',false).origin,'https://api.example.org');
 assert.equal(resolveTarget('mock','http://10.0.2.2:4100',true).mock,true);
 assert.throws(()=>resolveTarget('live','',false));
 assert.throws(()=>resolveTarget('live','http://10.0.2.2:4100',false));
 assert.throws(()=>resolveTarget('mock','https://api.example.org',true));
 assert.throws(()=>resolveTarget('mock','http://127.0.0.1:4100',false));
 assert.throws(()=>resolveTarget('unknown','https://api.example.org',false));
});
test('a live response cannot be consumed as mock data',()=>{
 assert.throws(()=>checkMode(new Response('')));
 checkMode(new Response('',{headers:{'x-orbit-mode':'mock'}}));
});
test('each mobile client accepts its configured server and never retries a second origin',async()=>{
 const clients=[
   (await import('../../apps/business-app/src/api.ts')).businessApi,
   (await import('../../apps/buyer-app/src/api.ts')).apiRequest,
   (await import('../../apps/rider-app/src/api.ts')).riderApi,
   (await import('../../apps/store-floor-app/src/api.ts')).storeApi
 ];
 const original=globalThis.fetch;
 try{
 for(const request of clients){
   const urls=[];
   globalThis.fetch=async (url)=>{urls.push(url);throw Error('Network unavailable')};
   await assert.rejects(request('/api/v1/probe',{method:'POST',body:{qty:1}}));
   assert.deepEqual(urls,['http://127.0.0.1:4100/api/v1/probe']);
   globalThis.fetch=async()=>new Response(JSON.stringify({success:true,data:{count:2}}),{headers:{'x-orbit-mode':'mock'}});
   assert.deepEqual(await request('/api/v1/probe'),{count:2});
   globalThis.fetch=async()=>new Response(JSON.stringify({success:true,data:{count:2}}));
   await assert.rejects(request('/api/v1/probe'),/Wrong ORBIT server/);
 }
 }finally{globalThis.fetch=original}
});
