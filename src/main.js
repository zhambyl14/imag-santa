import {createIcons, Gift, UsersRound, UserRound, Phone, LockKeyhole, Link2, CircleHelp, Camera, Heart, ChevronRight,
  Snowflake, X, ArrowRight, Check, KeyRound, Shuffle, Copy, LogIn, MailOpen, Trash2, Share2} from 'lucide'
import {normalizeName, phoneNumber, checkName} from './game.js'
import * as service from './service.js'
import {avatarNode, chooseAvatar, showWishes, closePersonal} from './wishes.js'

const $ = selector => document.querySelector(selector)
const dialog = $('dialog')
const icon = name => '<i data-lucide="'+name+'"></i>'
const artwork = '<img class="present" src="./gift.webp" width="480" height="320" alt="">'
const field = (id,title,placeholder,type,symbol,attrs='',action='') => {
  const label='<label for="'+id+'">'+title+'</label>'
  const heading=action?'<div class="small-row code-label">'+label+action+'</div>':label
  return heading+'<div class="field">'+icon(symbol)+'<input id="'+id+'" name="'+id+
    '" type="'+type+'" placeholder="'+placeholder+'" required '+attrs+'></div>'
}
const phoneField = field('phone','Телефон нөміріңіз','+7 (___) ___-__-__','tel','phone','autocomplete="tel" maxlength="25"')
const errorBox = '<div class="error" role="alert"></div>'
const submit = (text,symbol,style='') => '<button type="submit" class="primary '+style+'">'+icon(symbol)+text+'</button>'
const link = (id,text) => '<button type="button" class="text-button" id="'+id+'">'+text+'</button>'
const drawIcons = () => createIcons({icons:{Gift, UsersRound, UserRound, Phone, LockKeyhole, Link2, CircleHelp, Camera, Heart, ChevronRight,
  Snowflake, X, ArrowRight, Check, KeyRound, Shuffle, Copy, LogIn, MailOpen, Trash2, Share2}})
const validRoom = value => /^[a-f0-9]{36}$/.test(value)
const base = location.origin + location.pathname
const roomKey = 'santa-room:'+location.pathname
const fragment = location.hash.slice(1)
let room = fragment || localStorage.getItem(roomKey) || ''
let game, uid, adminAction = false, authReady = false, badLink = false, loginMode = false
let unsubscribe, stopUser, viewKey, toastTimeout, expiryTimeout, offline = false
let stopInbox, stopDecision, inboxRoom, requests, inboxError=false, sendingRequest=false
const deciding = new Set()
const mine = () => game?.members[uid]
const isHost = () => service.isHost(room)
const sealed = () => game?.state === 'drawn'
const memberCount = () => Object.keys(game?.members || {}).length
const invitation = () => base+'#'+room
let profileKey,stopProfiles,profiles=new Map()
function openWishes(member){
  if(mine() && game.members[member]) showWishes({room,member,name:game.members[member],own:member===uid,toast})
}
function updateAvatar(){
  const button=$('#profile-avatar')
  if(!button || !mine()) return
  button.replaceChildren(avatarNode(mine(),0,profiles.get(uid)?.avatar))
  button.insertAdjacentHTML('beforeend','<span>'+icon('camera')+'</span>')
  button.onclick=()=>chooseAvatar({room,member:uid,name:mine(),avatar:profiles.get(uid)?.avatar,toast})
}
function syncProfiles(){
  const key=mine()?room+':'+uid:null
  if(profileKey===key) return
  stopProfiles?.()
  closePersonal()
  profiles=new Map()
  profileKey=key
  if(key) stopProfiles=service.watchProfiles(room,data=>{
    if(profileKey!==key) return
    profiles=data
    updateAvatar()
    renderRoster()
    drawIcons()
  },()=>toast('Аватарлар жүктелмеді. Бетті жаңартыңыз.'))
}

function decorate(){
  const sky = $('#snow')
  let seed = 795
  const rnd = () => ((seed = seed * 16807 % 2147483647) / 2147483647)
  for (let i=0;i<165;i++){
    const x=rnd()*100,y=rnd()*100
    const star = i%9===0
    const size = star ? rnd()*11+9 : rnd()*3+1
    const dot = document.createElement('b')
    if(star) dot.className='star'
    dot.style.cssText = 'left:'+x+'%;top:'+y+'%;width:'+size+'px;height:'+size+'px;--alpha:'+
      (.21+rnd()*.57)+';--delay:-'+rnd()*16+'s;'
    sky.append(dot)
  }
  for (const [x,y,w] of [[3,19,38],[11,45,29],[37,12,24],[47,39,34],[92,24,43],[96,69,34],[2,83,52],[84,91,28]]){
    const el=document.createElement('i')
    el.dataset.lucide='snowflake'
    el.style.cssText='top:'+y+'%;left:'+x+'%;width:'+w+'px;height:'+w+'px;--alpha:.34;--tilt:'+Math.floor(rnd()*50)+'deg'
    sky.append(el)
  }
}

function toast(message) {
  clearTimeout(toastTimeout)
  $('#toast').hidden=false
  $('#toast').textContent=message
  toastTimeout=setTimeout(()=>$('#toast').hidden=true,3200)
}
function message(e){
  const reasons={
    'auth/email-already-in-use':'Бұл нөмір тіркелген. «Қайта кіру» арқылы жеке кодыңызды енгізіңіз.',
    'auth/invalid-credential':'Нөмір немесе код қате. Қайта тексеріңіз.',
    'auth/wrong-password':'Код қате. Қайта тексеріңіз.',
    'auth/user-not-found':'Бұл нөмір әлі тіркелмеген.',
    'auth/too-many-requests':'Тым көп әрекет жасалды. Біраздан соң қайталаңыз.',
    'auth/network-request-failed':'Интернет байланысын тексеріңіз.',
    'permission-denied':'Бұл әрекетке рұқсат жоқ. Бетті жаңартып көріңіз.',
    'unavailable':'Байланыс үзілді. Интернетті тексеріңіз.'
  }
  return reasons[e.code] || (!e.code && /[А-Яа-яӘӨҰІ]/.test(e.message) ? e.message : 'Әрекет орындалмады. Қайта көріңіз.')
}

function bindForm(target,action) {
  const form = $(target)
  const btn = form.querySelector('[type=submit]')
  const error = form.querySelector('.error')
  form.onsubmit=async event=>{
    event.preventDefault()
    if(btn.disabled) return
    btn.disabled=true
    form.setAttribute('aria-busy','true')
    error.textContent=''
    try {await action(Object.fromEntries(new FormData(form)))}
    catch(e) {
      if (error.isConnected) error.textContent=message(e)
      else toast(message(e))
    } finally {
      btn.disabled=false
      form.removeAttribute('aria-busy')
    }
  }
}
function modal(title,body,confirm,symbol,action,style=''){
  $('#modal').innerHTML='<h2 id="modal-title">'+title+'</h2>'+(action?'<form id="modal-form">'+body+errorBox+submit(confirm,symbol,style)+'</form>':body)
  if(action) bindForm('#modal-form',action)
  drawIcons()
  if(!dialog.open) dialog.showModal()
}
function close(){dialog.close()}
dialog.addEventListener('close',()=>{if(!dialog.open) $('#modal').replaceChildren()})
dialog.addEventListener('click',e=>{
  if(e.target!==dialog) return
  const rect=dialog.getBoundingClientRect()
  if(e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom) close()
})
$('.close').onclick=close
$('#rules').onclick=()=>modal('Ойын ережесі',
  '<ol><li>Шақыру сілтемесін ашып, атыңыз бен нөміріңізді енгізіңіз. Бір нөмірмен бір рет қана тіркелесіз.</li>'+
  '<li>Жеке кодыңызды сақтаңыз. Ол басқа құрылғыдан қайта кіруге керек.</li>'+
  '<li>Бәрі қосылған соң әкімші жеребе өткізеді. Әркімге бір адам түседі. Өзіңізге өзіңіз түспейсіз.</li>'+
  '<li>«Кім түсті?» батырмасын басыңыз. Есімді құпия ұстап, сол адамға сыйлық дайындаңыз!</li></ol>'+
  '<p>Тізімді шақыру сілтемесі бар адамдар көреді. Телефон нөміріңіз тізімге шықпайды.</p>','Түсінікті','check',close)

async function copy(text,button) {
  try {
    await navigator.clipboard.writeText(text)
    button.innerHTML=icon('check')+'Көшірілді'
    drawIcons()
  } catch {
    const box = $('#modal input') || $('.dialog-code')
    const selection = getSelection()
    selection.selectAllChildren(box)
    if (box.select) box.select()
    button.textContent='Белгіленген мәтінді көшіріңіз'
  }
}
function showCode(){
  const code = service.myCode()
  if (!code) return
  modal('Жеке кодыңыз',
    '<p>Басқа құрылғыдан кіру үшін нөміріңіз бен осы код қажет. Оны сақтап қойыңыз және ешкімге жібермеңіз.</p>'+
    '<code class="dialog-code"></code><button class="secondary" id="copy-code" type="button">'+icon('copy')+'Кодты көшіру</button>',
    'Түсінікті','check',close)
  $('.dialog-code').textContent=code.match(/.{1,4}/g).join(' ')
  $('#copy-code').onclick=e=>copy(code,e.currentTarget)
}
function forgotCode(){
  const number=$('#phone')?.value || ''
  modal('Кіруге өтініш беру',
    '<p>Тіркелген нөміріңізді жазыңыз. Әкімші рұқсат бергенде осы браузерде аккаунтыңыз ашылады.</p>'+
    field('recovery-phone','Телефон нөміріңіз','+7 (___) ___-__-__','tel','phone','autocomplete="tel" maxlength="25"'),
    'Өтініш жіберу','arrow-right',async data=>{
      const phone=phoneNumber(data['recovery-phone'])
      if(!phone) throw Error('Нөмірді +7 (700) 123-45-67 үлгісімен енгізіңіз.')
      sendingRequest=true
      try { await service.requestRecovery(room,phone) }
      finally { sendingRequest=false }
      close()
      render(true)
    })
  $('#recovery-phone').value=number
}

function recoveryPanel(box,request) {
  const ms=request.expires-Date.now()
  const finish=async done=>{
    await service.cancelRecovery(room,done)
    loginMode=true
    render(true)
  }
  function ended(title){
    clearTimeout(expiryTimeout)
    box.innerHTML='<div class="center" role="status"><h2>'+title+'</h2>'+
      '<p>Қажет болса, әкімшіге хабарласып, қайта өтініш беріңіз.</p>'+
      '<button class="secondary" id="return-login">Кіру бетіне оралу</button></div>'
    $('#return-login').onclick=()=>finish(true).catch(e=>toast(message(e)))
  }
  if (request.superseded) return ended('Басқа өтініш расталды')
  if (ms<=0) return ended('Өтініш мерзімі өтті')
  box.innerHTML='<div class="center" id="pending-request" role="status"><div class="avatar c1">'+icon('check')+'</div>'+
    '<h2>Өтініш жіберілді</h2><p>Әкімші рұқсат бергенде аккаунтыңыз осы жерде автоматты түрде ашылады.</p>'+
    '<p>Өтініш 15 минутқа жарамды.</p><div class="actions">'+link('cancel-request','Өтінішті тоқтату')+'</div></div>'
  expiryTimeout=setTimeout(()=>render(true),ms+50)
  stopDecision=service.watchDecision(room,request.ticket,()=>ended('Әкімші өтінішті қабылдамады'),
    ()=>toast('Өтінішті тексеру мүмкін болмады. Бетті жаңартыңыз.'))
  $('#cancel-request').onclick=()=>modal('Өтінішті тоқтату',
    '<p>Өтініш әкімші тізімінен алынады.</p>',
    'Өтінішті тоқтату','x',async()=>{await finish(false);close()})
}

function renderInbox(){
  const panel=$('#inbox')
  const active=isHost() && game ? room : undefined
  if (active!==inboxRoom) {
    stopInbox?.()
    inboxRoom=active
    requests=undefined
    inboxError=false
    if (active) stopInbox=service.watchInbox(active,list=>{
      requests=list
      renderInbox()
    },()=>{inboxError=true; renderInbox()})
  }
  panel.hidden=!active
  const list=$('#requests')
  list.replaceChildren()
  if (!active) return
  const visible=(requests||[]).filter(r=>game.members[r.member])
  $('#request-count').textContent=visible.length
  $('#inbox-note').textContent=inboxError?'Өтініштер жүктелмеді. Бетті жаңартыңыз.':
    !requests?'Жүктелуде…':!visible.length?'Әзірге жаңа өтініш жоқ.':
    'Нөмір SMS арқылы расталмайды. Өтінішті сол адам жібергеніне көз жеткізіңіз.'
  for(const request of visible){
    const item=document.createElement('li')
    item.innerHTML='<div class="request-person"><strong></strong><time></time></div>'+
      '<div class="request-actions"><button type="button" class="secondary decline">Қабылдамау</button>'+
      '<button type="button" class="primary approve">Рұқсат беру</button></div>'
    const name=game.members[request.member]
    item.querySelector('strong').textContent=name
    const time=item.querySelector('time')
    const created=new Date(request.createdAt)
    time.dateTime=created.toISOString()
    time.textContent=created.toLocaleTimeString('kk-KZ',{hour12:false})
    for(const button of item.querySelectorAll('button')){
      const approve=button.classList.contains('approve')
      button.disabled=offline||inboxError||deciding.has(request.member)
      button.setAttribute('aria-label',name+' — '+button.textContent)
      button.onclick=async()=>{
        if(deciding.has(request.member)) return
        deciding.add(request.member)
        renderInbox()
        try {
          await service.decideRecovery(active,request,approve)
          toast(approve?'Рұқсат берілді. Қатысушы автоматты түрде кіреді.':'Өтініш қабылданбады.')
        }catch(e){toast(message(e))}
        finally{deciding.delete(request.member);renderInbox()}
      }
    }
    list.append(item)
  }
}
$('#share').onclick=()=>{
  const url=invitation()
  modal('Туыстарды шақыру','<p>Сілтемені тек отбасыңызбен бөлісіңіз. Оны ашқан адам тізімді көріп, ойынға қосыла алады.</p>'+
    '<input id="invite" aria-label="Шақыру сілтемесі" readonly>'+
    (navigator.share?'<button type="button" class="secondary" id="send" style="margin-top:15px">'+icon('share-2')+'Бөлісу</button>':''),
    'Сілтемені көшіру','copy',()=>copy(url,$('#modal [type=submit]')))
  $('#invite').value=url
  $('#invite').onclick=e=>e.currentTarget.select()
  if($('#send')) $('#send').onclick=async()=>{
    try{ await navigator.share({title:'iMag SANTA',text:'Мұсаевтар әулетінің Құпия Санта ойынына қосылыңыз!',url}) }
    catch(e){if(e.name!=='AbortError') $('#modal .error').textContent='Сілтемені көшіріп жіберіңіз.'}
  }
}

function askAdmin(){
  if(isHost()) return $('#controls').scrollIntoView({block:'center',behavior:'smooth'})
  modal('Әкімші ретінде кіру',field('admin-code','Әкімші коды','Кодты енгізіңіз','password','lock-keyhole','autocomplete="current-password"'),
    'Кіру','log-in',async data=>{
      let active
      try { active=await service.adminLogin(data['admin-code']) }
      catch(e) { if(['auth/invalid-credential','auth/wrong-password'].includes(e.code)) throw Error('Әкімші коды қате.'); throw e }
      close()
      if(active!==room) connect(active)
      else render()
      toast('Әкімші ретінде кірдіңіз')
    })
}
$('#host').onclick=askAdmin

function renderControls(){
  const panel=$('#controls')
  panel.hidden=!isHost()||!game
  renderInbox()
  $('#host span').textContent=isHost()?'Басқару':'Әкімші'
  if(panel.hidden) {panel.replaceChildren();return}
  const n=memberCount()
  panel.innerHTML='<span>'+(sealed()?'Жеребе өтті. Тіркелу жабық.':n<2?'Жеребе үшін кемінде 2 адам қажет.':'Бәрі жиналғанын тексеріңіз.')+
    '</span><div class="actions">'+link('admin-exit','Әкімші режимінен шығу')+
    (sealed()?'':'<button type="button" class="primary" id="draw">'+icon('shuffle')+'Жеребені бөлу</button>')+'</div>'
  $('#admin-exit').onclick=async()=>{await service.adminLogout();render()}
  if(!$('#draw')) return
  $('#draw').disabled=n<2 || adminAction || offline
  $('#draw').onclick=()=>{
    const confirmed=game.members
    modal('Жеребені бастаймыз ба?', '<p>Тізімде '+n+' адам бар. Жеребеден кейін ешкімді қосу, өшіру немесе қайта бөлу мүмкін болмайды.</p>',
      'Иә, бөлу','shuffle',async()=>{
        if(adminAction) return
        adminAction=true
        renderControls()
        try{
          await service.assign(room,confirmed)
          close()
          toast('Жеребе өтті! Әркім өз нәтижесін аша алады.')
        } finally {adminAction=false; renderControls();drawIcons()}
      })
  }
}
function askRemove(id){
  modal('Тізімнен шығару','<p><b id="remove-name"></b> есімін тізімнен өшіресіз бе?</p>',
    'Тізімнен шығару','trash-2',async()=>{await service.removeMember(room,id);close()},'danger')
  $('#remove-name').textContent=game.members[id]
}
function renderRoster(){
  const count=memberCount()
  $('#count').textContent=count
  $('#share').hidden=!game||sealed()
  const root=$('#roster')
  if(!count){
    const title = game?'Әзірге ешкім қосылмады':'Отбасылық ойын'
    const text = game?'Ойынға бірінші болып қосылыңыз!':'Қатысушыларды көру үшін шақыру сілтемесін ашыңыз.'
    root.innerHTML='<div class="empty">'+artwork+'<strong>'+title+'</strong><p>'+text+'</p></div>'
    return
  }
  const list=document.createElement('ul')
  list.className='roster'
  const entries=Object.entries(game.members).sort(([a,x],[b,y])=> a===uid?-1:b===uid?1:x.localeCompare(y,'kk'))
  entries.forEach(([id,name],index)=>{
    const li=document.createElement('li')
    const removable = isHost() && !sealed()
    const row=document.createElement(mine()?'button':'div')
    row.className='member-row'
    const profile=profiles.get(id)
    row.append(avatarNode(name,index,profile?.avatar))
    row.insertAdjacentHTML('beforeend','<span class="person"><span></span>'+(id===uid?'<small>Сіз</small>':'')+'</span>')
    if(mine()) {
      row.setAttribute('aria-label',id===uid?'Менің қалауым':name+' — қалауын көру')
      row.onclick=()=>openWishes(id)
      row.insertAdjacentHTML('beforeend','<span class="wish-count">'+(profile?.count?icon('heart')+profile.count:'')+icon('chevron-right')+'</span>')
    }
    li.append(row)
    li.querySelector('.person span').textContent=name
    if(removable){
      li.insertAdjacentHTML('beforeend','<button class="remove" type="button">'+icon('trash-2')+'</button>')
      const button=li.querySelector('.remove')
      button.setAttribute('aria-label',name+' есімін өшіру')
      button.onclick=()=>askRemove(id)
    }
    list.append(li)
  })
  const scroll=root.firstChild?.scrollTop
  root.replaceChildren(list)
  list.scrollTop=scroll||0
}

function renderAccount(force=false) {
  const box=$('#account')
  const request=!sendingRequest && service.pendingRequest(room)
  const mode=!authReady || (room && !badLink && !game)?'wait':!game?'invite':mine()?sealed()?'reveal':'joined':request?'pending':sealed()||loginMode?'login':'join'
  const nextKey=JSON.stringify([mode,room,uid && mine(),badLink,request?.ticket,request?.superseded])
  if(!force && viewKey===nextKey) return
  viewKey=nextKey
  clearTimeout(expiryTimeout)
  stopDecision?.()
  stopDecision=undefined
  if(mode==='wait'){
    box.innerHTML='<div class="waiting">Тізім жүктелуде…</div>'
  } else if(mode==='invite'){
    box.innerHTML='<form id="invite-form"><h2>'+icon('gift')+'Ойынға қосылу</h2>'+
      '<p class="muted">'+(badLink?'Бұл шақыру табылмады. Сілтемені тексеріңіз.':'Әкімші жіберген сілтемені ашыңыз немесе төменге қойыңыз.')+'</p>'+
      field('invitation','Шақыру сілтемесі','Сілтемені осында қойыңыз','text','link-2','autocomplete="off"')+errorBox+submit('Ойынға кіру','arrow-right')+'</form>'
    bindForm('#invite-form',({invitation})=>{
      const value=invitation.trim().split('#').pop()
      if(!validRoom(value)) throw Error('Толық шақыру сілтемесін енгізіңіз.')
      connect(value)
    })
  } else if(mode==='pending'){
    recoveryPanel(box,request)
  } else if(mode==='join'||mode==='login'){
    const signing=mode==='login'
    box.innerHTML='<form id="entry"><h2>'+icon(signing?'key-round':'gift')+(signing?'Қайта кіру':'Ойынға қосылу')+'</h2>'+
      (signing&&sealed()?'<p class="muted">Жеребе өтті. Нәтижені көру үшін кіріңіз.</p>':'')+
      (signing?'':field('name','Атыңыз','Атыңызды жазыңыз','text','user-round','maxlength="36" autocomplete="given-name"'))+
      phoneField+(signing?field('code','Жеке кодыңыз','XXXX XXXX XXXX XXXX','password','key-round',
        'autocomplete="current-password"',link('forgot','Кодымды ұмыттым')):'')+
      errorBox+submit(signing?'Кіру':'Қосылу',signing?'log-in':'arrow-right')+
      (sealed()?'':'<p class="switch">'+(signing?'Алғаш рет кірдіңіз бе? '+link('switch','Тіркелу'):'Тіркелгенсіз бе? '+link('switch','Қайта кіру'))+'</p>')+
      (uid && !mine()?'<p class="switch">'+link('exit','Аккаунттан шығу')+'</p>':'')+'</form>'
    if($('#forgot')) $('#forgot').onclick=forgotCode
    if($('#switch')) $('#switch').onclick=()=>{
      const number=$('#phone').value
      loginMode=!signing
      renderAccount()
      drawIcons()
      $('#phone').value=number
    }
    if($('#exit')) $('#exit').onclick=askLogout
    bindForm('#entry',async data=>{
      const number=phoneNumber(data.phone)
      if(!number) throw Error('Нөмірді +7 (700) 123-45-67 үлгісімен енгізіңіз.')
      if(signing){
        const id=await service.login(room,number,data.code)
        loginMode=false
        uid=id
        render(true)
        if(!game.members[id]) toast('Бұл аккаунт тізімде жоқ. Ойынға қосылыңыз.')
      }else{
        const name=normalizeName(data.name)
        checkName(name,game.members)
        try { await service.join(room,name,number) }
        catch(e){
          if(uid && !mine() && !$('#exit')) {
            const old=$('#entry')
            const more=document.createElement('p')
            more.className='switch'
            more.innerHTML=link('exit','Аккаунттан шығу')
            old.append(more)
            $('#exit').onclick=askLogout
          }
          throw e
        }
        showCode()
      }
    })
  } else {
    box.innerHTML='<div class="center"><button id="profile-avatar" aria-label="Аватарды өзгерту"></button>'+
      '<h2 id="welcome"></h2><strong>'+(sealed()?'Жеребе өтті!':'Сіз тізімдесіз!')+'</strong>'+
      '<p>'+(sealed()?'Кімге сыйлық дайындайтыныңызды біліңіз.':'Бәрі жиналған соң әкімші жеребе өткізеді. Нәтиже осы жерде ашылады.')+'</p>'+
      (sealed()?'<button class="primary" id="reveal">'+icon('gift')+'Кім түсті?</button>':'')+
      '<button class="secondary wishes-button" id="my-wishes">'+icon('heart')+'Менің қалауым</button>'+
      '<div class="actions">'+(service.myCode()?link('my-code','Жеке кодым'):'')+link('exit','Шығу')+'</div></div>'
    $('#welcome').textContent='Сәлем, '+mine()+'!'
    updateAvatar()
    $('#my-wishes').onclick=()=>openWishes(uid)
    if($('#my-code')) $('#my-code').onclick=()=>showCode()
    $('#exit').onclick=askLogout
    if($('#reveal')) $('#reveal').onclick=async e=>{
      const btn=e.currentTarget
      btn.disabled=true
      try{
        const id=await service.reveal(room,uid)
        modal('Сізге түскен адам','<div class="center">'+artwork+'<h2 id="recipient"></h2><p>Сіз осы адамның құпия Сантасысыз!</p>'+
          '<button type="button" class="secondary wishes-button" id="recipient-wishes">'+icon('heart')+'Қалауын көру</button></div>','Жасыру','lock-keyhole',close)
        $('#recipient').textContent=game.members[id]
        $('#recipient-wishes').onclick=()=>{close();openWishes(id)}
      }catch(err){toast(message(err))}
      finally{btn.disabled=false}
    }
  }
}
function askLogout(){
  modal('Аккаунттан шығу','<p>Қайта кіру үшін жеке кодыңыз қажет. Оны сақтап алдыңыз ба?</p>'+
    (service.myCode()?link('before-exit','Жеке кодымды көру'):''),
    'Шығу','log-in',async()=>{await service.logout();loginMode=true;uid=undefined;render(true);close()})
  if($('#before-exit')) $('#before-exit').onclick=()=>showCode()
}
function render(force=false){
  syncProfiles()
  renderAccount(force)
  renderRoster()
  renderControls()
  $('#notice').hidden=!offline
  $('#notice').textContent='Байланыс үзілді. Интернет қосылғанда тізім жаңарады.'
  drawIcons()
}
function connect(value) {
  unsubscribe?.()
  stopUser?.()
  authReady=false
  uid=undefined
  game=undefined
  loginMode=false
  badLink=!!value && !validRoom(value)
  room=validRoom(value)?value:''
  stopUser=service.watchUser(room,(member,recovered,revoked)=>{
    if (mine() && revoked) toast('Кіру коды жаңартылды. Жаңа жеке кодпен кіріңіз.')
    if (uid && uid!==member && dialog.open && ($('#recipient') || $('#copy-code'))) close()
    uid=member
    authReady=true
    render()
    if (recovered) {
      if (dialog.open && ($('#recovery-phone') || $('#cancel-request'))) close()
      toast('Әкімші рұқсат берді. Аккаунтыңыз ашылды.')
    }
  },()=>{
    authReady=true
    uid=undefined
    render()
    toast('Аккаунтты тексеру мүмкін болмады. Бетті жаңартыңыз.')
  })
  if(room){
    history.replaceState(null,'',base+'#'+room)
    unsubscribe=service.watch(room,(data,cache)=>{
      if(data) localStorage.setItem(roomKey,room)
      game=data
      badLink=!data
      offline=cache
      render()
    },()=>{badLink=true;game=undefined;render()})
  }
  render(true)
}
decorate()
window.addEventListener('hashchange',()=>location.reload())
window.addEventListener('offline',()=>{offline=true;render()})
window.addEventListener('online',()=>{offline=false;render()})
document.addEventListener('visibilitychange',()=>{if(document.hidden && $('#recipient')) close()})
connect(room)
