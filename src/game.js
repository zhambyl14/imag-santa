export const normalizeName = input => input.normalize('NFC').trim().replace(/\s+/gu, ' ')
export const nameKey = input => normalizeName(input).toLocaleLowerCase('kk-KZ')

export function phoneNumber(input) {
  if (!/^\+?[\d ()-]+$/.test(input.trim())) return null
  const digits = input.replace(/\D/g, '')
  const local = digits.length === 11 && /^[78]/.test(digits) ? digits.slice(1) : digits
  return /^[67]\d{9}$/.test(local) ? '+7' + local : null
}

export function checkName(name, members) {
  if (!/^[\p{L}][\p{L}\p{M} .'’\-]{0,35}$/u.test(name))
    throw Error('Атыңызды әріптермен жазыңыз (36 таңбаға дейін).')
  if (Object.values(members).some(value => nameKey(value) === nameKey(name)))
    throw Error('Бұл ат тізімде бар. Аттас болсаңыз, тегіңізді де жазыңыз.')
}

// Rejection sampling avoids modulo bias, including for non-power-of-two group sizes.
function randomIndex(n) {
  const word = new Uint32Array(1)
  const limit = 2 ** 32 - (2 ** 32 % n)
  do crypto.getRandomValues(word)
  while (word[0] >= limit)
  return word[0] % n
}

export function draw(ids) {
  if (ids.length < 2 || new Set(ids).size !== ids.length) throw Error('Кемінде екі бөлек қатысушы қажет.')
  const recipients = [...ids]
  do {
    for (let i = recipients.length - 1; i > 0; i--) {
      const j = randomIndex(i + 1)
      ;[recipients[i], recipients[j]] = [recipients[j], recipients[i]]
    }
  } while (recipients.some((id, i) => id === ids[i]))
  return ids.map((id, i) => [id, recipients[i]])
}

export function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from({length: 16}, () => alphabet[randomIndex(alphabet.length)]).join('')
}

// A replacement login inherits the original roster ID, never a new gift.
export function memberFor(accountId, phone) {
  if (!phone) return accountId
  return (phone.activeUid ?? phone.uid) === accountId ? phone.uid : undefined
}

export const recoveryMs = 15 * 60 * 1000

export function pendingRecoveries(requests,now=Date.now()) {
  const consumed = new Set(requests.filter(r=>r.decision==='approved').map(r=>r.member+':'+r.previous))
  return requests.filter(r=>!r.cancelled && !r.decision && r.createdAt+recoveryMs>now
    && !consumed.has(r.member+':'+r.previous)).sort((a,b)=>a.createdAt-b.createdAt)
}

async function digest(input) {
  const bytes = new TextEncoder().encode(input)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('')
}

export async function accountEmail(room, number, code) {
  const phone = await digest(room + ':' + number)
  const tag = (await digest(room + ':' + code)).slice(0,20)
  return phone + '@' + tag + '.join.imag-santa.invalid'
}
