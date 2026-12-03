import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseMoney,equalSplit,exactSplit,balances,minimumPayments} from '../src/money.mjs';

const members=['a','b','c'].map(id=>({id}));
function expense(payer_id,amount,ids=['a','b','c']) {return {payer_id,amount,splits:equalSplit(amount,ids)};}
const example=[expense('a',900000),expense('b',300000)];
test('T1: trip example',()=> {
  const net=balances(members,example,[]);
  assert.deepEqual(net,{a:500000,b:-100000,c:-400000});
  assert.deepEqual(minimumPayments(net),[{from_id:'c',to_id:'a',amount:400000},{from_id:'b',to_id:'a',amount:100000}]);
});
test('T2: distribute extra paisa with no lost money',()=>{
  assert.deepEqual(equalSplit(10000,['c','b','a']),[{user_id:'a',amount:3334},{user_id:'b',amount:3333},{user_id:'c',amount:3333}]);
});
test('T3/T4 exact splits valid and rejected',()=>{
  const shares=exactSplit(50000,[{user_id:'a',amount:'100'},{user_id:'b',amount:'150'},{user_id:'c',amount:'250'}]);
  assert.deepEqual(balances(members,[{payer_id:'a',amount:50000,splits:shares}],[]),{a:40000,b:-15000,c:-25000});
  assert.throws(()=>exactSplit(50000,[{user_id:'a',amount:'100'},{user_id:'b',amount:'100'},{user_id:'c',amount:'200'}]),/equal/);
});
test('T5: partial settlement adjusts balance signs',()=>{
  assert.deepEqual(balances(members,example,[{from_id:'c',to_id:'a',amount:250000}]),{a:250000,b:-100000,c:-150000});
});
test('T6: exact minimum, including independent zero-sum pair',()=>{
  const net={a:800,b:700,c:600,d:-900,e:-800,f:-400};
  const result=minimumPayments(net);
  assert.equal(result.length,4);
  const after={...net};
  for (const p of result){after[p.from_id]+=p.amount;after[p.to_id]-=p.amount;}
  assert.ok(Object.values(after).every(x=>x===0));
});
test('T7: payer can be outside participants',()=>{
  assert.deepEqual(balances(members,[expense('a',9000,['b','c'])],[]),{a:9000,b:-4500,c:-4500});
});
test('T8: zero net and full settlement',()=>{
  assert.deepEqual(minimumPayments({a:0,b:0}),[]);
  assert.deepEqual(balances(members,example,minimumPayments(balances(members,example,[]))),{a:0,b:0,c:0});
});
test('T9: recompute after edit/delete',()=>{
  assert.deepEqual(balances(members,[expense('a',3000)],[]),{a:2000,b:-1000,c:-1000});
  assert.deepEqual(balances(members,[],[]),{a:0,b:0,c:0});
});
test('T10: invalid money, duplicate and zero shares',()=>{
  assert.equal(parseMoney('0.01'),1);
  assert.equal(parseMoney('123.4'),12340);
  for(const x of ['-1','0','0.001','1e3','NaN','1,000','1000000000']) assert.throws(()=>parseMoney(x));
  assert.throws(()=>equalSplit(100,['a','a']));
  assert.throws(()=>exactSplit(100,[{user_id:'a',amount:'0'},{user_id:'a',amount:'1'}]));
  assert.deepEqual(exactSplit(100,[{user_id:'a',amount:'0'},{user_id:'b',amount:'1'}]),[{user_id:'a',amount:0},{user_id:'b',amount:100}]);
});
test('12 member limit: settlement covers every nonzero balance',()=>{
  const net=Object.fromEntries(Array.from({length:12},(_,i)=>['u'+i, i<6 ? i+1 : -(i-5)]));
  const result=minimumPayments(net);
  assert.equal(result.length,6);
  for(const p of result){net[p.from_id]+=p.amount;net[p.to_id]-=p.amount;}
  assert.ok(Object.values(net).every(x=>x===0));
});
