import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkName, draw, normalizeName, phoneNumber, makeCode, accountEmail, memberFor, ticketId} from '../src/game.js'

test('group size, uniqueness and exclusion of self', () => {
  assert.throws(() => draw([]))
  assert.throws(() => draw(['A']))
  assert.throws(() => draw(['A','B','A']))
  for (const n of [2,3,4,5,7,10,17,20,31,50,100,200]) {
    const ids = Array.from({length:n},(_,i) => 'uid'+i)
    for (let j = 0; j < 80; j++) {
      const results = draw(ids)
      assert.deepEqual(results.map(([id]) => id), ids)
      assert.deepEqual(new Set(results.map(([,to]) => to)), new Set(ids))
      assert.ok(results.every(([id,to]) => id !== to))
    }
  }
})

test('local formats are the same account, invalid inputs are rejected', async () => {
  const numbers = ['+7 (700) 123-45-67','8 700 123 45 67','7001234567','77001234567']
  for (const value of numbers) assert.equal(phoneNumber(value), '+77001234567')
  for (const value of ['+7', '123', '+7 000 000 00 00', '7001234567a','+770012345678','97001234567'])
    assert.equal(phoneNumber(value), null)
  const emails = await Promise.all(numbers.map(n => accountEmail('a', phoneNumber(n),'a')))
  assert.equal(new Set(emails).size, 1)
  assert.notEqual(emails[0], await accountEmail('b', phoneNumber(numbers[0]),'a'))
  const other = await accountEmail('a',phoneNumber(numbers[1]),'b')
  assert.notEqual(emails[0],other)
  assert.equal(emails[0].split('@')[0],other.split('@')[0])
  assert.match(makeCode(), /^[A-Z2-9]{16}$/)
})
test('Kazakh names and duplicate names', () => {
  const members = {a:'Әлия Мұсаева'}
  assert.equal(normalizeName('  Әлия   Мұсаева  '), members.a)
  assert.throws(() => checkName('ӘЛИЯ МҰСАЕВА',members))
  assert.throws(() => checkName(' ',members))
  assert.throws(() => checkName('<b>',members))
  checkName('Әлия Б.',members)
  checkName('Ғұсман',members)
})

test('only the current login can use the original seat after each recovery', () => {
  const phone = {uid:'original'}
  assert.equal(memberFor('original',phone),'original')
  assert.equal(memberFor('pending',phone),undefined)
  for (const activeUid of ['replacement','second']) {
    const old = phone.activeUid || phone.uid
    phone.activeUid = activeUid
    assert.equal(memberFor(old,phone),undefined)
    assert.equal(memberFor('original',phone),undefined)
    assert.equal(memberFor(activeUid,phone),'original')
  }
})
test('approval accepts a formatted ticket and rejects private codes and paths', () => {
  assert.equal(ticketId(' abcd efgh-jk23 '),'ABCDEFGHJK23')
  for (const value of ['','000000000000','ABCD/EFGHABCD','ABCDEFGHJKL',makeCode()])
    assert.throws(()=>ticketId(value))
  const ticket = makeCode().slice(0,12)
  assert.equal(ticketId(ticket),ticket)
})
