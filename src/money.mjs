// Money is represented exclusively as integer paisa.
export const MAX_AMOUNT = 100_000_000_00;
export function parseMoney(value, allowZero = false) {
  if (typeof value !== 'string' || !/^\d{1,9}(\.\d{1,2})?$/.test(value.trim())) {
    throw new Error('Enter a valid amount with at most two decimal places.');
  }
  const [whole, fraction = ''] = value.trim().split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(amount) || amount > MAX_AMOUNT || amount < (allowZero ? 0 : 1)) {
    throw new Error('Amount is outside the allowed range.');
  }
  return amount;
}
export function equalSplit(amount, ids) {
  if (!Number.isSafeInteger(amount) || amount <= 0 || !ids.length || new Set(ids).size !== ids.length) {
    throw new Error('Select at least one unique participant and a positive amount.');
  }
  const ordered = [...ids].sort();
  const base = Math.floor(amount / ordered.length);
  return ordered.map((id, i) => ({ user_id: id, amount: base + (i < amount % ordered.length ? 1 : 0) }));
}
export function exactSplit(amount, shares) {
  if (!shares.length || new Set(shares.map(s => s.user_id)).size !== shares.length) {
    throw new Error('Select at least one unique participant.');
  }
  const parsed = shares.map(s => ({user_id: s.user_id, amount: parseMoney(s.amount, true)}));
  if (parsed.reduce((sum, s) => sum + s.amount, 0) !== amount) throw new Error('Custom shares must equal the total exactly.');
  return parsed;
}
export function balances(members, expenses, settlements) {
  const result = Object.fromEntries(members.map(m => [m.id, 0]));
  for (const exp of expenses) {
    if (!(exp.payer_id in result)) throw new Error('Unknown payer');
    result[exp.payer_id] += exp.amount;
    for (const share of exp.splits) {
      if (!(share.user_id in result)) throw new Error('Unknown participant');
      result[share.user_id] -= share.amount;
    }
  }
  for (const payment of settlements) {
    if (!(payment.from_id in result) || !(payment.to_id in result)) throw new Error('Unknown settlement member');
    result[payment.from_id] += payment.amount;
    result[payment.to_id] -= payment.amount;
  }
  if (Object.values(result).some(n => !Number.isSafeInteger(n)) || Object.values(result).reduce((a,b) => a+b,0) !== 0) {
    throw new Error('Invalid ledger: balances must sum to zero.');
  }
  return result;
}
// Each zero-sum component with k nonzero balances requires at least k-1 transfers.
// Maximize disjoint zero-sum components, then pair creditors and debtors inside each.
export function minimumPayments(net) {
  const items = Object.entries(net).filter(([, b]) => b !== 0).sort(([a],[b]) => a.localeCompare(b));
  const n = items.length;
  if (!n) return [];
  if (n > 12 || items.some(([, b]) => !Number.isSafeInteger(b)) || items.reduce((s,[,b])=>s+b,0)!==0) throw new Error('Cannot settle these balances.');
  const size = 1 << n, sums = Array(size).fill(0);
  for (let mask = 1; mask < size; mask++) {
    const bit = mask & -mask;
    sums[mask] = sums[mask ^ bit] + items[Math.log2(bit)][1];
  }
  const memo = new Map([[0, []]]);
  function partition(mask) {
    if (memo.has(mask)) return memo.get(mask);
    const first = mask & -mask;
    let best = [mask];
    for (let sub = (mask-1)&mask; sub; sub = (sub-1)&mask) {
      if (!(sub&first) || sums[sub]!==0) continue;
      const candidate = [sub, ...partition(mask^sub)];
      if (candidate.length > best.length) best = candidate;
    }
    memo.set(mask,best);
    return best;
  }
  const transfers = [];
  for (const mask of partition(size-1)) {
    const subset = items.filter((_, i) => mask&(1<<i));
    const debt = subset.filter(([,b])=>b<0).map(([id,b])=>({id,amount:-b})).sort((a,b)=>b.amount-a.amount);
    const credit = subset.filter(([,b])=>b>0).map(([id,b])=>({id,amount:b})).sort((a,b)=>b.amount-a.amount);
    let i=0,j=0;
    while(i<debt.length && j<credit.length) {
      const amount=Math.min(debt[i].amount,credit[j].amount);
      transfers.push({from_id:debt[i].id,to_id:credit[j].id,amount});
      debt[i].amount-=amount; credit[j].amount-=amount;
      if (!debt[i].amount) i++;
      if (!credit[j].amount) j++;
    }
  }
  return transfers;
}
