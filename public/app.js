const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const modal=$('#modal'), content=$('#modalContent'), toast=$('#toast');let toastTimer;
function notify(msg){if(!toast)return;toast.textContent=msg;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),2600)}
function openModal(html){content.innerHTML=html;modal.classList.add('show');modal.setAttribute('aria-hidden','false')}
function closeModal(){modal.classList.remove('show');modal.setAttribute('aria-hidden','true')}
$('#closeModal').onclick=closeModal;modal.addEventListener('click',e=>{if(e.target===modal)closeModal()});
modal.addEventListener('click',async e=>{
 const topup=e.target.closest('[data-topup]');
 if(topup){
  e.preventDefault();e.stopPropagation();
  if(topup.disabled)return;
  createWalletInvoice(Number(topup.dataset.topup),topup);
  return;
 }
 const b=e.target.closest('#setupPaymentWebhook');
 if(!b)return;
 e.preventDefault();e.stopPropagation();
 const status=$('#webhookStatus');
 b.disabled=true;b.textContent='در حال بررسی اتصال…';
 if(status)status.textContent='درخواست به سرور ارسال شد؛ لطفاً چند ثانیه صبر کن.';
 try{
  const result=await apiPost('/api/me',{action:'admin_webhook_setup'});
  const message=result.already_configured?'وب‌هوک از قبل روی همین آدرس متصل است.':'وب‌هوک با موفقیت به نسخه آزمایشی متصل شد.';
  if(status)status.textContent=message;
  if(tg?.showAlert)tg.showAlert(message);else notify(message);
  b.textContent='وب‌هوک متصل است';
 }catch(err){
  const message=err?.message||'اتصال وب‌هوک ناموفق بود';
  if(status)status.textContent='خطا: '+message;
  if(tg?.showAlert)tg.showAlert(message);else notify(message);
  b.disabled=false;b.textContent='تلاش دوباره برای اتصال وب‌هوک';
 }
});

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
  const avatar=$('#playerAvatar');
  if(user.photo_url){avatar.innerHTML=`<img src="${escapeHtml(user.photo_url)}" alt="تصویر پروفایل" referrerpolicy="no-referrer">`;avatar.classList.add('has-photo')}
  else{avatar.textContent=[...name][0]||'م';avatar.classList.remove('has-photo')}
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

async function apiPost(path,payload={}){
  if(!tg?.initData) throw new Error('بازی را از داخل ربات تلگرام باز کن');
  const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData:tg.initData,...payload}),credentials:'same-origin',cache:'no-store'});
  const data=await res.json().catch(()=>({}));
  if(!res.ok||!data.ok) throw new Error(data.error||'درخواست ناموفق بود');
  return data;
}
async function loadPublicRooms(){
  const list=$('#roomList'); if(!list)return;
  try{
    const res=await fetch('/api/rooms?ts='+Date.now(),{cache:'no-store'});
    const data=await res.json(); if(!res.ok||!data.ok)throw new Error(data.error||'');
    const rooms=data.rooms||[];
    if(!rooms.length){list.innerHTML='<div class="panel" style="padding:18px;text-align:center;color:#9aa8bc">فعلاً اتاق عمومیِ در انتظار وجود ندارد. اولین میز ۶ نفره را بساز.</div>';return}
    list.innerHTML=rooms.map(r=>`<article class="room-card"><div class="room-art art-one"><span>♛</span></div><div class="room-info"><div class="room-title">${escapeHtml(r.settings?.name||'میز مافیا')} <span class="live-dot">● منتظر</span></div><small>کلاسیک · ${r.visibility==='private'?'خصوصی':'عمومی'}</small><div class="room-meta"><span>👥 ${Number(r.player_count||0)} / ${Number(r.capacity)}</span><span>✦ ${Number(r.entry_fee)===0?'رایگان':'ورودی '+formatStars(r.entry_fee)}</span></div></div><button class="join-btn" data-room-code="${escapeHtml(r.code)}">ورود</button></article>`).join('');
    $$('[data-room-code]',list).forEach(b=>b.onclick=()=>joinRoom(b.dataset.roomCode));
  }catch(e){
    list.innerHTML='<div class="panel" style="padding:18px;text-align:center;color:#9aa8bc">دریافت اتاق‌ها ناموفق بود. اتصال را بررسی کن و دوباره تلاش کن.<button class="outline-btn" type="button" id="retryRooms" style="margin-top:12px">تلاش دوباره</button></div>';
    $('#retryRooms')?.addEventListener('click',loadPublicRooms);
  }
}
async function joinRoom(code){
  try{
    await apiPost('/api/join_room',{code});
    closeModal(); notify('با موفقیت وارد اتاق شدی'); await refreshRoomLobby(code);
  }catch(e){notify(e.message)}
}
async function refreshRoomLobby(code){
  try{const data=await apiPost('/api/room_state',{code});showRoomLobby(data.room,data.players||[])}
  catch(e){notify(e.message||'دریافت وضعیت لابی ناموفق بود')}
}

let roomLobbyPollTimer=null;
let roomLobbyPolling=false;
function stopRoomLobbyPolling(){
  if(roomLobbyPollTimer){clearTimeout(roomLobbyPollTimer);roomLobbyPollTimer=null}
}
function scheduleRoomLobbyPolling(code){
  stopRoomLobbyPolling();
  roomLobbyPollTimer=setTimeout(async()=>{
    if(!modal.classList.contains('show')||roomLobbyPolling)return;
    roomLobbyPolling=true;
    try{
      // Every participant independently checks whether the host has started the game.
      try{
        const game=await apiPost('/api/game_state',{code});
        if(game?.game?.phase && game?.me?.role){
          stopRoomLobbyPolling();
          showGameScreen(game);
          return;
        }
      }catch(_){/* Game has not started yet; keep the lobby alive. */}
      const state=await apiPost('/api/room_state',{code});
      if(state?.room)showRoomLobby(state.room,state.players||[]);
    }catch(_){/* A transient network error must not close the room. */}
    finally{roomLobbyPolling=false}
    if(modal.classList.contains('show'))scheduleRoomLobbyPolling(code);
  },2000);
}
function avatarMarkup(player, size=''){
  const photo=player?.photo_url||player?.avatar_url||'';
  const name=player?.full_name||'بازیکن';
  const initials=escapeHtml([...name.trim()][0]||'؟');
  const image=photo?`<img src="${escapeHtml(photo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`:'';
  return `<span class="player-avatar ${size}">${image}<i>${initials}</i></span>`;
}
function getRoomSkin(code){try{return localStorage.getItem('mafiaRoomSkin:'+code)||'classic'}catch(_){return 'classic'}}
function saveRoomSkin(code,skin){try{localStorage.setItem('mafiaRoomSkin:'+code,skin)}catch(_){}}
const roomSkinLabels={classic:'عمارت کلاسیک',modern:'شهر مدرن',detective:'اتاق کارآگاهی'};
function showRoomLobby(room,players=[]){
  const capacity=Number(room.capacity||6), myPlayer=players.find(p=>p.is_me);
  const readyCount=players.filter(p=>p.ready||p.is_ready).length, skin=room.settings?.table_skin||getRoomSkin(room.code);
  const seats=Array.from({length:capacity},(_,i)=>{
    const p=players.find(x=>Number(x.seat_number)===i+1);
    return `<div class="lobby-seat ${p?'occupied':'empty'} ${p?.is_me?'is-me':''} ${p?.is_host?'is-host':''}">
      <span class="seat-number">${i+1}</span>${p?avatarMarkup(p):'<span class="seat-plus">＋</span>'}
      <b>${p?escapeHtml(p.full_name||'بازیکن'):'جای خالی'}</b>
      <small>${p?.is_host?'میزبان':p?.is_me?'شما':p?'بازیکن':'منتظر بازیکن'}</small>
      ${p?`<em class="seat-state ${p.ready||p.is_ready?'ready':''}">${p.ready||p.is_ready?'● آماده':'● منتظر'}</em>`:''}
    </div>`;
  }).join('');
  const canStart=!!myPlayer?.is_host&&players.length===capacity&&readyCount===capacity;
  openModal(`<div class="room-experience" data-skin="${skin}">
    <div class="experience-topline"><span class="live-pill"><i></i> لابی زنده</span><span class="room-code-chip">${escapeHtml(room.code||'')}</span></div>
    <div class="experience-heading"><div><span class="eyebrow">MAFIA PRO · PRIVATE TABLE</span><h2>${escapeHtml(room.settings?.name||room.name||'میز مافیا')}</h2><p>${room.visibility==='private'?'اتاق خصوصی':'اتاق عمومی'} · ${capacity} صندلی · ${Number(room.entry_fee||0)===0?'رایگان':'رقابتی'}</p></div><div class="lobby-count"><b>${players.length}<small>/${capacity}</small></b><span>بازیکن</span></div></div>
    <div class="skin-picker-block"><div class="skin-picker-title"><b>فضای اتاق</b><small>پوسته دلخواهت را انتخاب کن</small></div><div class="skin-picker">
      <button type="button" class="skin-choice ${skin==='classic'?'selected':''}" data-lobby-skin="classic" ${myPlayer?.is_host?"":"disabled"}><span class="skin-swatch classic-swatch">♛</span><b>کلاسیک</b></button>
      <button type="button" class="skin-choice ${skin==='modern'?'selected':''}" data-lobby-skin="modern" ${myPlayer?.is_host?"":"disabled"}><span class="skin-swatch modern-swatch">✦</span><b>مدرن</b></button>
      <button type="button" class="skin-choice ${skin==='detective'?'selected':''}" data-lobby-skin="detective" ${myPlayer?.is_host?"":"disabled"}><span class="skin-swatch detective-swatch">⌕</span><b>کارآگاهی</b></button>
    </div></div>
    <div class="immersive-table" data-skin="${skin}"><div class="table-ornament"></div><div class="table-center"><span class="table-center-mark">♠</span><b>MAFIA PRO</b><strong>${players.length} / ${capacity}</strong><small>${capacity-players.length?`${capacity-players.length} نفر تا شروع`:'ظرفیت تکمیل شد'}</small><div class="table-progress"><i style="width:${Math.min(100,players.length/capacity*100)}%"></i></div></div><div class="seat-orbit">${seats}</div></div>
    <div class="lobby-status-row"><span><i class="status-dot"></i> همگام‌سازی آنلاین</span><span>${readyCount} از ${capacity} آماده</span></div>
    <div class="lobby-roster"><div class="lobby-section-title"><b>بازیکنان اتاق</b><small>وضعیت صندلی‌ها</small></div>
      ${Array.from({length:capacity},(_,i)=>{const p=players.find(x=>Number(x.seat_number)===i+1);return `<div class="roster-row">${p?avatarMarkup(p,'small'):`<span class="roster-empty">${i+1}</span>`}<span class="roster-name"><b>${i+1}. ${p?escapeHtml(p.full_name||'بازیکن'):'صندلی خالی'}</b><small>${p?.is_host?'میزبان':p?.is_me?'حساب شما':p?.is_bot?'بازیکن هوشمند':p?'بازیکن':'منتظر ورود'}</small></span><strong class="${p?(p.ready||p.is_ready?'ready':'waiting'):'vacant'}">${p?(p.ready||p.is_ready?'آماده':'در انتظار'):'خالی'}</strong></div>`}).join('')}
    </div>
    <div class="invite-strip"><span>کد دعوت دوستان</span><b>${escapeHtml(room.code||'')}</b><button type="button" id="copyRoomCode">کپی کد</button></div>
    <div class="lobby-actions"><button class="primary-btn lobby-main-action" id="toggleReady" ${!myPlayer?'disabled':''}>${myPlayer?.ready?'لغو آمادگی':'من آماده‌ام'} <span>✦</span></button>
      <button class="outline-btn" id="refreshRoom">↻ تازه‌سازی وضعیت</button>
      ${myPlayer?.is_host&&Number(room.entry_fee||0)===0?'<button class="outline-btn" id="fillBots">♟ تکمیل ظرفیت با ربات‌ها</button>':''}
      ${myPlayer?.is_host?`<button class="primary-btn lobby-start-action" id="startGame" ${canStart?'':'disabled'}>شروع بازی و تقسیم نقش‌ها <span>→</span></button><button class="outline-btn danger-outline" id="cancelRoom">لغو و بستن اتاق</button>`:''}
    </div><p class="lobby-footnote">${myPlayer?.is_host?'شروع بازی پس از تکمیل ظرفیت و آماده‌شدن همه بازیکنان امکان‌پذیر است.':'برای شروع، ظرفیت اتاق و آمادگی بازیکنان باید تکمیل شود.'}</p>
  </div>`);
  const lobby=$('.room-experience');
  $$('[data-lobby-skin]').forEach(btn=>btn.onclick=()=>{
    const selected=btn.dataset.lobbySkin;btn.disabled=true;
    apiPost('/api/manage_room',{code:room.code,action:'skin',skin:selected}).then(()=>{saveRoomSkin(room.code,selected);lobby.dataset.skin=selected;$('.immersive-table',lobby).dataset.skin=selected;$$('[data-lobby-skin]',lobby).forEach(x=>x.classList.toggle('selected',x===btn));notify('پوسته اتاق برای همه ذخیره شد')}).catch(e=>notify(e.message)).finally(()=>{btn.disabled=false});
  });
  $('#copyRoomCode').onclick=()=>{if(navigator.clipboard?.writeText)navigator.clipboard.writeText(room.code).then(()=>notify('کد اتاق کپی شد')).catch(()=>notify('کد اتاق: '+room.code));else notify('کد اتاق: '+room.code)};
  $('#refreshRoom').onclick=()=>refreshRoomLobby(room.code);
  const cancelRoomBtn=$('#cancelRoom');
  if(cancelRoomBtn)cancelRoomBtn.onclick=async()=>{if(!confirm('اتاق لغو شود؟ سابقه آن برای بررسی باقی می‌ماند.'))return;cancelRoomBtn.disabled=true;try{await apiPost('/api/manage_room',{code:room.code,action:'cancel'});notify('اتاق لغو شد');closeModal();await loadPublicRooms()}catch(e){notify(e.message);cancelRoomBtn.disabled=false}};
  const fillBotsBtn=$('#fillBots');
  if(fillBotsBtn)fillBotsBtn.onclick=async()=>{fillBotsBtn.disabled=true;fillBotsBtn.textContent='در حال افزودن ربات‌ها…';try{const data=await apiPost('/api/fill_bots',{code:room.code});notify('بازیکنان آزمایشی اضافه شدند');showRoomLobby(data.room,data.players||[])}catch(e){notify(e.message);fillBotsBtn.disabled=false;fillBotsBtn.textContent='♟ تکمیل ظرفیت با ربات‌ها'}};
  $('#toggleReady').onclick=async()=>{const btn=$('#toggleReady');btn.disabled=true;btn.classList.add('is-loading');try{const data=await apiPost('/api/room_ready',{code:room.code,ready:!myPlayer?.ready});showRoomLobby(data.room,data.players||[])}catch(e){notify(e.message);btn.disabled=false;btn.classList.remove('is-loading')}};
  const startBtn=$('#startGame');
  if(startBtn)startBtn.onclick=async()=>{startBtn.disabled=true;startBtn.classList.add('is-loading');startBtn.textContent='در حال شروع بازی…';try{const data=await apiPost('/api/start_game',{code:room.code});showGameScreen(data)}catch(e){notify(e.message);startBtn.disabled=false;startBtn.classList.remove('is-loading');startBtn.textContent='شروع بازی و تقسیم نقش‌ها'}};
  scheduleRoomLobbyPolling(room.code);
}

let mafiaPollTimer=null;
let mafiaClockTimer=null;
let mafiaServerClockOffsetMs=0;
let mafiaRefreshing=false;
function showGameScreen(data){
  stopRoomLobbyPolling();
  const roleNames={godfather:'پدرخوانده',mafia:'مافیا',doctor:'پزشک',detective:'کارآگاه',sniper:'تک‌تیرانداز',citizen:'شهروند'};
  const roleIcons={godfather:'♛',mafia:'♠',doctor:'✚',detective:'⌕',sniper:'◎',citizen:'⚑'};
  const role=data.me?.role||null, team=data.me?.team==='mafia'?'مافیا':data.me?.team==='town'?'شهروند':'در حال دریافت اطلاعات';
  const rawPhase=data.game?.phase||'night';
  const phase=rawPhase==='ended'?'finished':rawPhase;
  const phaseNames={role_reveal:'معرفی نقش',night:'شب',day:'گفت‌وگو و تحلیل روز',voting:'رأی‌گیری',ended:'پایان بازی',finished:'پایان بازی'};
  const alivePlayers=(data.players||[]).filter(p=>p.is_alive);
  const roster=(data.players||[]).map(p=>`<div class="game-roster-row">${avatarMarkup(p,'small')}<span><b>${Number(p.seat_number)}. ${escapeHtml(p.full_name||'بازیکن')}${p.is_me?' · شما':''}</b><small>${p.is_bot?'بازیکن هوشمند':p.is_host?'میزبان':'بازیکن'}</small></span><strong class="${p.is_alive?'ready':'dead'}">${p.is_alive?'زنده':'حذف‌شده'}</strong></div>`).join('');
  const mafiaInfo=data.me?.team==='mafia'?`<div class="panel" style="padding:12px;margin-top:12px"><b>هم‌تیمی‌های مافیا</b>${(data.mafia_teammates||[]).map(p=>`<p>${Number(p.seat_number)}. ${escapeHtml(p.full_name)} · ${roleNames[p.role]||'مافیا'}</p>`).join('')}</div>`:'';
  const myActions=data.my_actions||[];
  const hasActed=myActions.some(a=>Number(a.round_number)===Number(data.game?.round_number)&&a.phase===phase);
  const actionForRole=phase==='voting'?'vote':({
    godfather:'mafia_kill',mafia:'mafia_kill',doctor:'doctor_save',
    detective:'detective_check',sniper:'sniper_shoot'
  }[role]||null);
  const canAct=!!actionForRole&&!hasActed&&phase!=='finished';
  const actionLabels={vote:'رأی به این بازیکن',mafia_kill:'انتخاب برای حذف شبانه',doctor_save:'انتخاب برای نجات',detective_check:'بررسی هویت',sniper_shoot:'شلیک به این بازیکن'};
  const actionButtons=canAct?`<div class="panel" style="padding:14px;margin-top:14px"><b>${actionLabels[actionForRole]}</b><p style="font-size:12px;color:#9aa8bc">انتخاب تو محرمانه ثبت می‌شود.</p>${alivePlayers.filter(p=>!p.is_me||actionForRole==='doctor_save').map(p=>`<button class="outline-btn modal-action game-target" data-target="${escapeHtml(p.user_id)}" data-action="${actionForRole}" style="margin-top:8px">${Number(p.seat_number)} · ${escapeHtml(p.full_name)}</button>`).join('')}</div>`:'';
  const chatEvents=(data.events||[]).filter(e=>e.event_type==='chat_message').slice(-20);
  const eventHtml=(data.events||[]).filter(e=>e.event_type!=='chat_message').slice(-8).map(e=>`<p style="margin:7px 0;font-size:13px">${escapeHtml(e.message||'')}</p>`).join('');
  const chatPanel=phase==='day'&&(data.players||[]).some(p=>p.is_me&&p.is_alive)?`<section class="game-info-panel"><div class="lobby-section-title"><b>گفتگوی روز</b><small>پیام‌ها برای همه بازیکنان زنده قابل مشاهده است</small></div><div id="dayChatFeed" class="event-feed" style="max-height:220px;overflow:auto">${chatEvents.map(e=>`<p style="margin:7px 0;font-size:13px">${escapeHtml(e.message||'')}</p>`).join('')||'<p>هنوز پیامی ارسال نشده است.</p>'}</div><div style="display:flex;gap:8px;margin-top:10px"><input id="dayChatInput" maxlength="500" placeholder="پیامت را بنویس…" style="flex:1;min-width:0;border-radius:12px;padding:12px;background:#101522;color:#fff;border:1px solid #343c50"><button class="primary-btn" id="sendDayChat" type="button">ارسال</button></div></section>`:'';

  const status=phase==='finished'?(data.game?.winner==='mafia'?'مافیا پیروز شد!':'شهروندان پیروز شدند!'):(hasActed?'اقدامت ثبت شده؛ منتظر بقیه بازیکنان بمان.':phase==='day'?'زمان گفتگو و تحلیل است.':'نوبت خودت را انتخاب کن.');
  const savedSkin=data.room?.settings?.table_skin||getRoomSkin(data.room?.code||'game');
  const skinNames={classic:'عمارت کلاسیک',modern:'شهر مدرن',detective:'اتاق کارآگاهی'};
  const phaseIcon={role_reveal:'✦',night:'☾',day:'☀',voting:'⚖',finished:'♛'};
  const gameSeats=(data.players||[]).map(p=>`<div class="game-seat ${p.is_alive?'':'eliminated'}">${avatarMarkup(p)}<b>${Number(p.seat_number)} · ${escapeHtml(p.full_name||'بازیکن')}</b><small>${p.is_me?'شما':p.is_alive?'زنده':'حذف‌شده'}</small></div>`).join('');
  openModal(`<div class="game-experience" data-skin="${savedSkin}">
    <div class="game-topline"><span class="live-pill"><i></i> بازی زنده</span><span class="room-code-chip">${escapeHtml(data.room?.code||'')}</span></div>
    <div class="game-phase-heading"><div><span class="eyebrow">دور ${Number(data.game?.round_number||1)} · مرحله بازی</span><h2>${phaseNames[phase]||phase}</h2></div><div class="phase-clock" id="phaseClock" role="timer" aria-label="زمان باقی‌مانده"><svg viewBox="0 0 100 100"><circle class="clock-track" cx="50" cy="50" r="43"></circle><circle class="clock-progress" id="phaseClockArc" cx="50" cy="50" r="43"></circle></svg><strong id="phaseClockText">--:--</strong></div></div>
    <div class="immersive-table game-board" data-skin="${savedSkin}"><div class="table-ornament"></div><div class="table-center"><span class="table-center-mark">${phaseIcon[phase]||'♠'}</span><b>${skinNames[savedSkin]}</b><strong>${phaseNames[phase]||phase}</strong><small>دور ${Number(data.game?.round_number||1)}</small></div><div class="seat-orbit game-seat-orbit">${gameSeats}</div></div>
    <div class="skin-picker-block"><div class="skin-picker-title"><b>پوسته میز</b><small>ظاهر دلخواهت را انتخاب کن</small></div><div class="skin-picker">${Object.entries(skinNames).map(([key,label])=>`<button type="button" class="skin-choice ${savedSkin===key?'selected':''}" data-table-skin="${key}" ${data.room?.is_host?"":"disabled"}><span class="skin-swatch ${key}-swatch">${key==='classic'?'♛':key==='modern'?'✦':'⌕'}</span><b>${label}</b></button>`).join('')}</div></div>
    <div class="secret-role-card"><div class="role-emblem">${roleIcons[role]||'♟'}</div><div><small>نقش محرمانه تو · ${team}</small><h2>${roleNames[role]||(role?'نقش ناشناخته':'در حال دریافت نقش')}</h2><p>${escapeHtml(status)}</p></div><span class="secret-lock">◈</span></div>
    ${mafiaInfo}${actionButtons}
    <section class="game-info-panel"><div class="lobby-section-title"><b>بازیکنان</b><small>${alivePlayers.length} زنده از ${(data.players||[]).length}</small></div>${roster}</section>
    <section class="game-info-panel"><div class="lobby-section-title"><b>گزارش اتفاقات</b><small>آخرین رویدادها</small></div><div class="event-feed">${eventHtml||'<p>هنوز گزارشی ثبت نشده است.</p>'}</div></section>
    ${chatPanel}
    <button class="outline-btn modal-action" id="refreshGame">↻ به‌روزرسانی وضعیت بازی</button>
    ${data.room?.is_host?(phase==='finished'?`<button class="outline-btn modal-action" id="archiveRoom">آرشیو این اتاق</button>`:`<button class="outline-btn modal-action danger-outline" id="terminateGame">خاتمه بازی توسط میزبان</button>`):''}
  </div>`);
  $$('[data-table-skin]').forEach(btn=>btn.onclick=()=>{
    const skin=btn.dataset.tableSkin,wrap=$('.game-experience');if(!wrap)return;
    btn.disabled=true;apiPost('/api/manage_room',{code:data.room.code,action:'skin',skin}).then(()=>{saveRoomSkin(data.room.code,skin);wrap.dataset.skin=skin;$('.game-board',wrap).dataset.skin=skin;$$('.skin-choice',wrap).forEach(x=>x.classList.toggle('selected',x===btn));const center=$('.table-center b',wrap);if(center)center.textContent=skinNames[skin];notify('پوسته میز برای همه ذخیره شد')}).catch(e=>notify(e.message)).finally(()=>{btn.disabled=false});
  });
  if(mafiaClockTimer)clearInterval(mafiaClockTimer);
  const updatePhaseClock=()=>{
    const text=$('#phaseClockText'), arc=$('#phaseClockArc'); if(!text||!arc)return;
    const end=Date.parse(data.game?.phase_ends_at||'');
    if(!Number.isFinite(end)){text.textContent=phase==='finished'?'تمام':'--:--';arc.style.strokeDashoffset='0';return}
    if(phase==='finished'){
      text.textContent='پایان';
      arc.style.strokeDashoffset='270';
      return;
    }
    const remaining=Math.max(0,Math.ceil((end-(Date.now()+mafiaServerClockOffsetMs))/1000));
    const total=phase==='day'?45:phase==='voting'?45:phase==='night'?75:30;
    text.textContent=`${String(Math.floor(remaining/60)).padStart(2,'0')}:${String(remaining%60).padStart(2,'0')}`;
    arc.style.strokeDashoffset=String(270*(1-Math.min(1,remaining/total)));
  };
  updatePhaseClock(); mafiaClockTimer=setInterval(updatePhaseClock,1000);
  $$('.game-target').forEach(btn=>btn.onclick=async()=>{
    btn.disabled=true;btn.textContent='در حال ثبت…';
    try{
      await apiPost('/api/submit_action',{code:data.room.code,action:btn.dataset.action,target_user_id:btn.dataset.target});
      notify('اقدام تو محرمانه ثبت شد');
      await refreshMafiaGame(data.room.code);
    }catch(e){notify(e.message);btn.disabled=false;btn.textContent='تلاش دوباره'}
  });
  const chatInput=$('#dayChatInput'), chatSend=$('#sendDayChat');
  if(chatInput&&chatSend){
    const sendChat=async()=>{
      const message=chatInput.value.trim();
      if(!message)return;
      chatSend.disabled=true;
      try{
        await apiPost('/api/me',{action:'chat_send',code:data.room.code,message});
        chatInput.value='';
        await refreshMafiaGame(data.room.code);
      }catch(e){notify(e.message);chatSend.disabled=false}
    };
    chatSend.onclick=sendChat;
    chatInput.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendChat()}});
  }
  $('#refreshGame').onclick=()=>refreshMafiaGame(data.room.code);
  const terminateBtn=$('#terminateGame');
  if(terminateBtn) terminateBtn.onclick=async()=>{
    if(!confirm('بازی فوراً خاتمه یابد؟ نتیجه برد یا باخت ثبت نمی‌شود و سابقه بازی حفظ خواهد شد.'))return;
    terminateBtn.disabled=true;
    try{await apiPost('/api/manage_room',{code:data.room.code,action:'terminate'});notify('بازی خاتمه یافت');await refreshMafiaGame(data.room.code)}
    catch(e){notify(e.message);terminateBtn.disabled=false}
  };
  const archiveBtn=$('#archiveRoom');
  if(archiveBtn) archiveBtn.onclick=async()=>{
    if(!confirm('این اتاق از فهرست‌ها آرشیو شود؟ سابقه آن حذف نمی‌شود.'))return;
    archiveBtn.disabled=true;
    try{await apiPost('/api/manage_room',{code:data.room.code,action:'archive'});notify('اتاق آرشیو شد');closeModal();await loadPublicRooms()}
    catch(e){notify(e.message);archiveBtn.disabled=false}
  };
  if(mafiaPollTimer) clearTimeout(mafiaPollTimer);
  if(phase==='finished' && mafiaClockTimer){clearInterval(mafiaClockTimer);mafiaClockTimer=null;}
  if(phase!=='finished'){
    const phaseEnd=Date.parse(data.game?.phase_ends_at||'');
    const remainingMs=Number.isFinite(phaseEnd)?phaseEnd-(Date.now()+mafiaServerClockOffsetMs):Infinity;
    const pollDelay=remainingMs<=5000?1000:4500;
    mafiaPollTimer=setTimeout(()=>refreshMafiaGame(data.room.code),pollDelay);
  }
}
async function refreshMafiaGame(code){
  if(mafiaRefreshing)return;
  mafiaRefreshing=true;
  try{
    // Estimate server clock offset from the request midpoint; server time is authoritative.
    const requestStartedAt=Date.now();
    // Host drives bot turns and timed phase transitions; server verifies host identity.
    const current=await apiPost('/api/game_state',{code});
    if(current.server_now){
      const serverMs=Date.parse(current.server_now);
      if(Number.isFinite(serverMs)) mafiaServerClockOffsetMs=serverMs-(requestStartedAt+Date.now())/2;
    }
    // Bot turns remain host-controlled, but any authenticated room member can
    // request a deadline transition; the database RPC serializes and validates it.
    if(current.room?.is_host){
      try{await apiPost('/api/bot_turn',{code})}catch(e){/* no bots or no eligible bot action */}
    }
    if(current.game?.phase!=='finished'){
      try{await apiPost('/api/advance_game',{code})}catch(e){/* phase is not due yet */}
    }
    const freshStartedAt=Date.now();
    const fresh=await apiPost('/api/game_state',{code});
    if(fresh.server_now){
      const serverMs=Date.parse(fresh.server_now);
      if(Number.isFinite(serverMs)) mafiaServerClockOffsetMs=serverMs-(freshStartedAt+Date.now())/2;
    }
    showGameScreen(fresh);
  }catch(e){notify(e.message||'دریافت وضعیت بازی ناموفق بود')}
  finally{mafiaRefreshing=false}
}

function roomForm(kind='public'){
 const isPrivate=kind==='private';
 openModal(`<span class="eyebrow">${isPrivate?'میز اختصاصی تو':'ورود به جمع بازیکنان'}</span><h2>${isPrivate?'ساخت اتاق خصوصی':'اتاق عمومی'}</h2><p>در حال حاضر اتاق ۶ نفره رایگان فعال است. اتاق‌های پولی پس از تکمیل پرداخت امن تلگرام فعال می‌شوند.</p>
 ${isPrivate?'<div class="field"><label>نام اتاق</label><input id="roomName" value="میز دوستانه" maxlength="40"></div>':''}
 <div class="field"><label>تعداد بازیکنان</label><div class="segmented"><button class="selected" type="button">۶ نفر · رایگان</button><button type="button" disabled style="opacity:.45">۸ نفر · ۲۰★ (به‌زودی)</button></div></div>
 <div class="field"><label>نوع اتاق</label><div class="segmented"><button class="${isPrivate?'':'selected'}" id="visibilityPublic" type="button">عمومی</button><button class="${isPrivate?'selected':''}" id="visibilityPrivate" type="button">خصوصی</button></div></div>
 <button class="primary-btn modal-action" id="confirmRoom">ساخت اتاق ۶ نفره رایگان</button>
 <div class="field" style="margin-top:18px"><label>ورود با کد دعوت</label><input id="roomCodeInput" maxlength="12" autocapitalize="characters" spellcheck="false" placeholder="مثلاً MAF1234567"></div><button class="outline-btn modal-action" id="joinByCode">ورود به اتاق</button>`);
 let visibility=isPrivate?'private':'public';
 $('#visibilityPublic').onclick=()=>{visibility='public';$('#visibilityPublic').classList.add('selected');$('#visibilityPrivate').classList.remove('selected')};
 $('#visibilityPrivate').onclick=()=>{visibility='private';$('#visibilityPrivate').classList.add('selected');$('#visibilityPublic').classList.remove('selected')};
 $('#confirmRoom').onclick=async()=>{
   const btn=$('#confirmRoom');btn.disabled=true;btn.textContent='در حال ساخت…';
   try{const data=await apiPost('/api/rooms',{capacity:6,entry_fee:0,visibility,name:$('#roomName')?.value?.trim()||null});notify('اتاق ساخته شد · '+data.room.code);await refreshRoomLobby(data.room.code);loadPublicRooms()}
   catch(e){notify(e.message);btn.disabled=false;btn.textContent='ساخت اتاق ۶ نفره رایگان'}
 };
 $('#joinByCode').onclick=()=>{const code=$('#roomCodeInput').value.trim().toUpperCase();if(!code){notify('کد اتاق را وارد کن');return}joinRoom(code)};
}
$$('[data-action="public"]').forEach(b=>b.onclick=()=>roomForm('public'));$$('[data-action="private"]').forEach(b=>b.onclick=()=>roomForm('private'));
$('#quickPlay').onclick=()=>roomForm('public');
loadPublicRooms();

const roles={
 'پدرخوانده':['♛','مافیا','رهبر گروه مافیاست. در شب تصمیم نهایی تیم را هماهنگ می‌کند و در برخی سناریوها استعلام متفاوتی دارد.'],
 'مافیای ساده':['♟','مافیا','عضو تیم مافیاست و در تصمیم شبانه برای حذف هدف مشارکت می‌کند.'],
 'دکتر لکتر':['✚','مافیا','در سناریوهای پیشرفته می‌تواند یکی از اعضای تیم مافیا را نجات دهد.'],
 'پزشک':['✚','شهروند','هر شب یک بازیکن را برای نجات انتخاب می‌کند؛ محدودیت نجات تابع سناریو است.'],
 'کارآگاه':['⌕','شهروند','هر شب هویت یک بازیکن را بررسی می‌کند و نتیجه محرمانه می‌گیرد.'],
 'تک‌تیرانداز':['◎','شهروند','یک شلیک محدود دارد؛ استفاده از گلوله باید با زمان‌بندی سناریو هماهنگ باشد.'],
 'جان‌سخت':['⬡','شهروند','در بعضی سناریوها در برابر نخستین حمله مقاومت می‌کند.'],
 'شهردار':['♜','شهروند','در سناریوهای دارای رأی ویژه، رأی او وزن بیشتری دارد.'],
 'روان‌شناس':['◉','شهروند','با بررسی رفتار یا نتیجه استعلام، به شناسایی تیم مافیا کمک می‌کند.'],
 'جاسوس':['⌘','مستقل','اطلاعات محدودی از تیم‌ها به دست می‌آورد و شرایط برد ویژه دارد.'],
 'جوکر':['☻','مستقل','با رأی‌گیری و فریب شهروندان می‌تواند شرط برد مستقل داشته باشد.'],
 'فدایی':['⚔','شهروند','در صورت حذف، ممکن است طبق سناریو یک بازیکن را همراه خود ببرد.']
};
function roleBook(){
 const entries=Object.entries(roles);
 openModal(`<div class="hub-page"><span class="eyebrow">راهنمای بازی · دانشنامه نقش‌ها</span><h2>دفترچه نقش‌ها</h2><p class="hub-sub">نقش‌ها بر اساس تیم و سبک بازی دسته‌بندی شده‌اند.</p><div class="hub-role-grid">${entries.map(([name,v])=>`<button class="hub-role-card" data-hub-role="${escapeHtml(name)}"><span>${v[0]}</span><b>${escapeHtml(name)}</b><small>${v[1]}</small></button>`).join('')}</div><p class="hub-note">توجه: این دفترچه راهنمای سناریوهاست؛ همه توانایی‌های نقش‌های پیشرفته هنوز به موتور بازی متصل نشده‌اند.</p></div>`);
 $$('[data-hub-role]').forEach(b=>b.onclick=()=>{const name=b.dataset.hubRole,[icon,team,desc]=roles[name];openModal(`<div class="hub-page"><span class="eyebrow">دانشنامه نقش · ${team}</span><div class="role-detail"><div class="role-portrait">${icon}</div><div><h2>${escapeHtml(name)}</h2><p>${escapeHtml(desc)}</p></div></div><button class="outline-btn modal-action" id="backRoles">بازگشت به دفترچه</button></div>`);$('#backRoles').onclick=roleBook});
}
async function hubRequest(action){return apiPost('/api/me',{action})}
async function shopPage(){
 openModal('<div class="hub-page"><span class="eyebrow">BLACK MARKET · MAFIA PRO</span><h2>بازار سیاه</h2><p>در حال بارگذاری کالاها…</p></div>');
 try{
  const publicResponse=await fetch('/api/rooms?catalog=1&ts='+Date.now(),{cache:'no-store'});
  const publicData=await publicResponse.json().catch(()=>({}));
  if(!publicResponse.ok||!publicData.ok)throw new Error(publicData.error||'دریافت فروشگاه ناموفق بود');
  let d={items:publicData.items||[],inventory:[]}, adminData=null;
  if(currentUser){
    d=await hubRequest('shop');
  }
  const cats={mask:'نقاب',outfit:'لباس',avatar_frame:'قاب آواتار',effect:'افکت پروفایل',nameplate:'پلاک نام'};
  openModal(`<div class="hub-page"><div class="hub-heading"><div><span class="eyebrow">BLACK MARKET</span><h2>بازار سیاه</h2><p>ظاهر اختصاصی بساز؛ هیچ وسیله‌ای قدرت بازی را تغییر نمی‌دهد.</p></div><div class="hub-stars">✦ ${formatStars(currentWallet?.balance)} ★</div></div><div class="hub-tabs"><button class="selected" data-shop-tab="catalog">فروشگاه</button>${currentUser?`<button data-shop-tab="inventory">موجودی من (${(d.inventory||[]).length})</button>`:''}${currentUser?'<button data-shop-tab="admin">مدیریت فروشگاه</button>':''}</div><div id="shopContent"></div>${currentUser?'':'<p class="hub-note">برای مشاهده موجودی و استفاده از آیتم‌ها، مینی‌اپ را از داخل ربات تلگرام باز کن. فعلاً می‌توانی کاتالوگ را بدون ورود ببینی.</p>'}</div>`);
  const box=$('#shopContent');
  const renderCatalog=()=>{
   box.innerHTML=(d.items||[]).map(x=>`<article class="hub-item"><div class="hub-item-art">${x.image_url?`<img src="${escapeHtml(x.image_url)}" alt="">`:({mask:'◉',outfit:'♜',avatar_frame:'⬡',effect:'✦',nameplate:'♛'})[x.category]||'✦'}</div><div class="hub-item-info"><b>${escapeHtml(x.name)}</b><small>${cats[x.category]||'ویژه'} · ${escapeHtml(x.description||'آیتم تزئینی')}</small><strong>${formatStars(x.price_stars)} ★</strong></div><button class="hub-buy" data-buy="${escapeHtml(x.id)}">${currentUser?'جزئیات خرید':'ورود برای خرید'}</button></article>`).join('')||'<p class="hub-empty">هنوز کالایی در فروشگاه ثبت نشده است.</p>';
   $$('[data-buy]',box).forEach(b=>b.onclick=()=>notify(currentUser?'خرید Stars هنوز به پرداخت امن ربات متصل نشده؛ مبلغی کسر نمی‌شود.':'برای خرید، مینی‌اپ را از ربات تلگرام باز کن.'));
  };
  const renderInventory=()=>{
   box.innerHTML=(d.inventory||[]).map(x=>{const item=x.shop_items||{};return `<article class="hub-item"><div class="hub-item-art">${item.image_url?`<img src="${escapeHtml(item.image_url)}" alt="">`:'✦'}</div><div class="hub-item-info"><b>${escapeHtml(item.name||'آیتم')}</b><small>${cats[item.category]||'ویژه'}</small></div><button class="hub-buy" data-equip="${escapeHtml(x.id)}">${x.is_equipped?'فعال شده':'استفاده'}</button></article>`}).join('')||'<p class="hub-empty">هنوز وسیله‌ای نداری. از فروشگاه شروع کن.</p>';
   $$('[data-equip]',box).forEach(b=>b.onclick=async()=>{b.disabled=true;try{await apiPost('/api/me',{action:'equip',inventory_id:b.dataset.equip});notify('وسیله فعال شد');shopPage()}catch(e){notify(e.message);b.disabled=false}});
  };
  const renderAdmin=async()=>{
   box.innerHTML='<p class="hub-empty">در حال بررسی دسترسی مدیریت…</p>';
   if(!adminData){try{adminData=await hubRequest('admin_shop_list')}catch(e){box.innerHTML='<div class="hub-empty"><b>دسترسی مدیریت تأیید نشد</b><p>'+escapeHtml(e.message||'خطای نامشخص')+'</p><small>اگر این حساب مدیر است، شناسه تلگرام و تنظیمات محیط Preview را بررسی می‌کنیم.</small></div>';return}}
   box.innerHTML=`<div class="admin-shop-head"><b>مدیریت آیتم‌ها</b><button class="hub-buy" id="newShopItem">＋ محصول جدید</button></div><div id="adminEditor" class="admin-editor"><p class="hub-note">برای افزودن محصول جدید، دکمه بالا را بزن یا یکی از محصولات را ویرایش کن.</p></div><div class="admin-shop-list">${(adminData.items||[]).map(x=>`<article class="hub-item"><div class="hub-item-art">${x.image_url?`<img src="${escapeHtml(x.image_url)}" alt="">`:'✦'}</div><div class="hub-item-info"><b>${escapeHtml(x.name)}</b><small>${cats[x.category]||'ویژه'} · ${formatStars(x.price_stars)} ★ · ${x.is_active?'فعال':'غیرفعال'}</small></div><button class="hub-buy" data-edit-item="${escapeHtml(x.id)}">ویرایش</button><button class="hub-buy" data-toggle-item="${escapeHtml(x.id)}" data-active="${x.is_active?'1':'0'}">${x.is_active?'خاموش':'فعال'}</button></article>`).join('')||'<p class="hub-empty">محصولی ثبت نشده است.</p>'}</div><h3 class="admin-subtitle">آخرین خریدها</h3>${(adminData.purchases||[]).map(p=>`<div class="admin-purchase"><b>${escapeHtml(p.shop_items?.name||'آیتم')}</b><small>${escapeHtml(p.users?.full_name||'بازیکن')} · ${formatStars(p.amount_stars)} ★ · ${escapeHtml(p.status)}</small></div>`).join('')||'<p class="hub-empty">هنوز خریدی ثبت نشده است.</p>'}`;
   const editor=$('#adminEditor');
   const showForm=(item={})=>{
    editor.innerHTML=`<form id="shopItemForm" class="admin-item-form"><label>نام آیتم<input name="name" maxlength="60" required value="${escapeHtml(item.name||'')}" placeholder="مثلاً نقاب شب"></label><label>دسته‌بندی<select name="category"><option value="mask">نقاب</option><option value="outfit">لباس</option><option value="avatar_frame">قاب آواتار</option><option value="effect">افکت پروفایل</option><option value="nameplate">پلاک نام</option></select></label><label>توضیحات<textarea name="description" maxlength="300" rows="2" placeholder="توضیح کوتاه محصول">${escapeHtml(item.description||'')}</textarea></label><label>قیمت (ستاره)<input name="price_stars" type="number" min="1" max="10000" required value="${Number(item.price_stars||35)}"></label><label>تصویر محصول (JPG / PNG / WEBP، حداکثر ۳ مگابایت)<input name="image" type="file" accept="image/jpeg,image/png,image/webp"></label><div class="admin-image-preview">${item.image_url?`<img src="${escapeHtml(item.image_url)}" alt="پیش‌نمایش">`:'تصویری انتخاب نشده'}</div><button class="primary-btn" type="submit">${item.id?'ذخیره تغییرات':'ثبت محصول'}</button><button class="outline-btn" type="button" id="cancelShopEdit">انصراف</button></form>`;
    const form=$('#shopItemForm');form.elements.category.value=item.category||'mask';
    $('#cancelShopEdit').onclick=()=>{editor.innerHTML='<p class="hub-note">فرم بسته شد. برای افزودن محصول یا ویرایش، از دکمه‌های بالا استفاده کن.</p>'};
    form.onsubmit=async ev=>{
     ev.preventDefault();const submit=form.querySelector('[type=submit]');submit.disabled=true;submit.textContent='در حال ذخیره…';
     try{
      let imageUrl=item.image_url||null;const file=form.elements.image.files[0];
      if(file){
       if(file.size>3*1024*1024)throw new Error('حجم تصویر بیشتر از ۳ مگابایت است');
       const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('خواندن تصویر ناموفق بود'));reader.readAsDataURL(file)});
       const uploaded=await apiPost('/api/me',{action:'admin_shop_upload',image_data:dataUrl});imageUrl=uploaded.image_url;
      }
      const payload={action:item.id?'admin_shop_update':'admin_shop_create',id:item.id,name:form.elements.name.value,category:form.elements.category.value,description:form.elements.description.value,price_stars:form.elements.price_stars.value,image_url:imageUrl};
      await apiPost('/api/me',payload);notify('محصول ذخیره شد');shopPage();
     }catch(e){notify(e.message);submit.disabled=false;submit.textContent=item.id?'ذخیره تغییرات':'ثبت محصول'}
    };
   };
   $('#newShopItem').onclick=()=>showForm();
   $$('[data-edit-item]',box).forEach(b=>b.onclick=()=>showForm((adminData.items||[]).find(x=>x.id===b.dataset.editItem)||{}));
   $$('[data-toggle-item]',box).forEach(b=>b.onclick=async()=>{b.disabled=true;try{await apiPost('/api/me',{action:'admin_shop_toggle',id:b.dataset.toggleItem,is_active:b.dataset.active!=='1'});notify('وضعیت محصول تغییر کرد');shopPage()}catch(e){notify(e.message);b.disabled=false}});
  };
  const render=tab=>{if(tab==='catalog')renderCatalog();else if(tab==='inventory')renderInventory();else renderAdmin()};
  render('catalog');
  $$('[data-shop-tab]').forEach(b=>b.onclick=()=>{$$('[data-shop-tab]').forEach(x=>x.classList.toggle('selected',x===b));render(b.dataset.shopTab)});
 }catch(e){openModal(`<div class="hub-page"><h2>بازار سیاه</h2><p>${escapeHtml(e.message)}</p><button class="outline-btn modal-action" id="retryShop">تلاش دوباره</button></div>`);$('#retryShop').onclick=shopPage}
}
async function rankingPage(){
 openModal('<div class="hub-page"><span class="eyebrow">HALL OF FAME</span><h2>تالار برترین‌ها</h2><p>در حال دریافت رتبه‌بندی…</p></div>');
 try{const d=await hubRequest('ranking');const rows=d.ranking||[];openModal(`<div class="hub-page"><span class="eyebrow">HALL OF FAME</span><h2>رتبه‌بندی بازیکنان</h2><p class="hub-sub">بر اساس امتیاز تجربه ثبت‌شده</p><div class="hub-ranking">${rows.map((u,i)=>`<div class="hub-rank-row"><b class="hub-rank-num">${i+1}</b><span class="hub-rank-avatar">${u.photo_url?`<img src="${escapeHtml(u.photo_url)}" alt="">`:'♟'}</span><span class="hub-rank-name"><b>${escapeHtml(u.full_name||'بازیکن')}</b><small>سطح ${Number(u.level||1)} · ${Number(u.wins||0)} برد از ${Number(u.games_played||0)} بازی</small></span><strong>${formatStars(u.xp)} XP</strong></div>`).join('')||'<p>هنوز امتیازی ثبت نشده است.</p>'}</div></div>`)}catch(e){openModal(`<div class="hub-page"><h2>رتبه‌بندی</h2><p>${escapeHtml(e.message)}</p></div>`)}
}
async function competitionsPage(){
 openModal('<div class="hub-page"><span class="eyebrow">SEASON EVENTS</span><h2>مسابقات</h2><p>در حال بارگذاری…</p></div>');
 try{const d=await hubRequest('competitions');openModal(`<div class="hub-page"><span class="eyebrow">SEASON EVENTS</span><h2>مسابقات و رویدادها</h2>${(d.competitions||[]).map(c=>`<article class="hub-event"><b>${escapeHtml(c.title)}</b><p>${escapeHtml(c.description||'رویداد رسمی مافیا پرو')}</p><small>شروع: ${new Date(c.starts_at).toLocaleString('fa-IR')} · پایان: ${new Date(c.ends_at).toLocaleString('fa-IR')}</small><strong>${escapeHtml(c.prize_description||'جوایز طبق قوانین رویداد')}</strong></article>`).join('')||'<p class="hub-empty">در حال حاضر مسابقه فعالی ثبت نشده است.</p>'}</div>`)}catch(e){openModal(`<div class="hub-page"><h2>مسابقات</h2><p>${escapeHtml(e.message)}</p></div>`)}
}
async function createWalletInvoice(amount, button){
 if(!currentUser){notify('ابتدا از داخل ربات تلگرام وارد شو');return}
 if(!tg?.openInvoice){notify('نسخه تلگرام شما از پرداخت درون‌برنامه‌ای پشتیبانی نمی‌کند؛ تلگرام را به‌روزرسانی کن');return}
 const oldText=button?.textContent;
 if(button){button.disabled=true;button.textContent='در حال ساخت فاکتور…'}
 try{
  const data=await apiPost('/api/me',{action:'wallet_create_invoice',amount_stars:amount});
  if(!data.invoice_link)throw new Error('لینک پرداخت از سرور دریافت نشد');
  tg.openInvoice(data.invoice_link,async status=>{
   if(button){button.disabled=false;button.textContent=oldText||'پرداخت'}
   if(status==='paid'){
    notify('پرداخت انجام شد؛ در حال بررسی ثبت امن موجودی…');
    await authenticateTelegram();
    setTimeout(async()=>{await authenticateTelegram();if(modal.classList.contains('show'))playerProfilePage()},1800);
   }else if(status==='failed'){notify('پرداخت ناموفق بود؛ موجودی تغییری نکرد')}
   else if(status==='cancelled'){notify('پرداخت لغو شد؛ مبلغی کسر نشد')}
  });
 }catch(e){if(button){button.disabled=false;button.textContent=oldText||'پرداخت'}notify(e.message||'ساخت فاکتور ناموفق بود')}
}
function playerProfilePage(){
 if(!currentUser){notify('برای مشاهده پروفایل وارد تلگرام شو');return}
 openModal(`<div class="hub-page"><span class="eyebrow">PLAYER IDENTITY</span><h2>${escapeHtml(currentUser.full_name||'بازیکن')}</h2><p>${currentUser.username?'@'+escapeHtml(currentUser.username):'حساب تلگرام متصل است'}</p><div class="hub-stat-grid"><div><b>${formatStars(currentUser.wins)}</b><small>برد</small></div><div><b>${formatStars(currentUser.games_played)}</b><small>بازی</small></div><div><b>${formatStars(currentUser.xp)}</b><small>XP</small></div><div><b>${formatStars(currentUser.level)}</b><small>سطح</small></div></div><div class="hub-event"><b>کیف پول</b><h2 id="profileWalletBalance">${formatStars(currentWallet?.balance)} ★</h2><small>موجودی فقط پس از تأیید پرداخت توسط سرور افزایش پیدا می‌کند.</small><div class="wallet-topup-grid"><button class="hub-buy" data-topup="10">۱۰ ★</button><button class="hub-buy" data-topup="20">۲۰ ★</button><button class="hub-buy" data-topup="50">۵۰ ★</button><button class="hub-buy" data-topup="100">۱۰۰ ★</button></div><p class="hub-note">با انتخاب مبلغ، پنجره رسمی پرداخت تلگرام باز می‌شود. تا تأیید نهایی سرور، موجودی تغییر نمی‌کند.</p><button class="outline-btn modal-action" id="setupPaymentWebhook">اتصال امن وب‌هوک پرداخت (مدیر)</button><p id="webhookStatus" class="hub-note" role="status" aria-live="polite">برای اتصال، این دکمه را بزن.</p></div><button class="outline-btn modal-action" id="profileShop">رفتن به بازار سیاه</button></div>`);
 // Wallet top-up clicks are handled by the modal's delegated click listener.

 $('#profileShop').onclick=shopPage;
}
function gameMenu(){
 openModal(`<div class="hub-page"><span class="eyebrow">MAFIA PRO · MENU</span><h2>منوی بازی</h2><div class="hub-menu-grid"><button data-menu="rooms">♟<b>اتاق‌ها</b><small>ساخت و ورود به بازی</small></button><button data-menu="roles">▤<b>دفترچه نقش‌ها</b><small>قوانین و توانایی‌ها</small></button><button data-menu="shop">✦<b>بازار سیاه</b><small>نقاب و آیتم‌های ظاهری</small></button><button data-menu="ranking">♛<b>رتبه‌بندی</b><small>تالار برترین‌ها</small></button><button data-menu="events">🏆<b>مسابقات</b><small>رویدادهای فصل</small></button><button data-menu="profile">◉<b>پروفایل</b><small>آمار و کیف پول</small></button></div><p class="hub-note">پشتیبانی، مأموریت‌ها، جایزه روزانه و پنل مدیریت در مراحل بعدی به همین منو اضافه می‌شوند.</p></div>`);
 $$('[data-menu]').forEach(b=>b.onclick=()=>{const x=b.dataset.menu;if(x==='rooms')roomForm('public');if(x==='roles')roleBook();if(x==='shop')shopPage();if(x==='ranking')rankingPage();if(x==='events')competitionsPage();if(x==='profile')playerProfilePage()});
}
$$('[data-role]').forEach(b=>b.onclick=()=>{const [icon,team,desc]=roles[b.dataset.role];openModal(`<span class="eyebrow">دفترچه نقش‌ها · ${team}</span><div class="role-detail"><div class="role-portrait">${icon}</div><div><h2>${b.dataset.role}</h2><p>${desc}</p></div></div><button class="outline-btn modal-action" id="roleClose">بستن کارت</button>`);$('#roleClose').onclick=closeModal});
$$('[data-view]').forEach(b=>b.onclick=()=>{const view=b.dataset.view;$$('.bottom-nav button').forEach(x=>x.classList.toggle('active',x.dataset.view===view));if(view==='rooms')roomForm('public');else if(view==='roles')roleBook();else if(view==='ranking')rankingPage();else if(view==='profile')playerProfilePage();else window.scrollTo({top:0,behavior:'smooth'})});
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
$('#walletBtn').onclick=playerProfilePage;
$('#homeShop')?.addEventListener('click',shopPage);
$('#menuBtn').onclick=gameMenu;
