import {initializeApp} from 'firebase/app'
import {initializeAuth, browserLocalPersistence, inMemoryPersistence, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, signOut, onAuthStateChanged, deleteUser} from 'firebase/auth'
import {getFirestore, doc, getDocFromServer, runTransaction, onSnapshot, FieldPath} from 'firebase/firestore'
import config from './firebase.json'
import {accountEmail, checkName, draw, makeCode} from './game.js'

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
export const watchUser = fn => onAuthStateChanged(auth, user => fn(user?.uid))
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
  localStorage.setItem(key(user.uid),password)
  return user.uid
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
export async function reveal(room) {
  const user = auth.currentUser
  const snap = await getDocFromServer(doc(ref(room),'gifts',user.uid))
  if (!snap.exists() || auth.currentUser?.uid !== user.uid) throw Error('Нәтиже табылмады.')
  return snap.data().to
}
