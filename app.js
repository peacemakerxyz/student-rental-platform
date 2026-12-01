const KEY='renthub_db_v2';
const DOMAIN='@iskolarngbayan.pup.edu.ph';
const CATS=['Electronics','Books','Lab gear','Uniforms','Tools','Other'];
const STEPS=['Requested','Approved','Meetup set','Handed over','Returned','Closed'];
const IDX={requested:0,approved:1,meetup_set:2,handed_over:3,returned:4,closed:5};
const SPOTS=['Main bldng.','CEA','COC'];
const CONDS=['Like new','Good','Fair','Damaged'];
const peso=n=>'₱'+Number(n||0).toLocaleString('en-PH',{maximumFractionDigits:2});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Math.random().toString(36).slice(2,10);
const $=s=>document.querySelector(s);

function seed(){
  const names=['Scientific calculator','Lab gown','Engineering textbook','Soldering kit','Drawing board','Laptop stand','Arduino starter kit','Org shirt','Projector'];
  const cats=['Electronics','Lab gear','Books','Tools','Tools','Electronics','Electronics','Uniforms','Electronics'];
  const items=names.map((n,i)=>({id:'seed'+i,owner:'seed',name:n,category:cats[i],price:50,deposit:300,replacement:1500,location:SPOTS[i%3],photo:'assets_items/items'+i+'.jpg',status:'available',created:Date.now()-i*1000,desc:'Sample listing. Post your own to replace these.'}));
  return {users:[{id:'seed',name:'Sample Owner',email:'owner'+DOMAIN,studentId:'2020-00000-MN-0',handle:'@sampleowner',pass:'x',status:'verified',terms:Date.now(),avatar:null,reviews:[{n:5,comment:'Item was exactly as described.',by:'Maria S.',at:Date.now()-9*864e5},{n:5,comment:'Easy meetup, on time.',by:'John R.',at:Date.now()-5*864e5},{n:4,comment:'Good condition, returned fast.',by:'Ana L.',at:Date.now()-2*864e5}]}],items,rentals:[],messages:[],session:null};
}
let db;
try{db=JSON.parse(localStorage.getItem(KEY))||seed()}catch(e){db=seed()}
const save=()=>localStorage.setItem(KEY,JSON.stringify(db));
const me=()=>db.users.find(u=>u.id===db.session);
const user=id=>db.users.find(u=>u.id===id);
const item=id=>db.items.find(i=>i.id===id);
const rental=id=>db.rentals.find(r=>r.id===id);

async function upload(file){
  if(!file||!file.size)return null;
  try{
    const r=await fetch('/api/upload',{method:'POST',headers:{'x-filename':file.name},body:file});
    if(!r.ok)throw 0;
    return (await r.json()).url;
  }catch(e){
    return await new Promise(res=>{const fr=new FileReader();fr.onload=()=>res(fr.result);fr.readAsDataURL(file)});
  }
}

function photo(url,label,cls=''){
  const lbl='LOCAL SERVER · '+label;
  return `<div class="photo local ${cls}" data-label="${esc(lbl)}">${url?`<img src="${esc(url)}" alt="">`:''}</div>`;
}

const ico={
  menu:'<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>',
  search:'<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#385f71" stroke-width="2.4"><circle cx="10" cy="10" r="6"/><path d="M15 15l6 6"/></svg>',
  pin:'<svg width="24" height="24" viewBox="0 0 24 24" fill="#8a1f1f"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6a2.5 2.5 0 0 1 0 5.5z"/></svg>',
  chat:'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#d7b377" stroke-width="2"><path d="M4 4h16v12H9l-5 4z"/></svg>',
  plus:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#d7b377" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 7v10M7 12h10"/></svg>',
  cart:'<svg width="22" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M2 3h3l3 12h11l2-8H6"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/></svg>',
  cartDark:'<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#2b4162" stroke-width="1.6"><path d="M2 3h3l3 12h11l2-8H6"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/></svg>',
  eye:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2b4162" stroke-width="2"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>'
};

const rating=u=>{const r=u?.reviews||[];return {n:r.length,avg:r.length?r.reduce((a,b)=>a+b.n,0)/r.length:0}};
const stars=a=>'★'.repeat(Math.round(a))+'☆'.repeat(5-Math.round(a));
const repHtml=u=>{const r=rating(u);return `<span class="rep"><span class="ok">✔ Verified PUP student</span> · ${r.n?`<span class="starsmall">${stars(r.avg)}</span> ${r.avg.toFixed(1)} (${r.n} ${r.n===1?'rating':'ratings'})`:'No ratings yet'}</span>`};
const avatarInner=u=>u.avatar?`<img src="${esc(u.avatar)}" alt="">`:`<b class="init">${esc((u.name||'?')[0])}</b>`;

function header(){
  const u=me(),h=location.hash||'#/home';
  const on=p=>h.startsWith(p)?'on':'';
  if(!u)return `<div class="hdr"><a href="#/home" class="${on('#/home')}">Home</a><a href="#/how" class="${on('#/how')}">How it works</a><span class="sp"></span><a href="#/login" class="${on('#/login')}">Log in</a><a href="#/signup" class="pill">Sign Up</a></div>`;
  const ready=u.status==='verified'&&u.terms;
  return `<div class="hdr">${ready?`<button class="lnk menubtn" data-act="menu" aria-label="Menu">${ico.menu}</button>`:''}<a href="#/home" class="${on('#/home')}">Home</a><a href="#/how" class="${on('#/how')}">How it works</a><span class="sp"></span>${ready?`<a href="#/messages" class="${on('#/messages')}" title="Messages">${ico.chat}</a><a href="#/post" class="postbtn">${ico.plus}Post an item</a><a href="#/requests" class="${on('#/requests')}">Requests</a><a href="#/mine" class="${on('#/mine')}">${ico.cart}Your Items</a><a href="#/settings" title="Profile settings" class="avatar local" data-label="LOCAL SERVER · /uploads/avatar">${avatarInner(u)}</a><span class="vsep"></span>`:''}<button class="lnk" data-act="logout">Log out</button></div>`;
}

function footer(){
  return `<div class="foot"><div class="row"><div class="left"><div class="big"><span class="g">borrow what you need</span><span class="b">lend what you dont.</span></div><p>IskoRENT connects verified PUP Manila students to rent and lend school essentials, with safe campus meetups, clear condition records, and fully refundable deposits.</p></div><div class="line"></div><div class="col"><b>Company</b><a href="#/about">About us</a><a href="#/support">Contact support</a><a href="#/conditions">Terms and services</a></div><div class="col"><b>Marketplace</b><a href="#/home">Home</a><a href="#/how">How it works</a><a href="#/signup">Sign up</a></div></div><div class="copy">© 2026 IskoRENT Polytechnic University of the Philippines</div></div>`;
}

function shell(body){return header()+body+footer()}

const filters={q:'',cat:'All Category',sort:'Recent',status:'Any status'};

function homePage(){
  let list=db.items.filter(i=>i.status!=='unlisted'&&(filters.cat==='All Category'||i.category===filters.cat)&&(filters.status==='Any status'||(filters.status==='Available'?i.status!=='rented':i.status==='rented'))&&(!filters.q||(i.name+i.location+i.category).toLowerCase().includes(filters.q.toLowerCase())));
  if(filters.sort==='Recent')list.sort((a,b)=>b.created-a.created);
  if(filters.sort==='Price: low to high')list.sort((a,b)=>a.price-b.price);
  if(filters.sort==='Price: high to low')list.sort((a,b)=>b.price-a.price);
  const hero=`<div class="hero"><div class="bgwrap local" data-label="LOCAL SERVER · /assets/banner.jpg"><img class="bg" src="assets/banner.jpg" alt="" onerror="this.style.display='none'"></div><div class="ov"></div><div class="big"><span class="g">borrow what you need</span><span class="b">lend what you dont.</span></div><p class="sub">IskoRENT is a campus-only marketplace for verified PUP Manila students. Every exchange happens at an approved campus spot and is backed by photos, condition reports and a refundable deposit.</p></div>`;
  const opts=(arr,cur)=>arr.map(c=>`<option ${c===cur?'selected':''}>${c}</option>`).join('');
  const tools=`<div class="tools"><div class="search"><input id="q" placeholder="Search an item" value="${esc(filters.q)}"><span>${ico.search}</span></div><select class="sel" id="cat">${opts(['All Category',...CATS],filters.cat)}</select><select class="sel" id="sort">${opts(['Recent','Price: low to high','Price: high to low'],filters.sort)}</select><select class="sel" id="status">${opts(['Any status','Available','Rented'],filters.status)}</select></div>`;
  const cards=list.map(i=>{const rented=i.status==='rented';return `<a class="card" href="#/item/${i.id}">${photo(i.photo,'/uploads/'+i.id+' (item photo)')}<span class="badge ${rented?'rented':'avail'}">${rented?'● Rented':'● Available'}</span><div class="info"><h3>${esc(i.name)}</h3><div class="loc">${ico.pin}${esc(i.location)}</div><div class="price">${i.price}/HR</div></div></a>`}).join('');
  const none=`<div class="noitems"><div class="noicon">${ico.search}</div><h2>No items match${filters.q?` “${esc(filters.q)}”`:' your filters'}</h2><p>Try a different word, or clear the search and filters to see everything.</p><button class="btn sm gold" data-act="clearfilters" style="height:45px">Clear search and filters</button></div>`;
  return shell(hero+tools+(cards?`<div class="grid">${cards}</div>`:none));
}

function howPage(){
  return shell(`<div class="page"><h1>How it works</h1><div class="panel how"><h2>1. Get started</h2><ol><li>Sign up with your school email and student ID.</li><li>Wait for verification, then accept the terms.</li></ol><h2>2. Listing and requesting</h2><ol><li>Owners post photos, category, price and deposit. The item shows as Available.</li><li>Renters browse, pick dates and send a request. The owner approves or declines. Approved items show as Rented.</li></ol><h2>3. Meetup and handover</h2><ol><li>Chat, pick a campus spot and time, and both confirm.</li><li>Pay the fee and deposit (held), meet up, take a photo and fill the condition report.</li></ol><h2>4. Return and closing</h2><ol><li>Photo and condition report again, deposit refunded, rental closed, both leave a rating.</li></ol><h2>If something goes wrong</h2><ol><li>After handover, either student can tap Report a problem: damage, loss, late or no-show. The rental is marked Disputed, evidence is reviewed, and compensation is paid, capped at the item's replacement value.</li></ol></div></div>`);
}

function aboutPage(){
  return shell(`<div class="page"><h1>About IskoRENT</h1><div class="panel"><h2>What it is</h2><p>IskoRENT is a campus-only marketplace where verified PUP Manila students rent and lend school essentials to each other.</p></div><div class="panel"><h2>How it works, in short</h2><ol class="how"><li>Sign up with your school email and student ID and get verified.</li><li>Owners post items with photos, a price and a deposit. Renters browse, pick dates and send a request.</li><li>Once the owner approves, you chat, pick a campus meetup spot and time, and pay the fee and deposit, which is held safely.</li><li>At the meetup, take a photo and fill in the condition report. Do the same at return, then the deposit is refunded and you rate each other.</li><li>If something goes wrong, tap Report a problem and the evidence is reviewed.</li></ol></div><div class="panel"><h2>Who made it</h2><p>IskoRENT was created by a group of college students for fellow iskolars.</p></div></div>`);
}

function conditionsPage(){
  const u=me();
  return shell(`<div class="page"><h1>Terms and conditions</h1><div class="panel"><ol class="how"><li>Meet only at approved campus spots.</li><li>Take photos and fill the condition report at handover and return.</li><li>Fee and deposit are held until the item is returned.</li><li>Disputes are decided from the condition reports, photos and these accepted terms. Compensation is capped at the item's replacement value.</li></ol>${u?.terms?`<p class="muted">You accepted these terms on ${new Date(u.terms).toLocaleString()}.</p>`:''}</div></div>`);
}

const SUPPORT='iskoRENT@gmail.com';
const TOPICS=['Item damaged','Item lost','Late return','No-show','Deposit problem','Suspicious account or scam','Bug or website problem','Other'];
const FAQ=[
  ['How does IskoRENT work?','Verified PUP Manila students rent and lend items to each other. Owners post an item with photos, a price and a deposit. Renters pick dates and send a request. After the owner approves, you chat, agree on a campus meetup, pay the fee and deposit (held), and hand over the item with a photo and a condition report. At return you do the same, the deposit is refunded, and you rate each other.'],
  ['Who can use IskoRENT?','Students with a school email and student ID. A new account shows as Verification pending until it is verified, then you accept the terms and can start renting or listing.'],
  ['How do I list an item?','Tap Post an item, add a photo, category, price per hour and deposit. The item shows as Available right away. You can take it down any time from Your Items.'],
  ['What is the deposit for?','It protects the owner. It is held while the item is out and refunded after the return meetup report, unless there is a dispute.'],
  ['What happens if my item comes back broken?','Tap Report a problem on the rental screen and choose Damage. The rental is marked Disputed and the evidence is reviewed: both condition reports, the handover and return photos, and the terms you both accepted. If the damage is confirmed, compensation is paid, capped at the item’s replacement value. This is why the photo and condition report at handover matter.'],
  ['What if the owner takes my deposit and runs away with it?','The deposit is held. It is not handed to the owner at the meetup, and it is refunded after the return report is confirmed. If the owner does not release it, or claims damage that did not happen, tap Report a problem. Your return photo and condition report show the state you gave the item back in, and they are part of the review. You can also email us at '+SUPPORT+' with the details.'],
  ['What if the renter is late, loses my item or does not show up?','Tap Report a problem and choose Late, Loss or No-show. The rental is marked Disputed and reviewed the same way, using the condition reports, photos and accepted terms.'],
  ['Where do we meet?','At approved campus spots: Main bldng., CEA or COC. You both choose the spot and time on the rental screen and both confirm.'],
  ['Why are the photo and condition report required?','They are the proof if something goes wrong. Do them at the meetup at handover, and again at return. Keep them quick and honest.'],
  ['How do ratings work?','After a rental is closed, both students leave a 1 to 5 star rating. Ratings and the Verified label show on profiles so you can see who you are dealing with.'],
  ['How do I take down my listing?','Go to Your Items and tap Take down. It is hidden from the marketplace and you can relist it any time. You cannot take it down while it is rented.']
];

function supportPage(tab){
  const u=me();
  const tabs=`<div class="tabs"><a href="#/support" class="${tab==='report'?'':'on'}">Help and FAQs</a><a href="#/support/report" class="${tab==='report'?'on':''}">Report a problem</a></div>`;
  const faq=`<div class="panel faq"><h2>Frequently asked questions</h2>${FAQ.map(([q,a])=>`<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}<div class="notice">Still stuck? <a href="#/support/report"><u>Report a problem</u></a> or email <a href="mailto:${SUPPORT}"><u>${SUPPORT}</u></a>.</div></div>`;
  const report=`<form class="panel form" data-form="support"><h2>Report a problem</h2><p class="muted">Your report goes to <b>${SUPPORT}</b>. Add what happened, and include the item or rental name so we can find it.</p><div class="inline"><div><label>Your name</label><input class="field" name="name" value="${esc(u?.name||'')}" required></div><div><label>School email</label><input class="field" type="email" name="email" value="${esc(u?.email||'')}" required></div></div><label>What is this about?</label><select class="field" name="topic">${TOPICS.map(t=>`<option>${t}</option>`).join('')}</select><label>Item or rental (optional)</label><input class="field" name="ref" placeholder="e.g. Scientific calculator"><label>What happened?</label><textarea class="field" name="details" style="height:150px" required></textarea><div class="btnrow"><button class="btn sm" style="height:45px" type="submit">Send report by email</button><button class="btn sm gold" style="height:45px" type="button" data-act="gmail">Open in Gmail</button></div><p class="muted" style="margin-top:12px">If nothing opens, write to <a href="mailto:${SUPPORT}"><u>${SUPPORT}</u></a> directly.</p></form>`;
  return shell(`<div class="page"><h1>Contact support</h1><p class="muted" style="margin-bottom:22px">Need help or want to report something? Pick one.</p>${tabs}${tab==='report'?report:faq}</div>`);
}

function reportDraft(d){
  const subject=`IskoRENT report: ${d.topic}`;
  const body=`Topic: ${d.topic}\nItem or rental: ${d.ref||'n/a'}\nName: ${d.name}\nSchool email: ${d.email}\n\nWhat happened:\n${d.details}`;
  return {subject,body};
}

function loginPage(){
  return shell(`<div class="authwrap"><form class="authcard" data-form="login"><h1>Welcome back, iskolars!</h1><div class="lead">Login to rent or check your listings</div><label>Email:</label><input name="email" type="email" placeholder="email@iskolarngbayan.pup.edu.ph" required><div class="row2"><label>Password:</label><a href="#/login" data-act="forgot">Forgot password?</a></div><div class="eye"><input name="pass" type="password" placeholder="********" required><button type="button" data-act="eye">${ico.eye}</button></div><div class="err" id="err"></div><button class="btn" type="submit">Log in</button><div class="alt">Dont have an account? <a href="#/signup">Sign Up</a></div></form></div>`);
}

function signupPage(){
  return shell(`<div class="authwrap"><form class="authcard" data-form="signup"><h1>Welcome to IskoRENT, Iskolars!</h1><div class="lead">Create an account to rent and earn</div><label>Full name:</label><input name="name" required><label>School email:</label><input name="email" type="email" placeholder="email@iskolarngbayan.pup.edu.ph" required><label>Student ID:</label><input name="sid" placeholder="2023-00000-MN-0" required><label>Social handle (shown in chat):</label><input name="handle" placeholder="@yourhandle" required><label>Password:</label><div class="eye"><input name="pass" type="password" placeholder="********" required minlength="6"><button type="button" data-act="eye">${ico.eye}</button></div><label>Confirm password:</label><div class="eye"><input name="pass2" type="password" placeholder="********" required><button type="button" data-act="eye">${ico.eye}</button></div><div class="err" id="err"></div><button class="btn" type="submit">Sign up</button><div class="alt">Already have an account? <a href="#/login">Log in</a></div></form></div>`);
}

function pendingPage(){
  const u=me();
  return shell(`<div class="authwrap"><div class="authcard"><h1>Verification pending</h1><div class="lead">We're checking your school email and student ID.</div><p>${esc(u.email)}<br>${esc(u.studentId)}</p><div class="notice">Demo mode: there is no registrar connected yet. Use the button below to simulate the verification result.</div><button class="btn" data-act="verify">Simulate: mark me Verified</button></div></div>`);
}

function termsPage(){
  return shell(`<div class="authwrap"><form class="authcard" data-form="terms"><h1>Terms of use</h1><div class="lead">You're verified. One last step.</div><ol class="how" style="font-size:16px"><li>Meet only at approved campus spots.</li><li>Take photos and fill the condition report at handover and return.</li><li>Fee and deposit are held until the item is returned.</li><li>Disputes are decided from the condition reports, photos and these accepted terms. Compensation is capped at the item's replacement value.</li></ol><label style="display:flex;gap:10px;align-items:center;font-size:18px"><input type="checkbox" name="ok" style="width:22px;height:22px" required> I accept the terms</label><button class="btn" type="submit">Continue to Home</button></form></div>`);
}

function postPage(){
  return shell(`<div class="page"><h1>Post an item</h1><form class="panel form" data-form="post"><label>Photos</label><input class="field" type="file" name="photo" accept="image/*" required><label>Item name</label><input class="field" name="name" required><div class="inline"><div><label>Category</label><select class="field" name="category">${CATS.map(c=>`<option>${c}</option>`).join('')}</select></div><div><label>Pickup area</label><select class="field" name="location">${SPOTS.map(c=>`<option>${c}</option>`).join('')}</select></div></div><div class="inline"><div><label>Price per hour (₱)</label><input class="field" type="number" min="1" name="price" required></div><div><label>Deposit (₱)</label><input class="field" type="number" min="0" name="deposit" required></div></div><label>Replacement value (₱)</label><input class="field" type="number" min="1" name="replacement" required><label>Description</label><textarea class="field" name="desc"></textarea><button class="btn" type="submit">Create listing</button></form></div>`);
}

function itemPage(id){
  const i=item(id);if(!i)return shell('<div class="page"><h1>Item not found</h1></div>');
  const u=me(),owner=user(i.owner),mine=u&&u.id===i.owner,rented=i.status==='rented',un=i.status==='unlisted';
  let act='';
  if(un&&!mine)act='<div class="notice">The owner has taken this listing down.</div>';
  else if(!u)act=`<a class="btn gold" style="display:block;text-align:center;line-height:45px" href="#/login">Log in to request</a>`;
  else if(mine)act=`<div class="notice">This is your listing.${un?' It is taken down and hidden from the marketplace.':''}</div><div class="btnrow">${un?`<button class="btn sm gold" data-act="relist" data-id="${i.id}">Relist item</button>`:rented?'':`<button class="btn sm" style="background:#8a3b3b" data-act="takedown" data-id="${i.id}">Take down this listing</button>`}</div>`;
  else if(rented)act='<div class="notice">This item is currently rented. Check back when it is available again.</div>';
  else act=`<form class="form" data-form="request" data-id="${i.id}"><div class="inline"><div><label>Pickup date</label><input class="field" type="date" name="sd" required></div><div><label>Pickup time</label><input class="field" type="time" name="st" required></div></div><div class="inline"><div><label>Return date</label><input class="field" type="date" name="ed" required></div><div><label>Return time</label><input class="field" type="time" name="et" required></div></div><div id="est" class="muted" style="margin-top:10px"></div><button class="btn" type="submit">Send request</button></form>`;
  return shell(`<div class="page"><div class="two">${photo(i.photo,'/uploads/'+i.id+' (item photo)','fixed')}<div><h1>${esc(i.name)}</h1><span class="statusbtn ${rented?'rented':un?'off':'avail'}">${rented?'● Currently rented':un?'● Taken down':'● Available'}</span><div class="big-price">${i.price}/HR</div><p class="muted">${esc(i.category)} · ${esc(i.location)}</p><p style="margin:14px 0">${esc(i.desc||'')}</p><p>Deposit: <b>${peso(i.deposit)}</b> · Replacement value: <b>${peso(i.replacement)}</b></p><p style="margin:12px 0 18px">Owner: <b>${esc(owner?.name||'')}</b><br>${repHtml(owner)}</p>${act}</div></div></div>`);
}

function statusFlag(r){
  if(r.status==='declined')return '<span class="flag">Declined</span>';
  if(r.status==='disputed')return '<span class="flag">Disputed</span>';
  if(r.status==='resolved')return '<span class="flag ok">Resolved</span>';
  return `<span class="flag ok">${STEPS[IDX[r.status]]}</span>`;
}

function tracker(r){
  const cur=IDX[r.status]??IDX[r.prev]??0;
  return `<div class="tracker">${STEPS.map((s,n)=>`<div class="step ${n<cur||(r.status==='closed')?'done':n===cur?'now':''}"><i>${n<cur||r.status==='closed'?'✓':n+1}</i>${s}</div>`).join('')}</div>`;
}

function rentalRow(r,role){
  const i=item(r.item),other=user(role==='owner'?r.renter:i.owner);
  return `<div class="row"><div class="thumb local" data-label="LOCAL SERVER · item photo">${i.photo?`<img src="${esc(i.photo)}" alt="">`:''}</div><div class="grow"><b>${esc(i.name)}</b><div class="muted">${role==='owner'?'Requested by':'Owner'}: ${esc(other?.name)} · ${new Date(r.start).toLocaleString()} → ${new Date(r.end).toLocaleString()}</div></div>${statusFlag(r)}<a class="btn sm" style="line-height:38px" href="#/rental/${r.id}">Open</a></div>`;
}

function pendingRow(r,role){
  const i=item(r.item),other=user(role==='owner'?r.renter:i.owner);
  return `<div class="row"><div class="thumb local" data-label="LOCAL SERVER · item photo">${i.photo?`<img src="${esc(i.photo)}" alt="">`:''}</div><div class="grow"><b>${esc(i.name)}</b><div class="muted">${role==='owner'?'Requested by':'Owner'}: ${esc(other?.name)}<br>${repHtml(other)}</div><div class="muted">${new Date(r.start).toLocaleString()} → ${new Date(r.end).toLocaleString()} · ${peso(r.total)}</div></div>${role==='owner'?`<button class="btn sm" data-act="approve" data-id="${r.id}">Approve</button><button class="btn sm ghost" style="margin:0" data-act="decline" data-id="${r.id}">Decline</button>`:'<span class="flag">Waiting for approval</span>'}<a class="btn sm gold" style="line-height:38px" href="#/rental/${r.id}">Open</a></div>`;
}

function requestsPage(){
  const u=me();
  const waiting=r=>r.status==='requested'&&item(r.item);
  const incoming=db.rentals.filter(r=>waiting(r)&&item(r.item).owner===u.id).sort((a,b)=>b.created-a.created);
  const outgoing=db.rentals.filter(r=>waiting(r)&&r.renter===u.id).sort((a,b)=>b.created-a.created);
  return shell(`<div class="page"><h1>Requests</h1><p class="muted" style="margin-bottom:24px">Requests that are still waiting for approval. Once approved, they move to <a href="#/mine"><u>Your Items</u></a>.</p><div class="panel list"><h2>Waiting for your approval</h2>${incoming.map(r=>pendingRow(r,'owner')).join('')||'<p class="muted">No one is waiting on you.</p>'}</div><div class="panel list"><h2>Your requests waiting for the owner</h2>${outgoing.map(r=>pendingRow(r,'renter')).join('')||'<p class="muted">You have no pending requests.</p>'}</div></div>`);
}

function minePage(){
  const u=me();
  const mine=db.items.filter(i=>i.owner===u.id);
  const rentals=db.rentals.filter(r=>r.status!=='requested'&&item(r.item)&&(r.renter===u.id||item(r.item).owner===u.id)).sort((a,b)=>b.created-a.created);
  if(!mine.length&&!rentals.length)return shell(`<div class="page"><div class="empty"><div class="circ">${ico.cartDark}</div><h2>Your cart is empty</h2><p>There’s nothing in your cart that you lent. Have some unused things you dont use? Post it now and earn money on the side</p><a href="#/post" class="postbtn" style="display:inline-flex">${ico.plus}Post an item</a></div></div>`);
  return shell(`<div class="page"><h1>Your Items</h1><div class="panel list"><h2>Your listings</h2>${mine.map(i=>{const rented=i.status==='rented',un=i.status==='unlisted';return `<div class="row"><div class="thumb local" data-label="LOCAL SERVER · item photo">${i.photo?`<img src="${esc(i.photo)}" alt="">`:''}</div><div class="grow"><b>${esc(i.name)}</b><div class="muted">${i.price}/HR · deposit ${peso(i.deposit)}</div></div><span class="statusbtn ${rented?'rented':un?'off':'avail'}" style="margin:0;font-size:15px;padding:5px 16px">${rented?'● Rented':un?'● Taken down':'● Available'}</span>${un?`<button class="btn sm gold" data-act="relist" data-id="${i.id}">Relist</button>`:`<button class="btn sm" data-act="takedown" data-id="${i.id}" style="background:#8a3b3b" ${rented?'disabled title="Cannot take down while rented"':''}>Take down</button>`}</div>`}).join('')||'<p class="muted">No listings.</p>'}</div><div class="panel list"><h2>Rentals</h2>${rentals.map(r=>rentalRow(r,item(r.item).owner===u.id?'owner':'renter')).join('')||'<p class="muted">No rentals yet.</p>'}</div></div>`);
}

function convos(){
  const u=me();
  return db.rentals.filter(r=>{const i=item(r.item);return i&&(i.owner===u.id||r.renter===u.id)&&(!['requested','declined'].includes(r.status)||db.messages.some(m=>m.rental===r.id))}).map(r=>({r,last:db.messages.filter(m=>m.rental===r.id).slice(-1)[0]})).sort((a,b)=>(b.last?.at||b.r.created)-(a.last?.at||a.r.created));
}

function messagesPage(){
  const u=me();
  const rows=convos().map(({r,last})=>{
    const i=item(r.item),role=i.owner===u.id?'owner':'renter',other=user(role==='owner'?r.renter:i.owner);
    return `<a class="row convo" href="#/messages/${r.id}"><div class="initial">${esc((other?.name||'?')[0])}</div><div class="grow"><b>${esc(other?.name)}</b> <span class="muted">· ${role==='owner'?'renting your':'you are renting'} ${esc(i.name)}</span><div class="muted">${last?`${last.from===u.id?'You: ':''}${esc(last.text)}`:'No messages yet. Say hi.'}</div></div>${statusFlag(r)}</a>`;
  }).join('');
  return shell(`<div class="page"><h1>Messages</h1><div class="panel list">${rows||'<p class="muted">Conversations with renters and owners appear here once a request is approved.</p>'}</div></div>`);
}

function threadPage(id){
  const r=rental(id),u=me();
  if(!r||!item(r.item))return shell('<div class="page"><h1>Conversation not found</h1></div>');
  const i=item(r.item);
  if(u.id!==i.owner&&u.id!==r.renter)return shell('<div class="page"><h1>Not your conversation</h1></div>');
  const other=user(u.id===i.owner?r.renter:i.owner);
  return shell(`<div class="page"><p><a href="#/messages"><u>← All messages</u></a></p><h1>${esc(other.name)}</h1><p>${repHtml(other)}</p><p class="muted" style="margin:6px 0 20px">About ${esc(i.name)} · ${statusFlag(r)} · <a href="#/rental/${r.id}"><u>Open rental</u></a></p>${chatBox(r)}</div>`);
}

function profilePage(){
  const u=me();
  const done=db.rentals.filter(x=>x.status==='closed'&&item(x.item)&&(x.renter===u.id||item(x.item).owner===u.id)).length;
  const reviews=(u.reviews||[]).slice().reverse().map(v=>`<div class="review"><span class="starsmall">${stars(v.n)}</span> <b>${esc(v.by)}</b> <span class="muted">${new Date(v.at).toLocaleDateString()}</span><div>${esc(v.comment||'')}</div></div>`).join('');
  return shell(`<div class="page"><h1>Profile</h1><div class="panel"><div class="two" style="grid-template-columns:140px 1fr;gap:26px"><div class="avatar big local" data-label="LOCAL SERVER · /uploads/avatar">${avatarInner(u)}</div><div><h2 style="font-size:30px">${esc(u.name)}</h2><p>${repHtml(u)}</p><p class="muted" style="margin-top:8px">${esc(u.handle)} · ${esc(u.email)}</p><p class="muted">Completed rentals: ${done}</p><a class="btn sm gold" style="display:inline-block;line-height:38px;margin-top:14px" href="#/settings">Edit profile</a></div></div></div><div class="panel"><h2>Ratings and reviews</h2>${reviews||'<p class="muted">No ratings yet. They appear here after your first closed rental.</p>'}</div></div>`);
}

function settingsPage(){
  const u=me();
  return shell(`<div class="page"><h1>Profile settings</h1><form class="panel form" data-form="settings"><label>Profile photo</label><div class="avatar big local" data-label="LOCAL SERVER · /uploads/avatar" style="margin-bottom:12px">${avatarInner(u)}</div><input class="field" type="file" name="photo" accept="image/*"><label>Full name</label><input class="field" name="name" value="${esc(u.name)}" required><label>Social handle (shown in chat)</label><input class="field" name="handle" value="${esc(u.handle)}" required><label>School email</label><input class="field" value="${esc(u.email)}" disabled><label>New password (leave blank to keep the current one)</label><input class="field" type="password" name="pass" minlength="6"><button class="btn" type="submit">Save changes</button></form></div>`);
}

function balancePage(){
  const u=me();
  const asOwner=db.rentals.filter(r=>item(r.item)?.owner===u.id);
  const asRenter=db.rentals.filter(r=>r.renter===u.id&&item(r.item));
  const earned=asOwner.filter(r=>r.status==='closed').reduce((a,r)=>a+r.total,0);
  const comp=db.rentals.filter(r=>r.decision&&((r.decision.to==='owner'&&item(r.item)?.owner===u.id)||(r.decision.to==='renter'&&r.renter===u.id))).reduce((a,r)=>a+r.decision.amt,0);
  const held=asRenter.filter(r=>r.paid&&['meetup_set','handed_over','returned','disputed'].includes(r.status)).reduce((a,r)=>a+item(r.item).deposit,0);
  const refunded=asRenter.filter(r=>r.status==='closed').reduce((a,r)=>a+item(r.item).deposit,0);
  const fees=asRenter.filter(r=>r.paid).reduce((a,r)=>a+r.total*0.1,0);
  const card=(t,v)=>`<div class="evcard"><div class="muted">${t}</div><div class="big-price">${peso(v)}</div></div>`;
  return shell(`<div class="page"><h1>Account balance</h1><div class="panel"><div class="evidence">${card('Balance (earnings and compensation)',earned+comp)}${card('Deposits held',held)}${card('Deposits refunded',refunded)}${card('Service fees paid',fees)}</div><div class="notice">Demo figures. Real payments will be connected by the backend.</div></div></div>`);
}

function condForm(kind,r){
  return `<form class="form" data-form="cond" data-kind="${kind}" data-id="${r.id}"><label>Confirmation photo</label><input class="field" type="file" name="photo" accept="image/*" capture="environment" required><label>Condition</label><select class="field" name="cond">${CONDS.map(c=>`<option>${c}</option>`).join('')}</select><label>Short note</label><textarea class="field" name="note" placeholder="Scratches, missing parts, everything works..."></textarea><button class="btn" type="submit">${kind==='handover'?'Confirm handover':'Confirm return'}</button></form>`;
}

function mainAction(r,role){
  const i=item(r.item),s=r.status,m=r.meetup||{};
  const other=user(role==='owner'?r.renter:i.owner);
  const fee=+(r.total*0.1).toFixed(2);
  if(s==='declined')return `<div class="mainact"><h2>Request declined</h2><p>The owner declined this request.</p></div>`;
  if(s==='requested')return role==='owner'?`<div class="mainact"><h2>Approve this request?</h2><p>${esc(other.name)} wants to rent ${esc(i.name)}.</p><div class="btnrow"><button class="btn sm" data-act="approve" data-id="${r.id}">Approve</button><button class="btn sm ghost" style="margin:0" data-act="decline" data-id="${r.id}">Decline</button></div></div>`:`<div class="mainact"><h2>Waiting for the owner</h2><p>You'll be notified when they respond.</p></div>`;
  if(s==='approved'){
    const mine=role==='owner'?m.ownerOk:m.renterOk;
    return `<div class="mainact"><h2>Pick a campus meetup spot and time</h2><form class="form" data-form="meetup" data-id="${r.id}"><div class="inline"><div><label>Spot</label><select class="field" name="spot">${SPOTS.map(x=>`<option ${m.spot===x?'selected':''}>${x}</option>`).join('')}</select></div><div><label>Date</label><input class="field" type="date" name="md" value="${esc((m.time||'').split('T')[0])}" required></div></div><div class="inline" style="margin-top:12px"><div><label>Time</label><input class="field" type="time" name="mt" value="${esc((m.time||'').split('T')[1]||'')}" required></div><div></div></div><button class="btn sm gold" style="margin-top:16px" type="submit">${m.spot?'Update proposal':'Propose meetup'}</button></form>${m.spot?`<p style="margin-top:14px"><b>${esc(m.spot)}</b> · ${new Date(m.time).toLocaleString()}<br><span class="muted">Owner ${m.ownerOk?'confirmed':'not yet'} · Renter ${m.renterOk?'confirmed':'not yet'}</span></p><div class="btnrow"><button class="btn sm" ${mine?'disabled':''} data-act="confirmmeet" data-id="${r.id}">${mine?'You confirmed':'Confirm meetup'}</button></div>`:''}</div>`;
  }
  if(s==='meetup_set'){
    if(!r.paid)return role==='renter'?`<div class="mainact"><h2>Pay fee and deposit</h2><p>Rent ${peso(r.total)} · Service fee ${peso(fee)} · Deposit ${peso(i.deposit)} (held until return)</p><p><b>You pay ${peso(fee+i.deposit)} now.</b> The rental fee goes to the owner at closing.</p><div class="btnrow"><button class="btn sm" data-act="pay" data-id="${r.id}">Pay fee and deposit</button></div></div>`:`<div class="mainact"><h2>Waiting for the renter to pay</h2><p>Meet at ${esc(m.spot)} · ${new Date(m.time).toLocaleString()}</p></div>`;
    return `<div class="mainact"><h2>Meet up and hand over</h2><p>${esc(m.spot)} · ${new Date(m.time).toLocaleString()}. Take a confirmation photo and fill the condition report.</p>${condForm('handover',r)}</div>`;
  }
  if(s==='handed_over')return `<div class="mainact"><h2>Rental is active</h2><p>Return by ${new Date(r.end).toLocaleString()}. At the return meetup, take a photo and fill the condition report again.</p>${condForm('return',r)}</div>`;
  if(s==='returned')return role==='owner'?`<div class="mainact"><h2>Refund the deposit and close</h2><p>Check the return condition report, then release the deposit of ${peso(i.deposit)}.</p><div class="btnrow"><button class="btn sm" data-act="close" data-id="${r.id}">Refund deposit and close</button></div></div>`:`<div class="mainact"><h2>Waiting for the owner to close</h2><p>Your deposit will be refunded when they confirm.</p></div>`;
  if(s==='closed'){
    const done=r.ratings?.[role];
    return done?`<div class="mainact"><h2>Rental closed</h2><p>Thanks for rating. Deposit refunded.</p></div>`:`<div class="mainact"><h2>Rental closed. Leave a rating</h2><form class="form" data-form="rate" data-id="${r.id}"><div class="stars" id="stars">${[1,2,3,4,5].map(n=>`<span data-act="star" data-n="${n}">★</span>`).join('')}</div><input type="hidden" name="stars" value="0"><label>Comment (optional)</label><input class="field" name="comment"><button class="btn sm gold" style="margin-top:16px" type="submit">Submit rating</button></form></div>`;
  }
  if(s==='disputed')return `<div class="mainact"><h2>Disputed: ${esc(r.dispute.reason)}</h2><p>Reported by ${esc(user(r.dispute.by).name)}. ${esc(r.dispute.note||'')}</p><p class="muted">Compensation is capped at the replacement value of ${peso(i.replacement)}.</p><div class="notice">Demo admin panel: decide this dispute.</div><form class="form" data-form="decide" data-id="${r.id}"><div class="inline"><div><label>Compensation (₱)</label><input class="field" type="number" name="amt" min="0" max="${i.replacement}" value="0" required></div><div><label>Paid to</label><select class="field" name="to"><option value="owner">Owner</option><option value="renter">Renter</option></select></div></div><button class="btn sm gold" style="margin-top:16px" type="submit">Record decision</button></form></div>`;
  if(s==='resolved')return `<div class="mainact"><h2>Dispute resolved</h2><p>Decision: ${peso(r.decision.amt)} paid to the ${r.decision.to}.</p></div>`;
  return '';
}

function evidence(r){
  const i=item(r.item);
  const card=(t,c)=>c?`<div class="evcard"><b>${t}</b>${photo(c.photo,'/uploads/'+t.toLowerCase().replace(/ /g,'-')+' (confirmation photo)')}<div>Condition: <b>${esc(c.cond)}</b></div><div class="muted">${esc(c.note||'No note')}</div><div class="muted">${new Date(c.at).toLocaleString()}</div></div>`:'';
  const terms=(id)=>`${esc(user(id)?.name)}: ${user(id)?.terms?new Date(user(id).terms).toLocaleString():'not accepted'}`;
  return `<div class="panel"><h2>Evidence</h2><div class="evidence">${card('Handover report',r.handover)}${card('Return report',r.ret)}<div class="evcard"><b>Accepted terms</b><p class="muted" style="margin-top:8px">${terms(i.owner)}<br>${terms(r.renter)}</p></div></div></div>`;
}

function chatBox(r){
  const u=me(),owner=user(item(r.item).owner),renter=user(r.renter);
  const msgs=db.messages.filter(m=>m.rental===r.id);
  return `<div class="panel"><h2>Chat</h2><p class="muted" style="margin-bottom:10px">Owner: ${esc(owner.name)} ${esc(owner.handle)} · Renter: ${esc(renter.name)} ${esc(renter.handle)}</p><div class="chat" id="chat">${msgs.map(m=>`<div class="msg ${m.from===u.id?'me':''}"><small>${esc(user(m.from).name)}</small>${esc(m.text)}</div>`).join('')||'<span class="muted">Say hi and agree on a meetup.</span>'}</div><form class="chatform" data-form="chat" data-id="${r.id}"><input name="text" placeholder="Type a message" autocomplete="off" required><button class="btn sm" type="submit">Send</button></form></div>`;
}

function rentalPage(id){
  const r=rental(id),u=me();
  if(!r)return shell('<div class="page"><h1>Rental not found</h1></div>');
  const i=item(r.item),role=u.id===i.owner?'owner':u.id===r.renter?'renter':null;
  if(!role)return shell('<div class="page"><h1>Not your rental</h1></div>');
  const afterHandover=['handed_over','returned','closed'].includes(r.status);
  const chatOn=!['requested','declined'].includes(r.status);
  return shell(`<div class="page"><h1>${esc(i.name)} ${statusFlag(r)}</h1><p class="muted">${new Date(r.start).toLocaleString()} → ${new Date(r.end).toLocaleString()} · Rent ${peso(r.total)} · Deposit ${peso(i.deposit)}</p><p style="margin-top:8px">${role==='owner'?'Renter':'Owner'}: <b>${esc(user(role==='owner'?r.renter:i.owner)?.name)}</b> ${repHtml(user(role==='owner'?r.renter:i.owner))}</p>${tracker(r)}${mainAction(r,role)}${chatOn?chatBox(r):''}${(r.handover||r.ret||r.status==='disputed'||r.status==='resolved')?evidence(r):''}</div>${afterHandover?`<div class="report"><button data-act="reportopen" data-id="${r.id}">Report a problem</button></div>`:''}`);
}

function route(){
  const h=(location.hash||'#/home').slice(2).split('/');
  const u=me(),p=h[0];
  const gated=['post','requests','mine','rental','messages','profile','settings','balance'].includes(p);
  if(gated){
    if(!u)return go('login');
    if(u.status!=='verified')return go('pending');
    if(!u.terms)return go('terms');
  }
  if(['pending','terms'].includes(p)&&!u)return go('login');
  let html;
  switch(p){
    case 'how':html=howPage();break;
    case 'about':html=aboutPage();break;
    case 'support':html=supportPage(h[1]);break;
    case 'conditions':html=conditionsPage();break;
    case 'login':html=loginPage();break;
    case 'signup':html=signupPage();break;
    case 'pending':html=pendingPage();break;
    case 'terms':html=termsPage();break;
    case 'post':html=postPage();break;
    case 'item':html=itemPage(h[1]);break;
    case 'requests':html=requestsPage();break;
    case 'mine':html=minePage();break;
    case 'rental':html=rentalPage(h[1]);break;
    case 'messages':html=h[1]?threadPage(h[1]):messagesPage();break;
    case 'profile':html=profilePage();break;
    case 'settings':html=settingsPage();break;
    case 'balance':html=balancePage();break;
    default:html=homePage();
  }
  $('#app').innerHTML=html;
  window.scrollTo(0,0);
  const c=$('#chat');if(c)c.scrollTop=c.scrollHeight;
}
function go(p){location.hash='#/'+p}
function afterAuth(u){
  db.session=u.id;save();
  if(u.status!=='verified')go('pending');else if(!u.terms)go('terms');else go('home');
}

function modal(html){const m=$('#modal');m.innerHTML=`<div class="box">${html}</div>`;m.hidden=false}
function closeModal(){$('#modal').hidden=true}
function closeDrawer(){$('#drawer')?.remove()}

const acts={
  logout(){
    closeDrawer();
    const o=document.createElement('div');
    o.className='bye';
    o.innerHTML='<div class="byebox"><div class="spin"></div><h2>Logging out…</h2><p>See you soon, iskolar!</p></div>';
    document.body.appendChild(o);
    setTimeout(()=>{db.session=null;save();go('home');route()},1100);
    setTimeout(()=>o.classList.add('out'),1250);
    setTimeout(()=>o.remove(),1800);
  },
  menu(){
    closeDrawer();
    const u=me(),d=document.createElement('div');
    d.id='drawer';d.className='drawer-bg';
    d.innerHTML=`<nav class="drawer"><div class="dhead"><b>${esc(u.name)}</b><button class="lnk" data-act="closemenu">✕</button></div><a href="#/profile">Profile</a><a href="#/settings">Settings</a><a href="#/balance">Account balance</a><a href="#/conditions">Terms &amp; conditions</a><button class="lnk" data-act="logout">Log out</button></nav>`;
    d.addEventListener('click',e=>{if(e.target===d)closeDrawer()});
    document.body.appendChild(d);
  },
  closemenu(){closeDrawer()},
  clearfilters(){filters.q='';filters.cat='All Category';filters.sort='Recent';filters.status='Any status';route()},
  takedown(el){
    const i=item(el.dataset.id);
    if(!i||i.status==='rented')return;
    if(!confirm('Take down "'+i.name+'"? It will be hidden from the marketplace and pending requests will be declined. You can relist it any time.'))return;
    i.status='unlisted';
    db.rentals.filter(r=>r.item===i.id&&r.status==='requested').forEach(r=>r.status='declined');
    save();route();
  },
  relist(el){
    const i=item(el.dataset.id);
    if(i&&i.status==='unlisted'){i.status='available';save();route()}
  },
  gmail(el){
    const f=el.closest('form');
    if(!f.reportValidity())return;
    const {subject,body}=reportDraft(Object.fromEntries(new FormData(f)));
    window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${SUPPORT}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,'_blank');
  },
  eye(el){const i=el.parentElement.querySelector('input');i.type=i.type==='password'?'text':'password'},
  forgot(el,e){e.preventDefault();alert('Password reset will email your school address once the backend is connected.')},
  verify(){const u=me();u.status='verified';save();go('terms')},
  approve(el){const r=rental(el.dataset.id);r.status='approved';item(r.item).status='rented';save();route()},
  decline(el){const r=rental(el.dataset.id);r.status='declined';save();route()},
  confirmmeet(el){
    const r=rental(el.dataset.id),role=me().id===item(r.item).owner?'ownerOk':'renterOk';
    r.meetup[role]=true;
    if(r.meetup.ownerOk&&r.meetup.renterOk)r.status='meetup_set';
    save();route();
  },
  pay(el){const r=rental(el.dataset.id);r.paid=Date.now();save();route()},
  close(el){const r=rental(el.dataset.id);r.status='closed';r.ratings={};item(r.item).status='available';save();route()},
  star(el){
    const n=+el.dataset.n;
    el.closest('form').querySelector('[name=stars]').value=n;
    [...el.parentElement.children].forEach((s,k)=>s.classList.toggle('on',k<n));
  },
  delitem(el){db.items=db.items.filter(i=>i.id!==el.dataset.id);save();route()},
  reportopen(el){
    modal(`<h2>Report a problem</h2><p class="muted">This marks the rental as Disputed and freezes the deposit.</p><form class="form" data-form="report" data-id="${el.dataset.id}"><label>What happened?</label><select class="field" name="reason"><option>Damage</option><option>Loss</option><option>Late</option><option>No-show</option></select><label>Details</label><textarea class="field" name="note"></textarea><div class="btnrow"><button class="btn sm" style="background:#8a3b3b" type="submit">Submit report</button><button class="btn sm ghost" type="button" data-act="closemodal" style="margin:0">Cancel</button></div></form>`);
  },
  closemodal(){closeModal()}
};

document.addEventListener('click',e=>{
  const el=e.target.closest('[data-act]');
  if(el&&acts[el.dataset.act])acts[el.dataset.act](el,e);
});

document.addEventListener('input',e=>{
  if(e.target.id==='q'){filters.q=e.target.value;const pos=e.target.selectionStart;route();const q=$('#q');q.focus();q.setSelectionRange(pos,pos)}
  if(e.target.closest('[data-form=request]'))estimate();
});
document.addEventListener('change',e=>{
  if(e.target.id==='cat'){filters.cat=e.target.value;route()}
  if(e.target.id==='sort'){filters.sort=e.target.value;route()}
  if(e.target.id==='status'){filters.status=e.target.value;route()}
  if(e.target.closest('[data-form=request]'))estimate();
});

function hours(a,b){return Math.max(0,(new Date(b)-new Date(a))/36e5)}
function estimate(){
  const f=$('[data-form=request]');if(!f)return;
  const i=item(f.dataset.id),e=f.elements;
  const ready=e.sd.value&&e.st.value&&e.ed.value&&e.et.value;
  const h=ready?hours(`${e.sd.value}T${e.st.value}`,`${e.ed.value}T${e.et.value}`):0;
  $('#est').textContent=h>0?`${h.toFixed(1)} hr × ${i.price} = ${peso(h*i.price)} · deposit ${peso(i.deposit)}`:'';
}

const forms={
  login(f,d){
    const u=db.users.find(x=>x.email.toLowerCase()===d.email.toLowerCase()&&x.pass===d.pass);
    if(!u)return $('#err').textContent='Wrong email or password.';
    afterAuth(u);
  },
  signup(f,d){
    const err=$('#err');
    if(!d.email.toLowerCase().endsWith(DOMAIN))return err.textContent='Use your school email ending in '+DOMAIN;
    if(d.pass!==d.pass2)return err.textContent='Passwords do not match.';
    if(db.users.some(x=>x.email.toLowerCase()===d.email.toLowerCase()))return err.textContent='That email is already registered.';
    const u={id:uid(),name:d.name,email:d.email,studentId:d.sid,handle:d.handle,pass:d.pass,status:'pending',terms:null,avatar:null,reviews:[]};
    db.users.push(u);afterAuth(u);
  },
  terms(){me().terms=Date.now();save();go('home')},
  support(f,d){
    const {subject,body}=reportDraft(d);
    location.href=`mailto:${SUPPORT}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  },
  async settings(f,d){
    const u=me(),url=await upload(f.elements.photo.files[0]);
    if(url)u.avatar=url;
    u.name=d.name;u.handle=d.handle;
    if(d.pass)u.pass=d.pass;
    save();go('profile');
  },
  async post(f){
    const url=await upload(f.elements.photo.files[0]);
    const d=Object.fromEntries(new FormData(f));
    db.items.push({id:uid(),owner:me().id,name:d.name,category:d.category,price:+d.price,deposit:+d.deposit,replacement:+d.replacement,location:d.location,desc:d.desc,photo:url,status:'available',created:Date.now()});
    save();go('home');
  },
  request(f,d){
    const i=item(f.dataset.id),start=`${d.sd}T${d.st}`,end=`${d.ed}T${d.et}`,h=hours(start,end);
    if(h<=0)return alert('Return must be after pickup.');
    db.rentals.push({id:uid(),item:i.id,renter:me().id,start,end,total:+(h*i.price).toFixed(2),status:'requested',created:Date.now(),meetup:{},paid:null,handover:null,ret:null});
    save();go('requests');
  },
  meetup(f,d){
    const r=rental(f.dataset.id);
    r.meetup={spot:d.spot,time:`${d.md}T${d.mt}`,ownerOk:false,renterOk:false};
    save();route();
  },
  async cond(f){
    const r=rental(f.dataset.id),url=await upload(f.elements.photo.files[0]);
    const d=Object.fromEntries(new FormData(f));
    const rep={photo:url,cond:d.cond,note:d.note,by:me().id,at:Date.now()};
    if(f.dataset.kind==='handover'){r.handover=rep;r.status='handed_over'}
    else{r.ret=rep;r.status='returned'}
    save();route();
  },
  rate(f,d){
    const r=rental(f.dataset.id),role=me().id===item(r.item).owner?'owner':'renter';
    const n=+d.stars;if(!n)return alert('Pick a star rating.');
    r.ratings[role]={n,comment:d.comment};
    const target=user(role==='owner'?r.renter:item(r.item).owner);
    target.reviews=target.reviews||[];
    target.reviews.push({n,comment:d.comment,by:me().name,at:Date.now()});
    save();route();
  },
  chat(f,d){
    db.messages.push({id:uid(),rental:f.dataset.id,from:me().id,text:d.text,at:Date.now()});
    save();route();$('.chatform input')?.focus();
  },
  report(f,d){
    const r=rental(f.dataset.id);
    r.prev=r.status;r.status='disputed';r.dispute={by:me().id,reason:d.reason,note:d.note,at:Date.now()};
    closeModal();save();route();
  },
  decide(f,d){
    const r=rental(f.dataset.id),cap=item(r.item).replacement;
    r.decision={amt:Math.min(+d.amt,cap),to:d.to};
    r.status='resolved';item(r.item).status='available';
    save();route();
  }
};

document.addEventListener('submit',e=>{
  const f=e.target.closest('[data-form]');
  if(!f)return;
  e.preventDefault();
  const d=Object.fromEntries(new FormData(f));
  forms[f.dataset.form]?.(f,d);
});

$('#hl-toggle').addEventListener('click',()=>{
  const on=document.body.classList.toggle('hl');
  $('#hl-toggle').textContent='Local-server images: '+(on?'ON':'OFF');
});

window.addEventListener('hashchange',()=>{closeModal();closeDrawer();route()});
route();