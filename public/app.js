'use strict';
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=value=>'PKR '+(Math.abs(value)/100).toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const amountString=value=>(value/100).toFixed(2);
const asPaisa=value=>{const clean=value.trim();return /^\d{1,9}(\.\d{1,2})?$/.test(clean)?Number(clean.split('.')[0])*100+Number((clean.split('.')[1]||'').padEnd(2,'0')):NaN;};
let user=null, groups=[], groupId=null, groupData=null, signup=false, editing=null, toastTimer, loadVersion=0;
const initialInvite=new URLSearchParams(location.search).get('join');
let pendingInvite=initialInvite;
$('inviteNotice').hidden=!initialInvite;
async function api(path,method='GET',data) {
  const res=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json'},...(data!==undefined?{body:JSON.stringify(data)}:{})});
  const result=await res.json();
  if(!res.ok)throw new Error(result.error||'Request failed.');
  return result;
}
function notify(message,error=false){const t=$('toast');t.textContent=message;t.className=error?'error':'';t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{t.hidden=true},4500);}
function withErrors(fn){return async e=>{e?.preventDefault();try{await fn(e)}catch(err){notify(err.message,true)}};}
function options(rows,selected){return rows.map(({id,name})=>'<option value="'+esc(id)+'"'+(id===selected?' selected':'')+'>'+esc(name)+'</option>').join('');}
function setAuthMode(){signup=!signup;$('nameField').hidden=!signup;$('name').required=signup;$('password').autocomplete=signup?'new-password':'current-password';$('authTitle').textContent=signup?'Create your account':'Welcome back';$('authSub').textContent=signup?'Start tracking shared expenses.':'Log in to manage your groups.';$('authSubmit').textContent=signup?'Sign up':'Log in';$('authToggleText').textContent=signup?'Already have an account?':'New here?';$('authToggle').textContent=signup?'Log in':'Create an account';}
$('authToggle').onclick=setAuthMode;
function setLoggedOut(){user=null;groups=[];groupData=null;groupId=null;loadVersion++;$('auth').hidden=false;$('workspace').hidden=true;$('account').hidden=true;$('password').value='';}
async function loggedIn(data,preferred){
  user=data.user;$('accountName').textContent=user.name;$('account').hidden=false;$('auth').hidden=true;$('workspace').hidden=false;$('password').value='';
  if(pendingInvite){
    try{const res=await api('/join','POST',{token:pendingInvite});preferred=res.id;notify('Joined the group.');}
    catch(e){notify(e.message,true);}
    pendingInvite=null;history.replaceState(null,'',location.pathname);$('inviteNotice').hidden=true;
  }
  await loadGroups(preferred);
}
$('authForm').onsubmit=withErrors(async()=>{
  const button=$('authSubmit');button.disabled=true;
  try{await loggedIn(await api(signup?'/signup':'/login','POST',{name:$('name').value,email:$('email').value,password:$('password').value}));}
  finally{button.disabled=false;}
});
$('demo').onclick=withErrors(async()=>{const button=$('demo');button.disabled=true;try{const result=await api('/demo','POST',{});await loggedIn(result,result.group_id);}finally{button.disabled=false;}});
$('logout').onclick=withErrors(async()=>{await api('/logout','POST');setLoggedOut();notify('Logged out.');});
async function loadGroups(preferred){
  groups=(await api('/groups')).groups;
  const active=preferred||groupId;
  groupId=groups.some(g=>g.id===active)?active:groups[0]?.id||null;
  renderGroupList();
  if(groupId)await selectGroup(groupId);else{$('empty').hidden=false;$('dashboard').hidden=true;}
}
function renderGroupList(){
  $('groupList').innerHTML=groups.map(g=>'<button class="group-button '+(g.id===groupId?'selected':'')+'" data-group="'+esc(g.id)+'">'+esc(g.name)+'<small>'+g.member_count+' members</small></button>').join('')||'<p class="muted small">No groups yet.</p>';
  $('groupList').querySelectorAll('[data-group]').forEach(b=>b.onclick=withErrors(()=>selectGroup(b.dataset.group)));
}
async function selectGroup(id){
  const version=++loadVersion;
  const result=await api('/groups/'+id);
  if(version!==loadVersion)return;
  groupId=id;groupData=result;renderGroupList();renderDashboard();
}
function show(id){$(id).showModal();}
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('newGroup').onclick=$('firstGroup').onclick=()=>{$('newGroupName').value='';show('groupDialog');};
$('joinGroup').onclick=()=>{$('joinLink').value='';show('joinDialog');};
$('groupForm').onsubmit=withErrors(async e=>{e.submitter.disabled=true;try{const result=await api('/groups','POST',{name:$('newGroupName').value});$('groupDialog').close();await loadGroups(result.id);notify('Group created.');}finally{e.submitter.disabled=false;}});
$('joinForm').onsubmit=withErrors(async()=>{let token=$('joinLink').value.trim();try{token=new URL(token).searchParams.get('join')||token;}catch{}const result=await api('/join','POST',{token});$('joinDialog').close();await loadGroups(result.id);notify('Joined group.');});
$('refresh').onclick=withErrors(async()=>{await loadGroups(groupId);notify('Group refreshed.');});
$('invite').onclick=withErrors(async()=>{const invite=location.origin+'/?join='+groupData.group.invite_token;
  try{await navigator.clipboard.writeText(invite);notify('Invitation copied. Send it to your friends.');}
  catch{window.prompt('Copy this invitation link:',invite);}
});
const nameOf=id=>groupData.members.find(m=>m.id===id)?.name||'Unknown member';
const permission=exp=>exp.creator_id===user.id||groupData.group.owner_id===user.id;
function renderDashboard(){
  $('empty').hidden=true;$('dashboard').hidden=false;
  const {group,members,balances,payments,expenses,total,categories}=groupData;
  $('groupTitle').textContent=group.name;$('groupMeta').textContent=members.length+' members • PKR • '+(group.owner_id===user.id?'You own this group':'Shared group');
  $('totalSpent').textContent=money(total);
  const own=balances[user.id]||0;$('myBalance').textContent=(own>0?'+':own<0?'−':'')+money(own);$('myBalance').className=own>0?'positive':own<0?'negative':'';
  $('myBalanceHint').textContent=own>0?'You are owed this amount':own<0?'You owe this amount':'You are settled';
  $('paymentCount').textContent=payments.length;$('memberCount').textContent=members.length+' / 12';
  $('balances').innerHTML=members.map(m=>{const bal=balances[m.id]||0;return '<div class="balance-row"><div class="person"><span class="avatar">'+esc(m.name.slice(0,1).toUpperCase())+'</span><div class="names"><b>'+esc(m.name)+(m.id===user.id?' (you)':'')+'</b><div class="hint">'+(bal>0?'Gets back':bal<0?'Owes':'Settled')+'</div></div></div><strong class="'+(bal>0?'positive':bal<0?'negative':'')+'">'+(bal>0?'+':bal<0?'−':'')+money(bal)+'</strong></div>';}).join('');
  $('payments').innerHTML=payments.length?payments.map((p,i)=>'<div class="payment-row"><div><b>'+esc(nameOf(p.from_id))+'</b> pays <b>'+esc(nameOf(p.to_id))+'</b><div><strong class="positive">'+money(p.amount)+'</strong></div></div><button class="secondary" data-payment="'+i+'">Record paid</button></div>').join(''):'<p class="notice">All settled. No payments needed.</p>';
  $('payments').querySelectorAll('[data-payment]').forEach(btn=>btn.onclick=()=>openPayment(payments[Number(btn.dataset.payment)]));
  $('addPayment').disabled=members.length<2;
  const breakdown={};for(const e of expenses)breakdown[e.category]=(breakdown[e.category]||0)+e.amount;
  $('categoryChart').innerHTML=Object.entries(breakdown).sort((a,b)=>b[1]-a[1]).map(([cat,amt])=>'<div class="chart-row"><span>'+esc(cat)+'</span><div class="bar-track"><div class="bar" style="width:'+amt/total*100+'%"></div></div><strong>'+money(amt)+'</strong></div>').join('')||'<p class="muted">No expenses yet.</p>';
  const catFilter=$('filterCategory').value,memberFilter=$('filterMember').value;
  $('filterCategory').innerHTML=options([{id:'',name:'All categories'},...categories.map(c=>({id:c,name:c})),{id:'Settlement',name:'Settlements'}],catFilter);
  $('filterMember').innerHTML=options([{id:'',name:'All members'},...members],memberFilter);
  renderHistory();
}
function historyItems(){
  const f=$('filterFrom').value,t=$('filterTo').value,cat=$('filterCategory').value,mem=$('filterMember').value;
  if(f&&t&&f>t)return [];
  return [...groupData.expenses.map(e=>({...e,type:'expense'})),...groupData.settlements.map(s=>({...s,type:'settlement',category:'Settlement',description:nameOf(s.from_id)+' paid '+nameOf(s.to_id)}))]
    .filter(e=>(!f||e.date>=f)&&(!t||e.date<=t)&&(!cat||cat===e.category)&&(!mem||(e.type==='expense'?(e.payer_id===mem||e.splits.some(s=>s.user_id===mem)):(e.from_id===mem||e.to_id===mem))))
    .sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
}
function renderHistory(){
  const items=historyItems();
  $('historyList').innerHTML=items.map(e=>'<div class="history-row"><div><b>'+esc(e.description)+'</b><div class="meta hint"><span>'+esc(e.date)+'</span><span class="tag">'+esc(e.category)+'</span>'+(e.type==='expense'?'<span>Paid by '+esc(nameOf(e.payer_id))+' · '+e.splits.length+' people</span>':'<span>Payment recorded</span>')+'</div></div><div class="row-actions"><strong>'+money(e.amount)+'</strong>'+(e.type==='expense'&&permission(e)?'<button class="secondary" data-edit="'+esc(e.id)+'">Edit</button><button class="secondary danger" data-delete="'+esc(e.id)+'">Delete</button>':'')+'</div></div>').join('')||'<p class="muted">No activity matches these filters.</p>';
  $('historyList').querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>openExpense(groupData.expenses.find(e=>e.id===b.dataset.edit)));
  $('historyList').querySelectorAll('[data-delete]').forEach(b=>b.onclick=withErrors(async()=>{if(confirm('Delete this expense? All balances will be recalculated.')){await api('/groups/'+groupId+'/expenses/'+b.dataset.delete,'DELETE');await selectGroup(groupId);notify('Expense deleted.');}}));
}
for(const id of ['filterFrom','filterTo','filterCategory','filterMember'])$(id).onchange=renderHistory;
$('clearFilters').onclick=()=>{for(const id of ['filterFrom','filterTo','filterCategory','filterMember'])$(id).value='';renderHistory();};
function csvCell(x){let str=String(x??'');if(/^[=+\-@\t\r]/.test(str))str="'"+str;return '"'+str.replaceAll('"','""')+'"';}
$('export').onclick=()=>{const rows=[['Type','Date','Description','Category','Payer / sender','Recipient','Amount PKR'],...historyItems().map(e=>[e.type,e.date,e.description,e.category,nameOf(e.payer_id||e.from_id),e.to_id?nameOf(e.to_id):'',amountString(e.amount)])];const blob=new Blob([rows.map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='splitmate-history.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('addExpense').onclick=()=>openExpense();
function openExpense(exp){
  editing=exp?.id||null;
  $('expenseTitle').textContent=editing?'Edit expense':'Add expense';$('expenseError').textContent='';
  $('expenseDesc').value=exp?.description||'';$('expenseAmount').value=exp?amountString(exp.amount):'';$('expenseDate').value=exp?.date||today();
  $('expenseCategory').innerHTML=options(groupData.categories.map(c=>({id:c,name:c})),exp?.category||'Food');
  $('expensePayer').innerHTML=options(groupData.members,exp?.payer_id||user.id);$('splitMode').value=exp?.split_mode||'equal';
  $('participants').innerHTML=groupData.members.map(m=>{const share=exp?.splits.find(s=>s.user_id===m.id);return '<div class="participant" data-id="'+esc(m.id)+'"><input type="checkbox" id="p-'+esc(m.id)+'" '+(!exp||share?'checked':'')+'><label for="p-'+esc(m.id)+'">'+esc(m.name)+'</label><div><input type="text" inputmode="decimal" class="custom-share" aria-label="'+esc(m.name)+' exact amount" value="'+(share?amountString(share.amount):'')+'"><div class="share"></div></div></div>';}).join('');
  $('participants').querySelectorAll('input').forEach(i=>i.oninput=updateSplit);
  updateSplit();show('expenseDialog');
}
function selectedRows(){return [...$('participants').querySelectorAll('.participant')].filter(r=>r.querySelector('input[type=checkbox]').checked);}
function updateSplit(){
  const amount=asPaisa($('expenseAmount').value),custom=$('splitMode').value==='custom',selected=selectedRows(),ordered=selected.map(r=>r.dataset.id).sort();
  let sum=0,valid=true;
  for(const r of $('participants').querySelectorAll('.participant')){
    const included=r.querySelector('input[type=checkbox]').checked,field=r.querySelector('.custom-share'),display=r.querySelector('.share');field.hidden=!custom;field.disabled=!included;display.hidden=custom;
    if(included&&custom){const val=asPaisa(field.value);if(!Number.isFinite(val))valid=false;else sum+=val;}
    if(!custom)display.textContent=included&&Number.isFinite(amount)&&selected.length?amountString(Math.floor(amount/selected.length)+(ordered.indexOf(r.dataset.id)<amount%selected.length?1:0)):'—';
  }
  $('splitPreview').textContent=!selected.length?'Select at least one member.':!Number.isFinite(amount)||amount<=0?'Enter a positive amount (max 2 decimal places).':custom?valid?'Allocated '+money(sum)+' of '+money(amount)+(sum===amount?' · Total matches.':' · Must match exactly.'):'Enter an exact amount for each selected member.':'Split equally between '+selected.length+' members; leftover paisa assigned consistently.';
}
$('expenseAmount').oninput=$('splitMode').onchange=updateSplit;
$('expenseForm').onsubmit=async e=>{e.preventDefault();$('expenseError').textContent='';$('expenseSave').disabled=true;
  try{const payload={description:$('expenseDesc').value,amount:$('expenseAmount').value,date:$('expenseDate').value,category:$('expenseCategory').value,payer_id:$('expensePayer').value,split_mode:$('splitMode').value,participants:selectedRows().map(r=>({user_id:r.dataset.id,amount:r.querySelector('.custom-share').value}))};
    await api('/groups/'+groupId+'/expenses'+(editing?'/'+editing:''),editing?'PATCH':'POST',payload);$('expenseDialog').close();await selectGroup(groupId);notify(editing?'Expense updated.':'Expense added.');
  }catch(err){$('expenseError').textContent=err.message;}finally{$('expenseSave').disabled=false;}
};
$('addPayment').onclick=()=>openPayment();
function openPayment(p){$('payFrom').innerHTML=options(groupData.members,p?.from_id||user.id);$('payTo').innerHTML=options(groupData.members,p?.to_id||groupData.members.find(m=>m.id!==user.id)?.id);$('payAmount').value=p?amountString(p.amount):'';$('payDate').value=today();$('paymentError').textContent='';show('paymentDialog');}
$('paymentForm').onsubmit=async e=>{e.preventDefault();$('paymentError').textContent='';const button=e.submitter;button.disabled=true;try{await api('/groups/'+groupId+'/settlements','POST',{from_id:$('payFrom').value,to_id:$('payTo').value,amount:$('payAmount').value,date:$('payDate').value});$('paymentDialog').close();await selectGroup(groupId);notify('Payment recorded.');}catch(err){$('paymentError').textContent=err.message;}finally{button.disabled=false;}};
(async()=>{try{const res=await api('/me');await loggedIn(res);}catch{setLoggedOut();}})();
