const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const modal=$('#modal'), content=$('#modalContent'), toast=$('#toast');let toastTimer;
function notify(msg){toast.textContent=msg;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),2400)}
function openModal(html){content.innerHTML=html;modal.classList.add('show');modal.setAttribute('aria-hidden','false')}
function closeModal(){modal.classList.remove('show');modal.setAttribute('aria-hidden','true')}
$('#closeModal').onclick=closeModal;modal.addEventListener('click',e=>{if(e.target===modal)closeModal()});
function roomForm(kind='public'){
 const isPrivate=kind==='private';
 openModal(`<span class="eyebrow">${isPrivate?'میز اختصاصی تو':'ورود به جمع بازیکنان'}</span><h2>${isPrivate?'ساخت اتاق خصوصی':'پیدا کردن اتاق عمومی'}</h2><p>${isPrivate?'قوانین میز را انتخاب کن و دوستانت را دعوت کن.':'اتاق مناسب را انتخاب کن و به بازی آنلاین بپیوند.'}</p>
 ${isPrivate?'<div class="field"><label>نام اتاق</label><input id="roomName" value="میز دوستانه" maxlength="24"></div>':''}
 <div class="field"><label>تعداد بازیکنان</label><div class="segmented" id="sizeChoices"><button data-size="6">۶ نفر</button><button data-size="8" class="selected">۸ نفر</button><button data-size="10">۱۰ نفر</button><button data-size="12">۱۲ نفر</button></div></div>
 <div class="field"><label>سناریو</label><select id="scenario"><option>کلاسیک</option><option>شب‌های تهران</option><option>مافیای حرفه‌ای</option></select></div>
 <div class="field"><label>ورودی هر بازیکن</label><div class="segmented" id="feeChoices"><button class="selected" data-fee="0">رایگان</button><button data-fee="20">۲۰ ✦</button><button data-fee="50">۵۰ ✦</button><button data-fee="100">۱۰۰ ✦</button></div></div>
 ${isPrivate?'<div class="field"><label>رمز اتاق (اختیاری)</label><input id="roomPassword" placeholder="برای اتاق خصوصی رمز بگذار"></div>':''}
 <button class="primary-btn modal-action" id="confirmRoom">${isPrivate?'ساخت اتاق':'جست‌وجوی اتاق'}</button>`);
 let size=8,fee=0;$$('[data-size]',$('#modal')).forEach(b=>b.onclick=()=>{size=+b.dataset.size;$$('[data-size]',$('#modal')).forEach(x=>x.classList.toggle('selected',x===b))});$$('[data-fee]',$('#modal')).forEach(b=>b.onclick=()=>{fee=+b.dataset.fee;$$('[data-fee]',$('#modal')).forEach(x=>x.classList.toggle('selected',x===b))});
 $('#confirmRoom').onclick=()=>{const name=$('#roomName')?.value||'اتاق عمومی';closeModal();notify(isPrivate?`پیش‌نمایش ساخت «${name}» · ${size} نفره`:`در حال جست‌وجوی میز ${size} نفره`);setTimeout(()=>notify('این نسخه فعلاً پیش‌نمایش طراحی است؛ اتصال بازی آنلاین در مرحله بعد انجام می‌شود.'),900)};
}
$$('[data-action="public"]').forEach(b=>b.onclick=()=>roomForm('public'));$$('[data-action="private"]').forEach(b=>b.onclick=()=>roomForm('private'));
$('#quickPlay').onclick=()=>roomForm('public');$$('[data-join]').forEach(b=>b.onclick=()=>notify(`برای ورود به «${b.dataset.join}» اتصال سرور در مرحله بعد فعال می‌شود.`));
const roles={
 'پدرخوانده':['♛','مافیا','رهبر گروه مافیاست. در شب هدف تیم را تعیین می‌کند و هویتش برای استعلام کارآگاه می‌تواند متفاوت نمایش داده شود.'],
 'پزشک':['✚','شهروند','هر شب می‌تواند یک بازیکن را برای نجات انتخاب کند؛ محدودیت و تکرار نجات طبق سناریو تعیین می‌شود.'],
 'کارآگاه':['⌕','شهروند','هر شب درباره هویت یک بازیکن تحقیق می‌کند و نتیجه محرمانه دریافت می‌کند.'],
 'تک‌تیرانداز':['◎','شهروند','توانایی شلیک محدود دارد؛ زمان و شرط استفاده با قوانین سناریو مشخص می‌شود.']};
$$('[data-role]').forEach(b=>b.onclick=()=>{const [icon,team,desc]=roles[b.dataset.role];openModal(`<span class="eyebrow">دفترچه نقش‌ها · ${team}</span><div class="role-detail"><div class="role-portrait">${icon}</div><div><h2>${b.dataset.role}</h2><p>${desc}</p></div></div><p>این کارت فعلاً معرفی نمایشی نقش است؛ جزئیات محرمانه و توانایی‌ها در موتور بازی سمت سرور پیاده‌سازی خواهند شد.</p><button class="outline-btn modal-action" id="roleClose">بستن کارت</button>`);$('#roleClose').onclick=closeModal});
$$('[data-view]').forEach(b=>b.onclick=()=>{const view=b.dataset.view;$$('.bottom-nav button').forEach(x=>x.classList.toggle('active',x.dataset.view===view));if(view==='rooms')roomForm('public');else if(view==='roles')notify('دفترچه نقش‌ها در حال تکمیل است.');else if(view==='ranking')notify('جدول رتبه‌بندی در مرحله بعد متصل می‌شود.');else if(view==='profile')notify('پروفایل با ورود تلگرام فعال می‌شود.');else window.scrollTo({top:0,behavior:'smooth'})});
$('#walletBtn').onclick=()=>notify('کیف پول پس از اتصال امن پرداخت فعال می‌شود.');$('#menuBtn').onclick=()=>notify('منوی بازی در نسخه بعدی تکمیل می‌شود.');
