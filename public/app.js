const $=s=>document.querySelector(s), panel=$('#panel'), error=$('#error')
let files=[], version=0
function icons(){document.querySelectorAll('i').forEach(i=>i.style.setProperty('--icon','url(/icons/'+i.dataset.icon+'.svg)'))}
function render(html){panel.innerHTML=html;error.textContent='';icons()}
function mode(send){
 version++
 $('#send').classList.toggle('active',send)
 $('#receive').classList.toggle('active',!send)
}
function rows(list,code){
 list.forEach((file,n)=>{
 const row=document.createElement('div'), url='/api/files/'+code+'/'+n
 row.className='row'
 row.innerHTML=(code&&/\.(png|jpe?g|gif|webp)$/i.test(file.name)?'<a target="_blank" rel="noopener" href="'+url+'?preview=1"><img alt="Preview" src="'+url+'?preview=1"></a>':'<i data-icon="file"></i>')+'<div><b></b><small></small></div>'+(code?'<a class="action accent" download href="'+url+'"><i data-icon="download"></i>Download</a>':'<button aria-label="Remove file"><i data-icon="x"></i></button>')
 row.querySelector('b').textContent=file.name
 row.querySelector('small').textContent=file.size<1000?file.size+' B':file.size<1e6?Math.ceil(file.size/1000)+' KB':(file.size/1e6).toFixed(2)+' MB'
 if(!code)row.querySelector('button').onclick=()=>{files.splice(n,1);send()}
 if(code){
  const drive=document.createElement('button')
  drive.className='accent drive'
  drive.textContent='Save to Drive'
  drive.onclick=()=>saveToDrive(drive,url,file)
  const group=document.createElement('div')
  group.append(row,drive)
  $('#list').append(group)
 }else $('#list').append(row)
 })
 icons()
}
function send(){
 mode(true)
 render('<input hidden multiple type="file" id="picker"><button class="drop"><img src="/files.svg" alt="">Drag and drop files here<div>or <span>browse files</span></div><small>Any file type · Up to 100 MB total</small></button><div id="list"></div><button class="primary">Create transfer <i data-icon="arrow-right"></i></button>')
 rows(files)
 const drop=$('.drop'), picker=$('#picker')
 function add(items){
 const all=files.concat([...items])
 if(all.length>20||all.reduce((s,f)=>s+f.size,0)>1e8){error.textContent='Choose up to 20 files and 100 MB total.';picker.value='';return}
 files=all;send()
 }
 drop.onclick=()=>picker.click()
 picker.onchange=()=>add(picker.files)
 drop.ondragover=e=>{e.preventDefault();drop.classList.add('drag')}
 drop.ondragleave=()=>drop.classList.remove('drag')
 drop.ondrop=e=>{e.preventDefault();drop.classList.remove('drag');add(e.dataTransfer.files)}
 $('.primary').onclick=()=>{
 if(!files.length)return picker.click()
 const data=new FormData()
 files.forEach(f=>data.append('files',f))
 const xhr=new XMLHttpRequest()
 document.querySelectorAll('section button').forEach(b=>b.disabled=true)
 drop.ondrop=e=>e.preventDefault()
 xhr.open('POST','/api/send')
 xhr.responseType='json'
 xhr.upload.onprogress=e=>{if(e.lengthComputable)$('.primary').textContent='Uploading '+Math.round(100*e.loaded/e.total)+'%'}
 xhr.onloadend=()=>{
 document.querySelectorAll('section button').forEach(b=>b.disabled=false)
 if(xhr.response?.code){files=[];shared(xhr.response.code)}
 else{send();error.textContent=xhr.response?.error||'Upload failed. Try again.'}
 }
 xhr.send(data)
 }
}
function shared(code){
 const link=location.origin+'/?code='+code
 render('<h2>Transfer ready</h2><small>Anyone with this code or link can access your files for 24 hours.</small><canvas id="qr" aria-label="Transfer QR code"></canvas><small>Scan to open on another device</small><button class="code">'+code+' <i data-icon="copy"></i></button><div class="row"><input readonly aria-label="Transfer link"><button class="accent" id="copy">Copy link</button></div><small role="status"></small><button class="primary">Send more files</button>')
 const input=$('input')
 QR.toCanvas($("#qr"),link,{width:216,margin:4,errorCorrectionLevel:"M"})
 input.value=link
 async function copy(value){
 try{
 if(navigator.clipboard)await navigator.clipboard.writeText(value)
 else{input.value=value;input.select();if(!document.execCommand('copy'))throw Error();input.value=link}
 $('[role=status]').textContent=value===link?'Link copied':'Code copied'
 }catch{input.value=value;input.select();$('[role=status]').textContent='Copy the selected text manually.'}
 }
 $('#copy').onclick=()=>copy(link)
 $('.code').onclick=()=>copy(code)
 $('.primary').onclick=send
}
function receive(code=''){
 mode(false)
 const v=version
 render('<h2>Receive files</h2><small>Enter the eight-character code or paste a transfer link.</small><form><input aria-label="Transfer code or link" required placeholder="Transfer code or link"><button class="primary">Open transfer <i data-icon="arrow-right"></i></button></form>')
 const input=$('input')
 input.value=code
 $('section form').onsubmit=async e=>{
 e.preventDefault()
 let key=input.value.trim()
 try{key=new URL(key).searchParams.get('code')||''}catch{}
 key=key.toUpperCase().replace(/[ -]/g,'')
 if(!/^[A-Z2-9]{8}$/.test(key)){error.textContent='Enter a valid eight-character code.';return}
 $('.primary').disabled=true
 try{
 const response=await fetch('/api/files/'+key), data=await response.json()
 if(v!==version)return
 if(!response.ok)throw Error(data.error)
 render('<h2>Files ready to download</h2><small>Expires '+new Date(data.expires).toLocaleString()+'</small><div id="list"></div><small>Only open files from senders you trust.</small><button class="primary">Open another transfer</button>')
 rows(data.files,key)
 $('.primary').onclick=()=>receive()
 }catch(err){if(v===version){error.textContent=err.message;$('.primary').disabled=false}}
 }
 if(code)$('section form').requestSubmit()
}
$('#help').onclick=()=>$('dialog').showModal()
$('#send').onclick=send
$('#receive').onclick=()=>receive()
const initial=new URLSearchParams(location.search).get('code')
if(initial){history.replaceState(null,'','/');receive(initial)}else send()

async function saveToDrive(button,url,file){
 const guide=()=>{
  button.outerHTML='<small class="guide">Download the file above, then open <a href="https://drive.google.com/drive/my-drive" target="_blank" rel="noopener noreferrer">Google Drive ↗</a> and choose New → File upload.</small>'
 }
 if(!navigator.canShare||!navigator.share)return guide()
 button.disabled=true
 button.textContent='Preparing file…'
 try{
  const response=await fetch(url)
  if(!response.ok)throw Error()
  const data=new File([await response.blob()],file.name,{type:'application/octet-stream'})
  const payload={files:[data]}
  if(!navigator.canShare(payload))return guide()
  button.textContent='Choose Drive in share menu'
  button.onclick=async()=>{
   try{await navigator.share(payload)}
   catch(e){if(e.name!=='AbortError')guide()}
  }
  if(navigator.userActivation.isActive)await button.onclick()
 }catch{guide()}finally{button.disabled=false}
}
