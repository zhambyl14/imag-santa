import {Bytes} from 'firebase/firestore'
import {createIcons, X, Heart, ImagePlus, Camera, Check, Trash2, RefreshCw, ZoomIn, Plus} from 'lucide'
import {loadWishes, saveAvatar, saveWishes} from './service.js'
import './wishes.css'

const icons=()=>createIcons({icons:{X,Heart,ImagePlus,Camera,Check,Trash2,RefreshCw,ZoomIn,Plus}})
const names=['Түлкі','Қоян','Қонжық','Панда','Мысық','Күшік','Пингвин','Бұғы','Аяз ата','Аққала','Печенье','Шырша']
const ic=name=>'<i data-lucide="'+name+'"></i>'
const preview=bytes=>'data:image/jpeg;base64,'+bytes.toBase64()
const accept='image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif,image/gif'
export function avatarNode(name,index,avatar=-1) {
  const el=document.createElement('span')
  el.className='avatar c'+index%4
  el.setAttribute('aria-hidden','true')
  if (typeof avatar==='string' && avatar.startsWith('data:image/jpeg;base64,')) {
    const img=new Image()
    img.alt=''
    img.src=avatar
    el.append(img)
  } else if (Number.isInteger(avatar) && names[avatar]) {
    const sprite=document.createElement('span')
    sprite.className='felt'
    sprite.style.backgroundPosition=(avatar%4*100/3)+'% '+Math.floor(avatar/4)*50+'%'
    el.append(sprite)
  } else el.textContent=name[0].toUpperCase()
  return el
}

// Re-encode on device to keep the upload small and discard camera metadata.
async function photoBytes(file,square=false) {
  if (!file || file.size>35*1024*1024) throw Error('35 МБ-тан кіші фото таңдаңыз.')
  const img=new Image()
  const url=URL.createObjectURL(file)
  try {
    img.src=url
    try { await img.decode() } catch { throw Error('Фото ашылмады. JPG, PNG немесе басқа фото таңдаңыз.') }
    const w=img.naturalWidth,h=img.naturalHeight
    const sw=square?Math.min(w,h):w,sh=square?sw:h
    const canvas=document.createElement('canvas')
    let scale=Math.min(1,(square?240:1440)/Math.max(sw,sh))
    for(let n=0;n<8;n++) {
      canvas.width=Math.max(1,Math.round(sw*scale))
      canvas.height=Math.max(1,Math.round(sh*scale))
      const ctx=canvas.getContext('2d',{alpha:false})
      ctx.fillStyle='#fff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(img,(w-sw)/2,(h-sh)/2,sw,sh,0,0,canvas.width,canvas.height)
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',n===0?.87:.76))
      if (blob && blob.size<=(square?30000:250000)) return Bytes.fromUint8Array(new Uint8Array(await blob.arrayBuffer()))
      scale*=.8
    }
    throw Error('Фото өңделмеді. Басқа сурет таңдаңыз.')
  } finally { URL.revokeObjectURL(url) }
}

let active
export function closePersonal(){active?.close()}
function panel(title,symbol,toast) {
  closePersonal()
  const dialog=document.createElement('dialog')
  active=dialog
  dialog.className='personal'
  dialog.setAttribute('aria-labelledby','personal-title')
  dialog.innerHTML='<header><h2>'+ic(symbol)+'<span id="personal-title"></span></h2><button class="close" aria-label="Жабу">'+ic('x')+'</button></header>'+
    '<div class="wish-body"><p role="status">Жүктелуде…</p></div><div class="wish-bar"><div class="error" role="alert"></div></div>'
  const find=s=>dialog.querySelector(s)
  const body=find('.wish-body'),bar=find('.wish-bar')
  find('#personal-title').textContent=title
  const ui={dialog,body,bar,find,dirty:false,busy:false}
  ui.error=text=>{ find('.error').textContent=text }
  ui.run=async (fn,label='Сақталуда…')=>{
    if(ui.busy || !dialog.open) return
    ui.busy=true
    ui.error('')
    body.inert=true
    const btn=find('.save')
    const initial=btn?.textContent
    if(btn){btn.disabled=true; btn.textContent=label}
    try {await fn()} catch (e){
      ui.error(e.code==='permission-denied'?'Кіру рұқсатыңызды тексеріңіз.':/[А-ЯӘІҰҚӨ]/.test(e.message) ? e.message : 'Орындалмады. Интернетті тексеріп, қайталап көріңіз.')
    } finally {
      ui.busy=false
      body.inert=false
      if(btn) {btn.disabled=false;btn.textContent=initial}
    }
  }
  ui.done=text=>{if(dialog.open){dialog.close();toast(text)}}
  ui.save=fn=>{
    bar.insertAdjacentHTML('beforeend','<button class="primary save">Сақтау</button>')
    find('.save').onclick=()=>ui.run(fn)
  }
  const dismiss=()=>{
    if(ui.busy) return
    if(!ui.dirty || confirm('Өзгерістерді сақтамай шығасыз ба?')) dialog.close()
  }
  find('.close').onclick=dismiss
  dialog.oncancel=e=>{e.preventDefault();dismiss()}
  dialog.onclick=e=>{
    if(e.target!==dialog) return
    const r=dialog.getBoundingClientRect()
    if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dismiss()
  }
  dialog.onclose=()=>{
    if(active===dialog) active=null
    dialog.remove()
  }
  document.body.append(dialog)
  icons()
  dialog.showModal()
  return ui
}

export function chooseAvatar({room,member,name,avatar=-1,toast}) {
  const ui=panel('Менің аватарым','camera',toast)
  const {body,find}=ui
  let selected=avatar
  body.innerHTML='<div class="avatar-preview"></div><div class="avatar-grid"></div>'+
    '<button class="secondary own-photo">'+ic('image-plus')+'Өз фотомды таңдау</button>'+
    '<input hidden type="file" accept="'+accept+'"><button class="text-button initial-avatar">Атымның бірінші әрпін қою</button>'+
    '<p class="privacy">Аватарыңыз ойын қатысушыларына көрінеді.</p>'
  function select(value) {
    selected=value
    ui.dirty=selected!==avatar
    find('.avatar-preview').replaceChildren(avatarNode(name,0,typeof selected==='object'?preview(selected):selected))
    body.querySelectorAll('.avatar-grid button').forEach((btn,i)=>btn.setAttribute('aria-pressed',String(i===selected)))
  }
  names.forEach((label,i)=>{
    const button=document.createElement('button')
    button.setAttribute('aria-label',label)
    button.append(avatarNode(name,i,i))
    button.onclick=()=>select(i)
    find('.avatar-grid').append(button)
  })
  select(avatar)
  find('.initial-avatar').onclick=()=>select(-1)
  find('.own-photo').onclick=()=>find('input').click()
  find('input').onchange=e=>{
    const file=e.target.files[0]
    e.target.value=''
    if(file) ui.run(async()=>select(await photoBytes(file,true)),'Өңделуде…')
  }
  ui.save(async()=>{
    if(ui.dirty) await saveAvatar(room,member,selected)
    ui.done('Аватар сақталды')
  })
  icons()
}

function enlarge(src) {
  const zoom=document.createElement('dialog')
  zoom.className='photo-zoom'
  zoom.setAttribute('aria-label','Үлкейтілген фото')
  zoom.innerHTML='<img alt="Сыйлық фотосы"><button class="close" aria-label="Жабу">'+ic('x')+'</button>'
  zoom.querySelector('img').src=src
  zoom.onclick=()=>zoom.close()
  zoom.onclose=()=>zoom.remove()
  active.append(zoom)
  icons()
  zoom.showModal()
}

export async function showWishes({room,member,name,own,toast}) {
  const ui=panel(own?'Менің қалауым':name,'heart',toast)
  const {body,dialog,find}=ui
  let data
  try {data=await loadWishes(room,member)}
  catch {
    if(!dialog.open) return
    body.innerHTML='<p>Қалаулар жүктелмеді.</p><button class="secondary">Қайталау</button>'
    find('.secondary').onclick=()=>showWishes({room,member,name,own,toast})
    return
  }
  if (!dialog.open) return
  const items=data.items
  const picker=document.createElement('input')
  picker.type='file'
  picker.accept=accept
  picker.hidden=true
  dialog.append(picker)
  let replace=-1
  const choose=(i=-1)=>{
    replace=i
    picker.multiple=i<0
    picker.click()
  }
  picker.onchange=()=>{
    const files=Array.from(picker.files)
    picker.value=''
    if(!files.length) return
    if(replace<0 && items.length+files.length>3) return ui.error('Ең көбі 3 фото. Тағы '+(3-items.length)+' фото таңдауға болады.')
    ui.run(async()=>{
      const photos=[]
      for(const file of files) photos.push(await photoBytes(file))
      if(replace>=0) items[replace].photo=photos[0]
      else items.push(...photos.map(photo=>({photo,text:''})))
      ui.dirty=true
      render()
      if(replace<0) body.scrollTop=body.scrollHeight
    },'Өңделуде…')
  }
  function render() {
    body.replaceChildren()
    const note=document.createElement('p')
    note.className='privacy'
    note.textContent=own?'3 фотоға дейін қосыңыз. Қалауыңызды ойынға қатысушылар көреді.':'Сыйлыққа қалағаны'
    if (items.length || own) body.append(note)
    if (!own && !items.length) {
      body.innerHTML='<div class="empty"><img class="present" src="./gift.webp" alt=""><strong>Әзірге қалауын қоспады</strong><p>Кейінірек қайта қараңыз.</p></div>'
    }
    items.forEach((item,i)=>{
      const row=document.createElement('article')
      row.className=own?'wish-edit':'wish-read'
      row.innerHTML='<button class="wish-image" aria-label="Фотосуретті үлкейту"><img alt="Сыйлық '+(i+1)+'">'+ic('zoom-in')+'</button>'
      const src=preview(item.photo)
      row.querySelector('img').src=src
      row.querySelector('.wish-image').onclick=()=>enlarge(src)
      if (own) {
        row.insertAdjacentHTML('beforeend','<div class="wish-fields"><textarea maxlength="400" rows="2" aria-label="'+(i+1)+'-фотоға мәтін" placeholder="Мысалы, ақ түсті, M өлшемі"></textarea>'+
          '<div><button class="text-button swap">'+ic('refresh-cw')+'Ауыстыру</button><button class="drop" aria-label="'+(i+1)+'-фотоны өшіру">'+ic('trash-2')+'</button></div></div>')
        const caption=row.querySelector('textarea')
        caption.value=item.text
        caption.oninput=()=>{item.text=caption.value;ui.dirty=true}
        row.querySelector('.swap').onclick=()=>choose(i)
        row.querySelector('.drop').onclick=()=>{
          items.splice(i,1)
          ui.dirty=true
          ui.error('')
          render()
        }
      }else if(item.text) {
        const text=document.createElement('p')
        text.textContent=item.text
        row.append(text)
      }
      body.append(row)
    })
    if(own && items.length<3) {
      const add=document.createElement('button')
      add.className='add-photo'+(items.length?'':' first')
      add.innerHTML=ic('image-plus')+'Фото қосу ('+items.length+'/3)'
      add.onclick=()=>choose()
      body.append(add)
    }
    if (own && items.length===3) body.insertAdjacentHTML('beforeend','<p class="privacy">3/3 фото қосылды</p>')
    icons()
  }
  if(own) ui.save(async()=>{
    if(!ui.dirty){dialog.close();return}
    await saveWishes(room,member,items,data.version)
    ui.done(items.length?'Қалауыңыз сақталды':'Қалаулар өшірілді')
  })
  render()
}
