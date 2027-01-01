const day=86400000
const fail=(error,status=400)=>Response.json({error},{status})
async function clean(bucket){
 const {objects}=await bucket.list({prefix:'expiry/',limit:25})
 for(const {key} of objects){
  const [,time,code]=key.split('/')
  if(+time>Date.now())break
  await bucket.delete(['data/'+code,'info/'+code,key])
 }
}
async function handle(req,bucket,ctx){
 const url=new URL(req.url), path=url.pathname
 if(req.method==='GET'&&assets[path]){
  const [type,data]=assets[path]
  return new Response(Uint8Array.from(atob(data),c=>c.charCodeAt(0)),{headers:{'Content-Type':type}})
 }
 if(path==='/api/send'&&req.method==='POST'){
  if(!req.headers.has('X-Files')||req.headers.get('sec-fetch-site')==='cross-site')return fail('Invalid request',403)
  let files
  try{files=JSON.parse(decodeURIComponent(req.headers.get('X-Files')))}catch{return fail('Invalid files')}
  if(!Array.isArray(files)||!files.length||files.length>20)return fail('Select up to 20 files.')
  let offset=0
  for(const f of files){
   if(!f||typeof f.name!=='string'||!f.name||f.name.length>255||/[\x00-\x1f/\\]/.test(f.name)||!Number.isSafeInteger(f.size)||f.size<0)return fail('Invalid filename or size.')
   f.offset=offset;offset+=f.size
  }
  if(offset>1e8||Number(req.headers.get('content-length'))!==offset)return fail('Choose up to 100 MB.')
  const code=Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b%32]).join('')
  const expires=Date.now()+day
  const stored=await bucket.put('data/'+code,req.body||new Uint8Array(),{onlyIf:{etagDoesNotMatch:'*'}})
  if(!stored)return fail('Please retry.',409)
  try{
   await bucket.put('expiry/'+expires+'/'+code,'')
   await bucket.put('info/'+code,JSON.stringify({files,expires}))
  }catch(err){await bucket.delete('data/'+code);throw err}
  ctx.waitUntil(clean(bucket))
  return Response.json({code,expires})
 }
 const match=path.match(/^\/api\/files\/([A-Z2-9]{8})(?:\/(\d+))?$/)
 if(match&&req.method==='GET'){
  const [,code,index]=match
  const info=await bucket.get('info/'+code)
  if(!info)return fail('Transfer unavailable. Check the code.',404)
  const {files,expires}=await info.json()
  if(expires<=Date.now()){ctx.waitUntil(clean(bucket));return fail('This transfer has expired.',410)}
  if(index===undefined)return Response.json({files,expires})
  const f=files[index]
  if(!f)return fail('File unavailable.',404)
  const object=f.size?await bucket.get('data/'+code,{range:{offset:f.offset,length:f.size}}):null
  if(f.size&&!object)return fail('File unavailable.',404)
  const type=url.searchParams.has('preview')&&f.name.match(/\.(png|jpe?g|webp|gif)$/i)
  const headers=type?{'Content-Type':'image/'+type[1].toLowerCase().replace(/^jpg$/,'jpeg')}:{'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(f.name).replace(/'/g,'%27')}
  return new Response(object?.body||null,{headers})
 }
 return fail('Not found',404)
}
export default {async fetch(req,env,ctx){
 let res
 try{res=await handle(req,env.BUCKET,ctx)}catch{res=fail('Storage unavailable. Please try again.',503)}
 res.headers.set('X-Content-Type-Options','nosniff')
 res.headers.set('Cache-Control','no-store')
 res.headers.set('Referrer-Policy','no-referrer')
 res.headers.set('Content-Security-Policy',"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
 return res
}}
