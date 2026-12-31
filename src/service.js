import {initializeApp} from 'firebase/app'
import {initializeAuth, browserLocalPersistence, inMemoryPersistence, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, signOut, onAuthStateChanged, deleteUser} from 'firebase/auth'
import {getFirestore, doc, getDocFromServer, runTransaction, onSnapshot, FieldPath, serverTimestamp, updateDoc,
  collection, query, where, setDoc, Bytes} from 'firebase/firestore'
import config from './firebase.json'
import {accountEmail, checkName, draw, makeCode, memberFor, recoveryMs, pendingRecoveries} from './game.js'

const app = initializeApp(config)
const auth = initializeAuth(app, {persistence:browserLocalPersistence})
const db = getFirestore(app)
const host = initializeApp(config, 'organizer')
const adminAuth = initializeAuth(host, {persistence:inMemoryPersistence})
const adminDB = getFirestore(host)
const adminEmail = import.meta.env.VITE_HOST_EMAIL || 'host@imag-santa.invalid'
const ref = (id, client = db) => doc(client,'rooms',id)
let adminRoom = null
export const isHost = id => !!id && adminRoom === id
const phoneRefFor = (room,user) => doc(ref(room),'phones',user.email.split('@')[0])
export function watchUser(room,fn,fail){
  let stop
  const off = onAuthStateChanged(auth, user=>{
    stop?.()
    if (!room || !user) return fn()
    stop=onSnapshot(phoneRefFor(room,user),{includeMetadataChanges:true}, snap=>{
      if (auth.currentUser?.uid !== user.uid || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return
      const member = memberFor(user.uid,snap.data())
      const grant = snap.data()?.grant
      const pending=pendingRequest(room)
      const approved = !!(member && grant && pending?.ticket === grant)
      if (approved) localStorage.removeItem(pendingKey(room,user.uid))
      else if (pending && pending.previous !== undefined && pending.previous !== (grant || '')) {
        localStorage.setItem(pendingKey(room,user.uid),JSON.stringify({...pending,superseded:true}))
      }
      fn(member,approved,!member)
    },fail)
  })
  return ()=>{off(); stop?.()}
}
export const watch = (id,update,fail) => onSnapshot(ref(id),{includeMetadataChanges:true}, snap => {
  if (!snap.metadata.hasPendingWrites && (!snap.metadata.fromCache || snap.exists()))
    update(snap.data(),snap.metadata.fromCache)
},fail)

export async function adminLogin(password) {
  const {user} = await signInWithEmailAndPassword(adminAuth,adminEmail,password.trim())
  const role = await getDocFromServer(doc(adminDB,'organizers',user.uid))
  if (!role.exists()) throw Error('Әкімші құқығы жоқ.')
  adminRoom = role.data().room
  return adminRoom
}
export async function adminLogout(){
  adminRoom = null
  await signOut(adminAuth)
}
const key = id => 'santa:'+id
export function myCode() {
  return auth.currentUser ? localStorage.getItem(key(auth.currentUser.uid)) : null
}
export async function logout(){
  const id = auth.currentUser?.uid
  await signOut(auth)
  if (id) localStorage.removeItem(key(id))
}
export async function login(room,number,code) {
  const password = code.replace(/[\s-]/g,'').toUpperCase()
  if (!/^[A-Z2-9]{16}$/.test(password)) throw Error('16 таңбадан тұратын жеке кодыңызды енгізіңіз.')
  const email = await accountEmail(room,number,password)
  const {user} = await signInWithEmailAndPassword(auth,email,password)
  const phone = (await getDocFromServer(phoneRefFor(room,user))).data()
  const member = memberFor(user.uid,phone)
  if (!member) {
    await logout()
    throw Error('Бұл код енді жарамсыз. Жаңа кодпен кіріңіз немесе «Кодымды ұмыттым» батырмасын басыңыз.')
  }
  localStorage.setItem(key(user.uid),password)
  return member
}

const pendingKey = (room,id) => 'santa:request:'+room+':'+id
export function pendingRequest(room) {
  const id = auth.currentUser?.uid
  return id && JSON.parse(localStorage.getItem(pendingKey(room,id)) || 'null')
}

export async function requestRecovery(room,number) {
  if (auth.currentUser) {
    const user=auth.currentUser
    const phone=(await getDocFromServer(phoneRefFor(room,user))).data()
    if (memberFor(user.uid,phone)) throw Error('Алдымен осы құрылғыдағы аккаунттан шығыңыз.')
    await logout()
  }
  // Only the requesting browser keeps the new login. The document ID stays internal.
  const password=makeCode()
  const email=await accountEmail(room,number,password)
  const {user}=await createUserWithEmailAndPassword(auth,email,password)
  const requestRef=doc(collection(ref(room),'recovery'))
  const storageKey=pendingKey(room,user.uid)
  try {
    localStorage.setItem(key(user.uid),password)
    await runTransaction(db,async tx=>{
      const phone=(await tx.get(phoneRefFor(room,user))).data()
      const game=(await tx.get(ref(room))).data()
      if (!phone || !game?.members[phone.uid]) throw Error('Тіркелген нөміріңіз бен шақыру сілтемесін тексеріңіз.')
      const previous=phone.grant || ''
      localStorage.setItem(storageKey,JSON.stringify({ticket:requestRef.id,previous,expires:Date.now()+recoveryMs}))
      tx.set(requestRef,{
        member:phone.uid, hash:email.split('@')[0], claimant:user.uid,
        previous, createdAt:serverTimestamp(), cancelled:false
      })
    })
  } catch (e) {
    localStorage.removeItem(storageKey)
    localStorage.removeItem(key(user.uid))
    await deleteUser(user).catch(()=>signOut(auth))
    throw e
  }
}

export async function cancelRecovery(room,finished=false) {
  const id=auth.currentUser.uid
  const {ticket}=pendingRequest(room)
  if (!finished) await updateDoc(doc(ref(room),'recovery',ticket),{cancelled:true})
  if (auth.currentUser?.uid!==id || pendingRequest(room)?.ticket!==ticket) return
  localStorage.removeItem(pendingKey(room,id))
  await logout()
}

export function watchDecision(room,ticket,onDeclined,fail) {
  return onSnapshot(doc(ref(room),'recovery',ticket),snap=>{
    if (!snap.metadata.hasPendingWrites && snap.data()?.decision==='declined') onDeclined()
  },err=>{if(pendingRequest(room)?.ticket===ticket) fail(err)})
}

export function watchInbox(room,update,fail) {
  // Keep one extra expiry window so an earlier approval hides its concurrent siblings.
  const recent=query(collection(ref(room,adminDB),'recovery'),
    where('createdAt','>=',new Date(Date.now()-2*recoveryMs)))
  let timer
  const stop=onSnapshot(recent,{includeMetadataChanges:true},snapshot=>{
    if (snapshot.metadata.hasPendingWrites || snapshot.metadata.fromCache) return
    const requests=snapshot.docs.map(d=>{
      const {member,previous,createdAt,cancelled,decision}=d.data()
      return {ticket:d.id,member,previous,createdAt:createdAt.toMillis(),cancelled,decision}
    })
    function refresh(){
      clearTimeout(timer)
      const pending=pendingRecoveries(requests)
      update(pending)
      if (pending.length) timer=setTimeout(refresh,Math.max(50,pending[0].createdAt+recoveryMs-Date.now()+50))
    }
    refresh()
  },err=>{clearTimeout(timer); fail(err)})
  return ()=>{clearTimeout(timer);stop()}
}

export async function decideRecovery(room,{ticket,member},approve) {
  const roomRef=ref(room,adminDB)
  const requestRef=doc(roomRef,'recovery',ticket)
  try {
    await runTransaction(adminDB,async tx=>{
      const r=(await tx.get(requestRef)).data()
      if (!r || r.cancelled || r.decision || member!==r.member) throw Error('Өтініш енді қолжетімді емес.')
      if (r.createdAt.toMillis()+recoveryMs<=Date.now()) throw Error('Өтініштің мерзімі өтті.')
      tx.update(requestRef,{decision:approve?'approved':'declined'})
      if (approve) tx.update(doc(roomRef,'phones',r.hash),{activeUid:r.claimant,grant:ticket})
    })
  } catch (e) {
    if (e.code==='permission-denied') throw Error('Өтініш қолданылған немесе мерзімі өткен. Қажет болса, жаңа өтініш жасаңыз.')
    throw e
  }
}
export async function join(room, name, number) {
  let user = auth.currentUser
  const password = user ? myCode() : makeCode()
  const email = await accountEmail(room,number,password)
  const hash = email.split('@')[0]
  const newAccount = !user
  if (user && hash !== user.email.split('@')[0]) throw Error('Алдымен осы құрылғыдағы аккаунттан шығыңыз.')
  if (!user) {
    const account = await createUserWithEmailAndPassword(auth,email,password)
    user = account.user
    localStorage.setItem(key(user.uid), password)
  }
  const roomRef = ref(room)
  const phoneRef = doc(roomRef,'phones',hash)
  const duplicate = () => Error('Бұл нөмір тіркелген. «Қайта кіру» арқылы жеке кодыңызды енгізіңіз.')
  // Claim the number and add the name atomically. Identity sign-up alone can race.
  try {
    await runTransaction(db, async tx => {
      const {state,members} = (await tx.get(roomRef)).data()
      const phone = await tx.get(phoneRef)
      if (state !== 'open') throw Error('Жеребе өтіп кетті. Тіркелу жабық.')
      if (phone.exists() && phone.data().uid !== user.uid) throw duplicate()
      if (Object.hasOwn(members,user.uid)) return
      checkName(name,members)
      if (!phone.exists()) tx.set(phoneRef,{uid:user.uid})
      tx.update(roomRef,new FieldPath('members',user.uid),name)
    })
  } catch (error) {
    // If the other client committed first, rules can reject this write before the SDK retries it.
    const owner = (await getDocFromServer(phoneRef)).data()?.uid
    if (newAccount && owner !== user.uid) {
      await deleteUser(user).catch(()=>signOut(auth))
      localStorage.removeItem(key(user.uid))
    }
    if (owner && owner !== user.uid) throw duplicate()
    throw error
  }
}
export async function removeMember(id,uid) {
  const roomRef = ref(id,adminDB)
  await runTransaction(adminDB, async tx => {
    const {state,members} = (await tx.get(roomRef)).data()
    if (state !== 'open' || !members[uid]) throw Error('Тізім өзгерді.')
    delete members[uid]
    tx.update(roomRef,{members})
  })
}
export async function assign(id, confirmed) {
  const roomRef = ref(id,adminDB)
  await runTransaction(adminDB, async tx => {
    const {state,members} = (await tx.get(roomRef)).data()
    if (state !== 'open') throw Error('Жеребе өтіп кетті.')
    const ids = Object.keys(members)
    if (ids.length !== Object.keys(confirmed).length || ids.some(uid => members[uid] !== confirmed[uid]))
      throw Error('Тізім өзгерді. Қатысушыларды қайта тексеріңіз.')
    for (const [from,to] of draw(ids)) tx.set(doc(roomRef,'gifts',from),{to})
    tx.update(roomRef,{state:'drawn'})
  })
}
export async function reveal(room,member) {
  const user = auth.currentUser
  const snap = await getDocFromServer(doc(ref(room),'gifts',member))
  if (!snap.exists() || auth.currentUser?.uid !== user.uid) throw Error('Нәтиже табылмады.')
  return snap.data().to
}

// Roster listeners receive only avatars and counts. Full photos load on demand.
export function watchProfiles(room,update,fail) {
  return onSnapshot(collection(ref(room),'profiles'),snapshot=>{
    const profiles=new Map()
    for(const d of snapshot.docs) {
      const {avatar=-1,count=0}=d.data()
      profiles.set(d.id,{avatar:avatar instanceof Bytes ? jpegUrl(avatar) : avatar,count})
    }
    update(profiles)
  },fail)
}
const jpegUrl=bytes=>'data:image/jpeg;base64,'+bytes.toBase64()
export function saveAvatar(room,member,avatar) {
  return setDoc(doc(ref(room),'profiles',member),{avatar},{merge:true})
}
export async function loadWishes(room,member) {
  const snapshot=await getDocFromServer(doc(ref(room),'wishes',member))
  return snapshot.data() || {items:[],version:0}
}
export function saveWishes(room,member,items,version) {
  const profile=doc(ref(room),'profiles',member)
  return runTransaction(db,async tx=>{
    const current=(await tx.get(profile)).data()?.version ?? 0
    if (current!==version) throw Error('Қалауыңыз басқа құрылғыда өзгерді. Бетті жауып, қайта ашыңыз.')
    tx.set(profile,{count:items.length,version:version+1},{merge:true})
    tx.set(doc(ref(room),'wishes',member),{items,version:version+1})
  })
}
