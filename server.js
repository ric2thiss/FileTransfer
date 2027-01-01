const express=require('express'), multer=require('multer'), fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto')
const app=express(), root=path.join(__dirname,'storage'), limit=100000000, day=86400000
fs.mkdirSync(root,{recursive:true})
app.disable('x-powered-by')
app.use((req,res,next)=>{
 res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"})
 next()
})
app.use(express.static(path.join(__dirname,'public')))
app.use('/icons',express.static(path.join(__dirname,'node_modules/lucide-static/icons')))
app.get('/font',(_,res)=>res.sendFile(path.join(__dirname,'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2')))
const attempts=new Map()
setInterval(()=>attempts.clear(),60000).unref()
app.use('/api',(req,res,next)=>{
 res.set('Cache-Control','no-store')
 const n=(attempts.get(req.ip)||0)+1
 attempts.set(req.ip,n)
 if(n>120)return res.status(429).json({error:'Too many requests. Wait a minute and try again.'})
 next()
})
const upload=multer({storage:multer.diskStorage({destination:(req,file,cb)=>cb(null,req.dir)}),limits:{fileSize:limit+1,files:20,fields:0},defParamCharset:'utf8'}).array('files')
const valid=/^[A-Z2-9]{8}$/
function purge(){
 for(const name of fs.readdirSync(root)){
  const dir=path.join(root,name)
  if((valid.test(name)||/^tmp-\w{6}$/.test(name))&&fs.statSync(dir).mtimeMs<Date.now()-day)
   fs.rm(dir,{recursive:true,force:true},()=>{})
 }
}
purge()
setInterval(purge,60000).unref()
app.post('/api/send',(req,res)=>{
 if(req.headers['sec-fetch-site']==='cross-site')return res.sendStatus(403)
 const size=Number(req.headers['content-length'])
 if(!size||size>limit+65536)return res.status(413).json({error:'Choose up to 100 MB in total.'})
 req.dir=fs.mkdtempSync(path.join(root,'tmp-'))
 upload(req,res,err=>{
  try{
   if(err||!req.files?.length||req.files.reduce((s,f)=>s+f.size,0)>limit)throw Error()
   const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
   let code
   do{code=Array.from(crypto.randomBytes(8),b=>alphabet[b%32]).join('')}while(fs.existsSync(path.join(root,code)))
   const files=req.files.map(f=>({name:f.originalname.replace(/[\x00-\x1f]/g,'' )||'file',size:f.size,id:f.filename}))
   const expires=Date.now()+day
   fs.writeFileSync(path.join(req.dir,'info.json'),JSON.stringify({files,expires}))
   fs.renameSync(req.dir,path.join(root,code))
   res.json({code,expires})
  }catch{
   fs.rm(req.dir,{recursive:true,force:true},()=>{})
   res.status(400).json({error:'Upload failed. Choose up to 20 files totaling 100 MB or less.'})
  }
 })
})
app.get('/api/files/:code{/:index}',(req,res)=>{
 const {code,index}=req.params
 try{
  if(!valid.test(code))throw Error()
  const dir=path.join(root,code)
  const {files,expires}=JSON.parse(fs.readFileSync(path.join(dir,'info.json')))
  if(expires<=Date.now())throw Error()
  if(index===undefined)return res.json({expires,files:files.map(({name,size})=>({name,size}))})
  if(!/^\d+$/.test(index)||!files[index])throw Error()
  const {id,name}=files[index]
  const type=({png:'png',jpg:'jpeg',jpeg:'jpeg',gif:'gif',webp:'webp'})[path.extname(name).slice(1).toLowerCase()]
  if(req.query.preview&&typeof type==='string')res.type('image/'+type)
  else res.attachment(name).type('application/octet-stream')
  res.sendFile(path.join(dir,id),{cacheControl:false})
 }catch{res.status(404).json({error:'Transfer unavailable. Check the code or ask for a new link.'})}
})
app.listen(process.env.PORT||3000,'0.0.0.0')
