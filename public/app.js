const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const modal=$('#modal'), content=$('#modalContent'), toast=$('#toast');let toastTimer;
function notify(msg){if(!toast)return;toast.textContent=msg;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),2600)}
function openModal(html){content.innerHTML=html;modal.classList.add('show');modal.setAttribute('aria-hidden','false')}
function closeModal(){modal.classList.remove('show');modal.setAttribute('aria-hidden','true')}
$('#closeModal').onclick=closeModal;modal.addEventListener('click',e=>{if(e.target===modal)closeModal()});

const tg=window.Telegram?.WebApp;
let currentUser=null, currentWallet=null;
function formatStars(value){const n=Number(value||0);return new Intl.NumberFormat('fa-IR').format(n)}
function showGuest(){
  $('#playerName').textContent='بازیکن مهمان';
  $('#playerHandle').textContent='برای ورود، بازی را از ربات تلگرام باز کن';
  $('#playerAvatar').textContent='؟';
  $('#walletBalance').textContent='—';
}
function showProfile(user,wallet){
  currentUser=user;currentWallet=wallet||{};
  const name=(user.full_name||[user.first_name,user.last_name].filter(Boolean).join(' ')||'بازیکن').trim();
  $('#playerName').textContent=name;
  $('#playerHandle').textContent=user.username?'@'+user.username:'عضو مافیا پرو';
  $('#playerAvatar').textContent=[...name][0]||'م';
  $('#walletBalance').textContent=formatStars(currentWallet.balance);
}
async function authenticateTelegram(){
  if(!tg || !tg.initData){showGuest();return}
  try{
    tg.ready();tg.expand();
    const response=await fetch('/api/me',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData:tg.initData}),credentials:'same-origin',cache:'no-store'});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data.ok)throw new Error(data.error||'ورود تلگرام ناموفق بود');
    showProfile(data.user,data.wallet);
    notify('ورود امن تلگرام موفق بود');
  }catch(error){
    showGuest();
    $('#playerHandle').textContent='ورود ناموفق؛ دوباره از تلگرام باز کن';
    notify(error.message||'ارتباط با سرور برقرار نشد');
  }
}
authenticateTelegram();

function roomForm(kind='public'){
 const isPrivate=kind==='private';
 openModal(`<span class="eyebrow">${isPrivate?'میز اختصاصی تو':'ورود به جمع بازیکنان'}</span><h2>${isPrivate?'ساخت اتاق خصوصی':'پیدا کردن اتاق عمومی'}</h2><p>${isPrivate?'قوانین میز را انتخاب کن و دوستانت را دعوت کن.':'اتاق مناسب را انتخاب کن و به بازی آنلاین بپیوند.'}</p>
 ${isPrivate?'<div class="field"><label>نام اتاق</label><input id="roomName" value="میز دوستانه" maxlength="24"></div>':''}
 <div class="field"><label>تعداد بازیکنان</label><div class="segmented" id="sizeChoices"><button data-size="6">۶ نفر</button><button data-size="8" class="selected">۸ نفر</button><button data-size="10">۱۰ نفر</button><button data-size="12">۱۲ نفر</button></div></div>
 <div class="field"><label>سناریو</label><select id="scenario"><option>کلاسیک</option><option>شب‌های تهران</option><option>مافیای حرفه‌ای</option></select></div>
 <div class="field"><label>ورودی هر بازیکن</label><div class="segmented" id="feeChoices"><button class="selected" data-fee="0">رایگان</button><button data-fee="20">۲۰ ✦</button><button data-fee="50">۵۰ ✦</button><button data-fee="100">۱۰۰ ✦</button></div></div>
 ${isPrivate?'<div class="field"><label>رمز اتاق (اختیاری)</label><input id="roomPassword" placeholder="برای اتاق خصوصی رمز بگذار"></div>':''}
 <button class="primary-btn modal-action" id="confirmRoom">${isPrivate?'ساخت اتاق':'جست‌وجوی اتاق'}</button>`);
 let size=8,fee=0;
 $$('[data-size]',$('#modal')).forEach(b=>b.onclick=()=>{size=+b.dataset.size;$$('[data-size]',$('#modal')).forEach(x=>x.classList.toggle('selected',x===b))});
 $$('[data-fee]',$('#modal')).forEach(b=>b.onclick=()=>{fee=+b.dataset.fee;$$('[data-fee]',$('#modal')).forEach(x=>x.classList.toggle('selected',x===b))});
 $('#confirmRoom').onclick=()=>{if(!currentUser){notify('برای ساخت اتاق، ابتدا بازی را از ربات تلگرام باز کن');return}notify('اتصال ساخت و جست‌وجوی اتاق در مرحله بعد فعال می‌شود')};
}
$$('[data-action="public"]').forEach(b=>b.onclick=()=>roomForm('public'));$$('[data-action="private"]').forEach(b=>b.onclick=()=>roomForm('private'));
$('#quickPlay').onclick=()=>roomForm('public');$$('[data-join]').forEach(b=>b.onclick=()=>notify('اتصال ورود به اتاق در مرحله بعد فعال می‌شود'));

const roles={
 'پدرخوانده':['♛','مافیا','رهبر گروه مافیاست. در شب هدف تیم را تعیین می‌کند و هویتش برای استعلام کارآگاه می‌تواند متفاوت نمایش داده شود.'],
 'پزشک':['✚','شهروند','هر شب می‌تواند یک بازیکن را برای نجات انتخاب کند؛ محدودیت و تکرار نجات طبق سناریو تعیین می‌شود.'],
 'کارآگاه':['⌕','شهروند','هر شب درباره هویت یک بازیکن تحقیق می‌کند و نتیجه محرمانه دریافت می‌کند.'],
 'تک‌تیرانداز':['◎','شهروند','توانایی شلیک محدود دارد؛ زمان و شرط استفاده با قوانین سناریو مشخص می‌شود.']};
$$('[data-role]').forEach(b=>b.onclick=()=>{const [icon,team,desc]=roles[b.dataset.role];openModal(`<span class="eyebrow">دفترچه نقش‌ها · ${team}</span><div class="role-detail"><div class="role-portrait">${icon}</div><div><h2>${b.dataset.role}</h2><p>${desc}</p></div></div><p>این کارت فعلاً معرفی نقش است؛ جزئیات محرمانه و توانایی‌ها در موتور بازی سمت سرور پیاده‌سازی خواهند شد.</p><button class="outline-btn modal-action" id="roleClose">بستن کارت</button>`);$('#roleClose').onclick=closeModal});
$$('[data-view]').forEach(b=>b.onclick=()=>{const view=b.dataset.view;$$('.bottom-nav button').forEach(x=>x.classList.toggle('active',x.dataset.view===view));if(view==='rooms')roomForm('public');else if(view==='roles')notify('دفترچه نقش‌ها را از کارت‌های صفحه خانه ببین.');else if(view==='ranking')notify('جدول رتبه‌بندی در مرحله بعد متصل می‌شود.');else if(view==='profile'){if(currentUser){openModal(`<span class="eyebrow">پروفایل بازیکن</span><h2>${escapeHtml(currentUser.full_name||'بازیکن')}</h2><p>${currentUser.username?'@'+escapeHtml(currentUser.username):'حساب تلگرام متصل است'}</p><p>موجودی: ${formatStars(currentWallet?.balance)} ستاره</p><button class="outline-btn modal-action" id="profileClose">بستن</button>`);$('#profileClose').onclick=closeModal}else notify('برای ورود، بازی را از ربات تلگرام باز کن')}else window.scrollTo({top:0,behavior:'smooth'})});
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
$('#walletBtn').onclick=()=>notify(currentUser?`موجودی کیف پول: ${formatStars(currentWallet?.balance)} ستاره`:'برای مشاهده کیف پول وارد تلگرام شو');
$('#menuBtn').onclick=()=>notify('منوی بازی در مرحله بعد تکمیل می‌شود');
