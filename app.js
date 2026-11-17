'use strict';
/* ===== 1. Constants ===== */
const KEY='pupRenthubV1',TOS={v:'v1.0',date:'2026-08-01',text:'Renters must return items at an approved campus spot in the agreed condition. A refundable deposit is held during the rental. If an item is damaged, lost, returned late or not collected, staff may award compensation from the deposit, capped at the item’s listed replacement value. Condition reports and confirmation photos are used as evidence.'};
const CATS=['Calculators','Lab Gowns','Books','Drafting/Engineering Tools'],ICON={'Calculators':'🧮','Lab Gowns':'🥼','Books':'📚','Drafting/Engineering Tools':'📐'};
const CAMPUSES=['PUP Manila – CEA','PUP Manila – COC','PUP Manila – ITECH'],CONDS=['Excellent','Good','Fair','Damaged'],REASONS=['Damage','Loss','Late Return','No-Show'];
const NAV={browse:'Browse items',rentals:'My rentals',listings:'My listings',signup:'Sign up',users:'Users & verification',spots:'Meetup spots',disputes:'Disputes & terms log'};
const ROLES={renter:['browse','rentals','signup'],owner:['browse','listings','signup'],admin:['users','spots','disputes']};
const RLABEL={renter:'Student (Renter)',owner:'Item Owner',admin:'Admin / Staff'};
const STEPS=['requested','approved','meetup_agreed','handed_over','returned','closed'];

/* ===== 2. State & persistence (localStorage) ===== */
const now=()=>new Date().toISOString();
const I=(id,cat,owner,title,desc,cond,price,deposit,repl)=>({id,cat,owner,title,desc,cond,price,deposit,repl,status:'Available'});
function seed(){const t=now();return{seq:100,role:'renter',view:'browse',f:{q:'',cat:'',st:''},acting:{renter:1,owner:2,admin:3},
users:[
{id:1,name:'Ana Reyes',email:'ana.reyes@pup.edu.ph',sid:'2023-01234-MN-0',campus:CAMPUSES[0],handle:'Messenger: m.me/ana.reyes',status:'verified',role:'student'},
{id:2,name:'Ben Santos',email:'ben.santos@pup.edu.ph',sid:'2022-05678-MN-0',campus:CAMPUSES[1],handle:'Messenger: m.me/ben.santos',status:'verified',role:'student'},
{id:3,name:'Prof. Dela Cruz',email:'staff@pup.edu.ph',sid:'STAFF-001',campus:CAMPUSES[0],handle:'—',status:'verified',role:'admin'},
{id:4,name:'Carla Lim',email:'carla.lim@pup.edu.ph',sid:'2024-02222-MN-0',campus:CAMPUSES[2],handle:'Instagram: @carla.lim',status:'pending',role:'student'}],
items:[
I(1,CATS[0],2,'Casio fx-991EX Calculator','Scientific calculator, 552 functions. Great for board exams.','Slight scratch on the cover',25,200,1100),
I(2,CATS[0],2,'Casio fx-570ES Plus','Reliable scientific calculator with fresh batteries.','Like new',20,150,900),
I(3,CATS[1],2,'White Lab Gown (Medium)','Cotton lab gown for chemistry and physics labs.','Washed, no stains',15,100,450),
I(4,CATS[1],1,'Lab Gown (Large)','Full-length lab gown with PUP patch.','Minor fading on sleeves',15,100,450),
I(5,CATS[2],2,'Engineering Mechanics: Statics','Hibbeler 14th edition, lightly highlighted.','Good, soft cover edges worn',12,150,900),
I(6,CATS[2],2,'Calculus: Early Transcendentals','Stewart textbook with solved examples.','Good',10,150,1200),
I(7,CATS[3],2,'T-Square & Drafting Set','T-square, triangles, compass and French curve.','Complete set',30,250,1500)],
spots:[{id:1,name:'Main Library Lobby',on:true},{id:2,name:'CEA Guard House',on:true},{id:3,name:'Lagoon Entrance',on:true},{id:4,name:'Charlie del Rosario Bldg',on:true},{id:5,name:'Old Canteen (closed)',on:false}],
rentals:[],meetups:[],reports:[],payments:[],disputes:[],reviews:[],
terms:[{user:1,v:TOS.v,rental:null,at:t},{user:2,v:TOS.v,rental:null,at:t}]}}
let S=load();
function load(){try{const d=JSON.parse(localStorage.getItem(KEY));if(d&&d.users)return d}catch(e){}return seed()}
function save(){try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}}
function commit(){save();render()}

/* ===== 3. Helpers ===== */
const $=(s)=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const peso=n=>'₱'+Number(n).toLocaleString('en-PH');
const by=(a,id)=>a.find(x=>x.id===id);
const nid=()=>S.seq++;
const me=()=>by(S.users,S.acting[S.role]);
const when=d=>d?new Date(d).toLocaleString('en-PH',{dateStyle:'medium',timeStyle:d.length>10?'short':undefined}):'—';
const hash=s=>{let h=5381;for(const c of s)h=((h<<5)+h+c.charCodeAt(0))>>>0;return'demo$'+h.toString(16)};
const avg=id=>{const v=S.reviews.filter(r=>r.to===id);return v.length?`★ ${(v.reduce((a,r)=>a+r.rating,0)/v.length).toFixed(1)} (${v.length})`:'No reviews yet'};
const badge=s=>`<span class="badge ${/verified|completed|refunded|resolved|closed|Available|agreed|done/.test(s)?'ok':/pending|open|held|requested|proposed/.test(s)?'warn':/Rented|disputed|rejected|cancelled/.test(s)?'bad':''}">${esc(s)}</span>`;
const fail=m=>(toast(m,'bad'),false);
let tt;function toast(m,k=''){const t=$('#toast');t.textContent=m;t.className='show '+k;clearTimeout(tt);tt=setTimeout(()=>t.className='',3800)}
function modal(h){$('#dlg').innerHTML=h;$('#dlg').showModal()}
const spotOpts=()=>S.spots.filter(s=>s.on).map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('');
const spotName=id=>(by(S.spots,id)||{}).name||'—';
const cancel='<button class="btn ghost" type="button" data-act="close">Cancel</button>';

/* ===== 4. Views ===== */
const grid=()=>{const{q,cat,st}=S.f,k=q.toLowerCase();
  return S.items.filter(i=>(!cat||i.cat===cat)&&(!st||i.status===st)&&(i.title+i.desc).toLowerCase().includes(k)).map(card).join('')||'<p class="empty">No items match. Clear a filter or search a different word.</p>'};
function card(i){const o=by(S.users,i.owner),can=S.role==='renter'&&i.status==='Available'&&i.owner!==me().id;
  const label=S.role!=='renter'?'Switch to Student role to rent':i.owner===me().id?'This is your listing':i.status==='Rented'?'Currently rented':'Request to rent';
  return`<article class="card item"><div class="row"><span class="ico" aria-hidden="true">${ICON[i.cat]}</span>${badge(i.status)}</div>
  <p class="tag">${esc(i.cat)}</p><h3>${esc(i.title)}</h3><p class="mut small">${esc(i.desc)}</p><p class="mut small">Condition: ${esc(i.cond)}</p>
  <dl class="money"><div><dt>Per day</dt><dd>${peso(i.price)}</dd></div><div><dt>Deposit</dt><dd>${peso(i.deposit)}</dd></div><div><dt>Replacement</dt><dd>${peso(i.repl)}</dd></div></dl>
  <p class="small">Owner: ${esc(o.name)} · ${avg(o.id)}</p>
  <button class="btn" type="button" data-act="req" data-id="${i.id}" ${can?'':'disabled'}>${label}</button></article>`}
const VIEWS={
browse:()=>`<section class="hero"><h1>Borrow what you need. Lend what you don’t.</h1><p>RentHub is a campus-only marketplace for verified PUP Manila students. Rent calculators, lab gowns, books and drafting tools for a few days instead of buying them. Every exchange happens at an approved campus spot and is backed by photos, condition reports and a refundable deposit.</p></section>
 <section aria-label="Catalog"><form id="filt" class="filters" role="search"><label>Search<input type="search" name="q" value="${esc(S.f.q)}" placeholder="e.g. calculator"></label>
 <label>Category<select name="cat"><option value="">All categories</option>${CATS.map(c=>`<option ${S.f.cat===c?'selected':''}>${c}</option>`).join('')}</select></label>
 <label>Availability<select name="st"><option value="">All</option>${['Available','Rented'].map(c=>`<option ${S.f.st===c?'selected':''}>${c}</option>`).join('')}</select></label></form>
 <div class="grid" id="grid">${grid()}</div></section>`,
rentals:()=>{const m=me(),rs=S.rentals.filter(r=>r.renter===m.id).reverse();
  return`<h1>My rentals</h1>${rs.map(rc).join('')||'<p class="empty">No rentals yet. Open Browse items and request something.</p>'}`},
listings:()=>{const m=me(),mine=S.items.filter(i=>i.owner===m.id),inc=S.rentals.filter(r=>by(S.items,r.item).owner===m.id).reverse();
  return`<h1>My listings</h1><div class="card"><h2>Post a new item</h2><form id="f-item"><div class="grid2">
  <label>Title<input name="title" required maxlength="60"></label><label>Category<select name="cat">${CATS.map(c=>`<option>${c}</option>`).join('')}</select></label></div>
  <label>Description<textarea name="desc" rows="2" required></textarea></label><label>Condition notes<input name="cond" required placeholder="e.g. slight scratch on the cover"></label>
  <div class="grid2"><label>Price per day (₱)<input type="number" name="price" min="1" required></label><label>Deposit (₱)<input type="number" name="deposit" min="0" required></label>
  <label>Replacement value (₱)<input type="number" name="repl" min="1" required></label></div><button class="btn" type="submit">Publish listing</button></form></div>
  <h2 style="margin-top:1.5rem">Your items</h2><div class="grid">${mine.map(i=>`<article class="card"><div class="row"><h3>${esc(i.title)}</h3>${badge(i.status)}</div><p class="mut small">${peso(i.price)}/day · deposit ${peso(i.deposit)} · replacement ${peso(i.repl)}</p></article>`).join('')||'<p class="empty">No listings yet.</p>'}</div>
  <h2 style="margin-top:1.5rem">Requests & rentals on your items</h2>${inc.map(rc).join('')||'<p class="empty">No requests yet.</p>'}`},
signup:()=>`<h1>Create your student account</h1><div class="card"><form id="f-sign"><div class="grid2">
  <label>Full name<input name="name" required autocomplete="name"></label><label>PUP school email<input type="email" name="email" required placeholder="name@pup.edu.ph"></label>
  <label>Student ID number<input name="sid" required placeholder="2023-01234-MN-0"></label><label>Campus<select name="campus">${CAMPUSES.map(c=>`<option>${c}</option>`).join('')}</select></label>
  <label>Password (8+ characters)<input type="password" name="pw" minlength="8" required autocomplete="new-password"></label>
  <label>Chat platform<select name="platform"><option>Messenger</option><option>Instagram</option><option>Telegram</option></select></label></div>
  <label>Messenger / social handle<input name="handle" required placeholder="m.me/yourname"></label>
  <details><summary>Read Terms of Service ${TOS.v} (effective ${TOS.date})</summary><p class="small">${TOS.text}</p></details>
  <label class="chk"><input type="checkbox" name="tos" required> I accept the Terms of Service ${TOS.v}. The version and time are recorded.</label>
  <button class="btn" type="submit">Create account</button></form></div>`,
users:()=>`<h1>Users & verification</h1><div class="card scroll"><table><caption class="sr" style="text-align:left;padding-bottom:.4rem">Student accounts</caption><thead><tr><th>Name</th><th>Email</th><th>Student ID</th><th>Campus</th><th>Handle</th><th>Status</th><th></th></tr></thead><tbody>
  ${S.users.filter(u=>u.role!=='admin').map(u=>`<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(u.sid)}</td><td>${esc(u.campus)}</td><td>${esc(u.handle)}</td><td>${badge(u.status)}</td>
  <td><button class="btn ${u.status==='verified'?'ghost':''}" type="button" data-act="verify" data-id="${u.id}">${u.status==='verified'?'Revoke':'Approve'}</button></td></tr>`).join('')}</tbody></table></div>`,
spots:()=>`<h1>Approved meetup spots</h1><p class="mut">Meetups can only be scheduled at active spots. Turning one off keeps past records.</p><div class="grid">
  ${S.spots.map(s=>`<article class="card row"><div><h3>${esc(s.name)}</h3>${badge(s.on?'Available':'Rented').replace(/Available|Rented/,s.on?'Active':'Inactive')}</div><button class="btn ghost" type="button" data-act="spot" data-id="${s.id}">${s.on?'Turn off':'Turn on'}</button></article>`).join('')}</div>`,
disputes:()=>`<h1>Disputes</h1>${S.disputes.slice().reverse().map(dcard).join('')||'<p class="empty">No disputes filed.</p>'}
  <h2 style="margin-top:1.5rem">Terms acceptance log</h2><div class="card scroll"><table><thead><tr><th>Student</th><th>Version</th><th>Applies to</th><th>Accepted at</th></tr></thead><tbody>
  ${S.terms.slice().reverse().map(t=>`<tr><td>${esc(by(S.users,t.user).name)}</td><td>${t.v}</td><td>${t.rental?'Rental #'+t.rental:'Sign-up'}</td><td>${when(t.at)}</td></tr>`).join('')}</tbody></table></div>`};

/* ===== 5. Rental card, evidence table, dispute card ===== */
function cmp(r){const h=S.reports.find(x=>x.rental===r.id&&x.stage==='handover'),t=S.reports.find(x=>x.rental===r.id&&x.stage==='return');if(!h&&!t)return'';
  const row=(l,x)=>x?`<tr><th scope="row">${l}</th><td>${x.cond}</td><td>${esc(x.notes)||'—'}</td><td>📷 ${esc(x.photo)}</td><td>${esc(by(S.users,x.by).name)}</td></tr>`:`<tr><th scope="row">${l}</th><td colspan="4" class="mut">Not recorded yet</td></tr>`;
  const worse=h&&t&&CONDS.indexOf(t.cond)>CONDS.indexOf(h.cond);
  return`<div class="scroll"><table><thead><tr><th>Stage</th><th>Condition</th><th>Notes</th><th>Photo</th><th>Recorded by</th></tr></thead><tbody>${row('Handover',h)}${row('Return',t)}</tbody></table></div>
  ${worse?`<p class="alert">Condition worsened: ${h.cond} → ${t.cond}.</p>`:h&&t?'<p class="okmsg">No condition change between handover and return.</p>':''}`}
function rc(r){const it=by(S.items,r.item),rn=by(S.users,r.renter),ow=by(S.users,it.owner),m=me(),isR=m.id===r.renter,isO=m.id===it.owner;
  const ho=S.meetups.find(x=>x.rental===r.id&&x.stage==='handover'),pays=S.payments.filter(p=>p.rental===r.id),idx=STEPS.indexOf(r.status);
  const open=!['requested','rejected','cancelled'].includes(r.status),other=isR?ow:rn;
  const A=[],b=(act,l,c='',x='')=>A.push(`<button class="btn ${c}" type="button" data-act="${act}" data-id="${r.id}" ${x}>${l}</button>`),wait=t=>A.push(`<span class="mut small">${t}</span>`);
  if(r.status==='requested'){if(isO){b('approve','Approve request');b('decline','Decline','ghost')}if(isR)b('cancel','Cancel request','ghost')}
  if(r.status==='approved'){if(!ho)b('sched','Propose handover spot');else if(ho.by!==m.id&&(isR||isO))b('agree','Agree to spot & time');else wait('Waiting for the other student to agree.')}
  if(r.status==='meetup_agreed'){if(!pays.length){if(isR)b('pay','Pay fee + deposit');else wait('Waiting for the renter to pay.')}else b('log','Log handover','','data-stage="handover"')}
  if(r.status==='handed_over')b('log','Log return','','data-stage="return"');
  if(r.status==='returned'&&isO)b('settle','Settle & refund deposit');
  if(['approved','meetup_agreed','handed_over','returned'].includes(r.status)&&(isR||isO))b('dispute','File dispute','danger');
  if(r.status==='closed'&&(isR||isO)&&!S.reviews.some(v=>v.rental===r.id&&v.by===m.id))b('review','Rate & review');
  const late=r.returnedAt&&r.returnedAt.slice(0,10)>r.end?`<p class="alert">Returned ${Math.round((new Date(r.returnedAt.slice(0,10))-new Date(r.end))/864e5)} day(s) late.</p>`:'';
  const dsp=S.disputes.find(d=>d.rental===r.id);
  return`<article class="card rc"><div class="row"><h3>${esc(it.title)}</h3>${badge(r.status)}</div>
  <p class="small mut">Renter: ${esc(rn.name)} · Owner: ${esc(ow.name)} · ${when(r.start)} to ${when(r.end)}</p>
  ${idx>=0?`<ol class="steps" aria-label="Progress">${STEPS.map((s,k)=>`<li class="${k<idx?'done':k===idx?'cur':''}">${s.replace('_',' ')}</li>`).join('')}</ol>`:''}
  <p>${open&&(isR||isO)?`Chat with ${esc(other.name)}: <strong>${esc(other.handle)}</strong>`:'Messenger/social handle unlocks once the owner approves.'}</p>
  ${S.meetups.filter(x=>x.rental===r.id).map(x=>`<p class="small">📍 ${x.stage}: ${esc(spotName(x.loc))} · ${when(x.at)} ${badge(x.status)}</p>`).join('')}
  ${pays.length?`<div class="scroll"><table><thead><tr><th>Payment</th><th>Amount</th><th>Status</th></tr></thead><tbody>${pays.map(p=>`<tr><td>${p.type}</td><td>${peso(p.amount)}</td><td>${badge(p.status)}</td></tr>`).join('')}</tbody></table></div>`:`<p class="small">Estimated: fee ${peso(r.fee)} + deposit ${peso(r.deposit)} (refundable).</p>`}
  ${cmp(r)}${late}${dsp?`<p class="alert">Dispute (${dsp.reason}): ${dsp.status}${dsp.status==='resolved'?` · compensation ${peso(dsp.award)}`:''}</p>`:''}
  ${S.reviews.filter(v=>v.rental===r.id).map(v=>`<p class="small">${'★'.repeat(v.rating)} “${esc(v.comment)}” – ${esc(by(S.users,v.by).name)}</p>`).join('')}
  <div class="actions">${A.join('')}</div></article>`}
function dcard(d){const r=by(S.rentals,d.rental),it=by(S.items,r.item);
  return`<article class="card rc"><div class="row"><h3>${esc(it.title)} · ${d.reason}</h3>${badge(d.status)}</div>
  <p class="small mut">Filed by ${esc(by(S.users,d.by).name)} · claim ${peso(d.claim)} · cap (replacement value) ${peso(it.repl)}</p><p>${esc(d.details)}</p>${cmp(r)}
  ${d.status==='open'?`<form id="f-res" data-id="${d.id}"><div class="grid2"><label>Compensation (₱, max ${peso(it.repl)})<input type="number" name="award" min="0" max="${it.repl}" value="${d.claim}" required></label><label>Resolution notes<input name="notes" required></label></div><button class="btn" type="submit">Resolve dispute</button></form>`
  :`<p class="okmsg">Resolved: ${peso(d.award)} awarded. ${esc(d.notes)}</p>`}</article>`}

/* ===== 6. Business logic ===== */
function closeRental(r,award){const it=by(S.items,r.item),dep=S.payments.find(p=>p.rental===r.id&&p.type==='deposit');
  S.payments.filter(p=>p.rental===r.id&&p.type==='fee').forEach(p=>p.status='completed');
  if(award)S.payments.push({rental:r.id,type:'compensation',amount:award,status:'completed'});
  if(dep){const back=Math.max(0,dep.amount-award);dep.status=award?'applied to claim':'refunded';if(back)S.payments.push({rental:r.id,type:'refund',amount:back,status:'completed'})}
  r.status='closed';it.status='Available'}
const R=d=>by(S.rentals,+d.id);
const ACT={
nav:d=>{S.view=d.v;commit()},
role:d=>{S.role=d.role;S.view=ROLES[d.role][0];commit()},
reset:()=>{if(confirm('Reset all demo data?')){S=seed();commit()}},
close:()=>$('#dlg').close(),
req:d=>{const i=by(S.items,+d.id),m=me();if(m.status!=='verified')return toast('Your account is pending verification by staff.','bad');
  const today=new Date().toISOString().slice(0,10);
  modal(`<form id="f-req" data-id="${i.id}"><h2>Request: ${esc(i.title)}</h2><p class="mut">${peso(i.price)}/day · deposit ${peso(i.deposit)}</p>
  <div class="grid2"><label>Start date<input type="date" name="start" min="${today}" required></label><label>End date<input type="date" name="end" min="${today}" required></label></div>
  <p id="est" class="alert">Select dates to see the total.</p>
  <label class="chk"><input type="checkbox" name="tos" required> I accept the Terms of Service ${TOS.v} for this rental.</label>
  <div class="actions"><button class="btn" type="submit">Send request</button>${cancel}</div></form>`)},
approve:d=>{const r=R(d);r.status='approved';by(S.items,r.item).status='Rented';commit();toast('Approved. Item marked Rented and chat handles unlocked.')},
decline:d=>{R(d).status='rejected';commit();toast('Request declined.')},
cancel:d=>{R(d).status='cancelled';commit();toast('Request cancelled.')},
sched:d=>modal(`<form id="f-sched" data-id="${d.id}"><h2>Propose handover</h2><label>Approved campus spot<select name="loc">${spotOpts()}</select></label>
  <label>Date and time<input type="datetime-local" name="at" required></label><div class="actions"><button class="btn" type="submit">Propose</button>${cancel}</div></form>`),
agree:d=>{const r=R(d);S.meetups.find(x=>x.rental===r.id&&x.stage==='handover').status='agreed';r.status='meetup_agreed';commit();toast('Meetup agreed.')},
pay:d=>{const r=R(d);S.payments.push({rental:r.id,type:'fee',amount:r.fee,status:'held'},{rental:r.id,type:'deposit',amount:r.deposit,status:'held'});commit();toast('Fee and deposit recorded as held.')},
log:d=>{const ret=d.stage==='return',n=new Date(Date.now()-new Date().getTimezoneOffset()*6e4).toISOString().slice(0,16);
  modal(`<form id="f-log" data-id="${d.id}" data-stage="${d.stage}"><h2>${ret?'Log return':'Log handover'}</h2>
  ${ret?`<label>Approved campus spot<select name="loc">${spotOpts()}</select></label><label>Return date and time<input type="datetime-local" name="at" value="${n}" required></label>`:''}
  <label>Confirmation photo<input type="file" name="photo" accept="image/*" required></label>
  <label>Item condition<select name="cond">${CONDS.map(c=>`<option>${c}</option>`).join('')}</select></label>
  <label>Condition notes<textarea name="notes" rows="2" placeholder="Scratches, stains, missing parts…"></textarea></label>
  <div class="actions"><button class="btn" type="submit">Save log</button>${cancel}</div></form>`)},
settle:d=>{closeRental(R(d),0);commit();toast('Deposit refunded. Rental closed. You can now leave a review.')},
dispute:d=>{const r=R(d),it=by(S.items,r.item);modal(`<form id="f-disp" data-id="${r.id}"><h2>File a dispute</h2>
  <label>Reason<select name="reason">${REASONS.map(c=>`<option>${c}</option>`).join('')}</select></label>
  <label>What happened?<textarea name="details" rows="3" required></textarea></label>
  <label>Compensation claimed (₱)<input type="number" name="claim" min="0" value="0" required></label>
  <p class="small mut">Claims are capped at the replacement value: ${peso(it.repl)}.</p>${cmp(r)}
  <div class="actions"><button class="btn danger" type="submit">Submit dispute</button>${cancel}</div></form>`)},
review:d=>modal(`<form id="f-rev" data-id="${d.id}"><h2>Rate your experience</h2><fieldset class="stars"><legend>Rating</legend>
  ${[1,2,3,4,5].map(n=>`<label><input type="radio" name="rating" value="${n}" required><span>${'★'.repeat(n)}</span></label>`).join('')}</fieldset>
  <label>Comment<textarea name="comment" rows="3" required></textarea></label><div class="actions"><button class="btn" type="submit">Submit review</button>${cancel}</div></form>`),
verify:d=>{const u=by(S.users,+d.id);u.status=u.status==='verified'?'pending':'verified';commit();toast(`${u.name} is now ${u.status}.`)},
spot:d=>{const s=by(S.spots,+d.id);s.on=!s.on;commit()}};

/* ===== 7. Form handlers ===== */
const FORMS={
'f-req':(f,d)=>{const i=by(S.items,+f.dataset.id),m=me();
  if(d.end<d.start)return fail('End date must be on or after the start date.');if(i.status!=='Available')return fail('That item is no longer available.');
  const days=Math.round((new Date(d.end)-new Date(d.start))/864e5)+1,r={id:nid(),item:i.id,renter:m.id,start:d.start,end:d.end,fee:days*i.price,deposit:i.deposit,status:'requested',returnedAt:null};
  S.rentals.push(r);S.terms.push({user:m.id,v:TOS.v,rental:r.id,at:now()});S.view='rentals';commit();toast('Request sent. The owner will review it.')},
'f-sign':(f,d)=>{
  if(!/^[^@\s]+@([a-z0-9-]+\.)*pup\.edu\.ph$/i.test(d.email))return fail('Use your PUP school email ending in pup.edu.ph.');
  if(!/^\d{4}-\d{5}-MN-\d$/i.test(d.sid))return fail('Student ID format: 2023-01234-MN-0.');
  if(S.users.some(u=>u.email.toLowerCase()===d.email.toLowerCase()))return fail('That email is already registered.');
  const u={id:nid(),name:d.name.trim(),email:d.email.trim(),sid:d.sid.toUpperCase(),campus:d.campus,handle:`${d.platform}: ${d.handle.trim()}`,ph:hash(d.pw),status:'pending',role:'student'}; /* real backend: bcrypt */
  S.users.push(u);S.terms.push({user:u.id,v:TOS.v,rental:null,at:now()});S.acting.renter=u.id;S.role='renter';S.view='rentals';commit();toast('Account created as Pending. Switch to Admin / Staff to verify it.')},
'f-item':(f,d)=>{const m=me(),n=k=>+d[k];if(m.status!=='verified')return fail('Only verified students can list items.');
  if(n('repl')<n('deposit'))return fail('Replacement value must be at least the deposit.');
  S.items.unshift({id:nid(),owner:m.id,cat:d.cat,title:d.title.trim(),desc:d.desc.trim(),cond:d.cond.trim(),price:n('price'),deposit:n('deposit'),repl:n('repl'),status:'Available'});commit();toast('Listing published. It now appears in Browse.')},
'f-sched':(f,d)=>{S.meetups.push({id:nid(),rental:+f.dataset.id,loc:+d.loc,stage:'handover',at:d.at,status:'proposed',by:me().id});commit();toast('Handover proposed. Waiting for the other student.')},
'f-log':(f,d)=>{const r=by(S.rentals,+f.dataset.id),st=f.dataset.stage,m=me();if(!d.photo||!d.photo.name)return fail('Attach a confirmation photo.');
  if(st==='handover'){Object.assign(S.meetups.find(x=>x.rental===r.id&&x.stage==='handover'),{status:'done',photo:d.photo.name,photoBy:m.id,confirmedAt:now()});r.status='handed_over'}
  else{S.meetups.push({id:nid(),rental:r.id,loc:+d.loc,stage:'return',at:d.at,status:'done',by:m.id,photo:d.photo.name,photoBy:m.id,confirmedAt:now()});r.status='returned';r.returnedAt=d.at}
  S.reports.push({rental:r.id,stage:st,cond:d.cond,notes:d.notes.trim(),photo:d.photo.name,by:m.id,at:now()});commit();toast(st==='return'?'Return logged. The owner can now settle.':'Handover logged.')},
'f-disp':(f,d)=>{const r=by(S.rentals,+f.dataset.id),it=by(S.items,r.item);let c=Math.max(0,+d.claim||0);const capped=c>it.repl;c=Math.min(c,it.repl);
  S.disputes.push({id:nid(),rental:r.id,by:me().id,reason:d.reason,details:d.details.trim(),claim:c,status:'open',award:0,notes:''});r.status='disputed';commit();
  toast(capped?`Claim capped at the replacement value (${peso(it.repl)}).`:'Dispute filed. Staff will review the evidence.')},
'f-res':(f,d)=>{const x=by(S.disputes,+f.dataset.id),r=by(S.rentals,x.rental),it=by(S.items,r.item),a=Math.min(Math.max(0,+d.award||0),it.repl);
  Object.assign(x,{status:'resolved',award:a,notes:d.notes.trim()});closeRental(r,a);commit();toast(`Resolved. Compensation ${peso(a)} (capped at ${peso(it.repl)}).`)},
'f-rev':(f,d)=>{const r=by(S.rentals,+f.dataset.id),m=me(),it=by(S.items,r.item),to=m.id===r.renter?it.owner:r.renter;
  S.reviews.push({rental:r.id,by:m.id,to,rating:+d.rating,comment:d.comment.trim()});commit();toast('Review submitted. Thank you!')}};

/* ===== 8. Events & render ===== */
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b&&ACT[b.dataset.act])ACT[b.dataset.act](b.dataset)});
document.addEventListener('submit',e=>{e.preventDefault();const f=e.target,h=FORMS[f.id];if(h&&h(f,Object.fromEntries(new FormData(f)))!==false&&$('#dlg').open)$('#dlg').close()});
document.addEventListener('input',e=>{const f=e.target.form;if(!f)return;
  if(f.id==='filt'){S.f={q:f.q.value,cat:f.cat.value,st:f.st.value};save();$('#grid').innerHTML=grid()}
  if(f.id==='f-req'){const i=by(S.items,+f.dataset.id),a=f.start.value,z=f.end.value;f.end.min=a||f.end.min;
    $('#est').textContent=a&&z&&z>=a?(()=>{const n=Math.round((new Date(z)-new Date(a))/864e5)+1;return`${n} day(s) × ${peso(i.price)} = ${peso(n*i.price)} fee + ${peso(i.deposit)} refundable deposit`})():'Select valid dates to see the total.'}});
function render(){const ok=ROLES[S.role];if(!ok.includes(S.view))S.view=ok[0];const m=me();
  $('#roles').innerHTML=Object.keys(ROLES).map(r=>`<button type="button" data-act="role" data-role="${r}" aria-pressed="${r===S.role}">${RLABEL[r]}</button>`).join('');
  $('#who').textContent=`Acting as ${m.name} (${m.status})`;$('#tv').textContent=TOS.v;
  $('#nav').innerHTML=ok.map(v=>`<button type="button" data-act="nav" data-v="${v}" ${v===S.view?'aria-current="page"':''}>${NAV[v]}</button>`).join('');
  $('#banner').innerHTML=m.status==='pending'&&S.role!=='admin'?'<p class="alert">Your account is pending. Switch to Admin / Staff, open Users & verification, and approve it to unlock renting and listing.</p>':'';
  $('#view').innerHTML=VIEWS[S.view]()}
render();
