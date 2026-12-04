const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const modal=$('#modal'), content=$('#modalContent'), toast=$('#toast');let toastTimer;let lobbyPollTimer=null;let lobbyRefreshing=false;let activeLobbyCode=null;
function notify(msg){if(!toast)return;toast.textContent=msg;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),2600)}
function openModal(html){content.innerHTML=html;modal.classList.add('show');modal.setAttribute('aria-hidden','false')}
function closeModal(){modal.classList.remove('show');modal.setAttribute('aria-hidden','true');if(lobbyPollTimer)clearTimeout(lobbyPollTimer);activeLobbyCode=null}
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
  }catch(e){notify('دریافت اتاق‌ها ناموفق بود')}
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
function showRoomLobby(room,players=[]){
  activeLobbyCode=room.code||activeLobbyCode;
  if(lobbyPollTimer)clearTimeout(lobbyPollTimer);
  const capacity=Number(room.capacity||6);
  const myPlayer=players.find(p=>p.is_me);
  const readyCount=players.filter(p=>p.ready).length;
  const seated=Array.from({length:capacity},(_,i)=>players.find(x=>Number(x.seat_number)===i+1));
  const seatHtml=seated.map((p,i)=>{
    const seatNo=i+1;
    const state=p?(p.ready?'ready':'waiting'):'empty';
    const label=p?escapeHtml(p.full_name||'بازیکن'):'صندلی خالی';
    const meta=p?(p.is_host?'میزبان':p.ready?'آماده':'در انتظار'):'منتظر بازیکن';
    return `<div class="lobby-seat seat-${seatNo} ${state}" aria-label="صندلی ${seatNo}: ${label}"><span class="seat-number">${seatNo}</span><span class="seat-avatar">${p?escapeHtml([...(p.full_name||'م')][0]):'+'}</span><b>${label}</b><small>${meta}${p?.is_me?' · شما':''}</small></div>`;
  }).join('');
  const playerRows=seated.map((p,i)=>`<div class="lobby-player-row"><span>${i+1}. ${p?escapeHtml(p.full_name||'بازیکن'):'جای خالی'}${p?.is_host?' · میزبان':''}${p?.is_me?' · شما':''}</span><b class="${p?(p.ready?'is-ready':'is-waiting'):'is-empty'}">${p?(p.ready?'آماده':'در انتظار'):'—'}</b></div>`).join('');
  const canStart=!!myPlayer?.is_host && players.length===capacity && readyCount===capacity;
  const roomName=room.name||room.settings?.name||'میز مافیا';
  openModal(`<span class="eyebrow">لابی آنلاین · ${escapeHtml(room.code||'')}</span><h2>${escapeHtml(roomName)}</h2><div class="lobby-summary"><span>بازیکنان <b>${players.length}/${capacity}</b></span><span>آماده <b>${readyCount}/${capacity}</b></span><span class="lobby-live"><i></i> همگام‌سازی زنده</span></div>
    <div class="lobby-table" aria-label="میز و صندلی‌های اتاق"><div class="lobby-table-center"><span>MAFIA PRO</span><b>${players.length} / ${capacity}</b><small>${readyCount===capacity?'همه آماده‌اند':` ${capacity-readyCount} نفر تا شروع`}</small></div>${seatHtml}</div>
    <div class="panel lobby-roster"><div class="lobby-roster-head"><b>وضعیت بازیکنان</b><small>${players.length===capacity?'ظرفیت تکمیل':'در انتظار ورود'}</small></div>${playerRows}</div>
    <p>کد دعوت را برای دوستانت بفرست:</p><button class="outline-btn modal-action" id="copyRoomCode">کپی کد اتاق</button><button class="primary-btn modal-action" id="toggleReady" ${!myPlayer?'disabled':''}>${myPlayer?.ready?'لغو آمادگی':'آماده‌ام'}</button><button class="outline-btn modal-action" id="refreshRoom">به‌روزرسانی لابی</button>${myPlayer?.is_host && Number(room.entry_fee||0)===0?`<button class="outline-btn modal-action" id="fillBots">تکمیل ظرفیت با ربات‌های آزمایشی</button>`:''}${myPlayer?.is_host?`<button class="primary-btn modal-action" id="startGame" ${canStart?'':'disabled'}>شروع بازی و تقسیم نقش‌ها</button><button class="outline-btn modal-action" id="cancelRoom" style="border-color:#b77932;color:#e6bd70">لغو و بستن اتاق</button>`:''}<p class="lobby-footnote">شروع فقط با حضور ${capacity} بازیکن و آمادگی همه امکان‌پذیر است. وضعیت هر ۴ ثانیه به‌روزرسانی می‌شود.</p>`);
  $('#copyRoomCode').onclick=()=>{if(navigator.clipboard?.writeText)navigator.clipboard.writeText(room.code).then(()=>notify('کد اتاق کپی شد')).catch(()=>notify('کد اتاق: '+room.code));else notify('کد اتاق: '+room.code)};
  $('#refreshRoom').onclick=()=>refreshRoomLobby(room.code);
  const cancelRoomBtn=$('#cancelRoom');
  if(cancelRoomBtn) cancelRoomBtn.onclick=async()=>{
    if(!confirm('اتاق لغو شود؟ سابقه آن برای بررسی باقی می‌ماند.'))return;
    cancelRoomBtn.disabled=true;cancelRoomBtn.textContent='در حال لغو…';
    try{await apiPost('/api/manage_room',{code:room.code,action:'cancel'});notify('اتاق لغو شد');if(lobbyPollTimer)clearTimeout(lobbyPollTimer);closeModal();await loadPublicRooms()}
    catch(e){notify(e.message);cancelRoomBtn.disabled=false;cancelRoomBtn.textContent='لغو و بستن اتاق'}
  };
  const fillBotsBtn=$('#fillBots');
  if(fillBotsBtn) fillBotsBtn.onclick=async()=>{
    fillBotsBtn.disabled=true;fillBotsBtn.textContent='در حال افزودن ربات‌ها…';
    try{const data=await apiPost('/api/fill_bots',{code:room.code});notify('بازیکنان آزمایشی اضافه شدند');showRoomLobby(data.room,data.players||[])}
    catch(e){notify(e.message);fillBotsBtn.disabled=false;fillBotsBtn.textContent='تکمیل ظرفیت با ربات‌های آزمایشی'}
  };
  $('#toggleReady').onclick=async()=>{
    const btn=$('#toggleReady');btn.disabled=true;btn.classList.add('is-loading');btn.textContent='در حال ثبت…';
    try{const data=await apiPost('/api/room_ready',{code:room.code,ready:!myPlayer?.ready});notify('وضعیت آمادگی ثبت شد');showRoomLobby(data.room,data.players||[])}
    catch(e){notify(e.message);btn.disabled=false;btn.classList.remove('is-loading');btn.textContent=myPlayer?.ready?'لغو آمادگی':'آماده‌ام'}
  };
  const startBtn=$('#startGame');
  if(startBtn) startBtn.onclick=async()=>{
    if(!canStart)return;
    startBtn.disabled=true;startBtn.classList.add('is-loading');startBtn.textContent='در حال شروع بازی…';
    try{const data=await apiPost('/api/start_game',{code:room.code});if(lobbyPollTimer)clearTimeout(lobbyPollTimer);showGameScreen(data)}
    catch(e){notify(e.message);startBtn.disabled=false;startBtn.classList.remove('is-loading');startBtn.textContent='شروع بازی و تقسیم نقش‌ها'}
  };
  lobbyPollTimer=setTimeout(async()=>{
    if(!activeLobbyCode||activeLobbyCode!==room.code||!modal.classList.contains('show')||lobbyRefreshing)return;
    lobbyRefreshing=true;
    try{const data=await apiPost('/api/room_state',{code:room.code});showRoomLobby(data.room,data.players||[])}
    catch(e){notify('به‌روزرسانی لابی ناموفق بود')}
    finally{lobbyRefreshing=false}
  },4000);
}

let mafiaPollTimer=null;
let mafiaClockTimer=null;
let mafiaRefreshing=false;
function showGameScreen(data){
  const roleNames={godfather:'پدرخوانده',mafia:'مافیا',doctor:'پزشک',detective:'کارآگاه',sniper:'تک‌تیرانداز',citizen:'شهروند'};
  const roleIcons={godfather:'♛',mafia:'♠',doctor:'✚',detective:'⌕',sniper:'◎',citizen:'⚑'};
  const role=data.me?.role||'citizen', team=data.me?.team==='mafia'?'مافیا':'شهروند';
  const rawPhase=data.game?.phase||'night';
  const phase=rawPhase==='ended'?'finished':rawPhase;
  const phaseNames={role_reveal:'معرفی نقش',night:'شب',day:'گفت‌وگو و تحلیل روز',voting:'رأی‌گیری',ended:'پایان بازی',finished:'پایان بازی'};
  const alivePlayers=(data.players||[]).filter(p=>p.is_alive);
  const roster=(data.players||[]).map(p=>`<div style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid #263248"><span>${Number(p.seat_number)}. ${escapeHtml(p.full_name)}${p.is_me?' · شما':''}</span><b style="color:${p.is_alive?'#73d6a0':'#d66'}">${p.is_alive?'زنده':'حذف‌شده'}</b></div>`).join('');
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
  const eventHtml=(data.events||[]).slice(-8).map(e=>`<p style="margin:7px 0;font-size:13px">${escapeHtml(e.message||'')}</p>`).join('');
  const status=phase==='finished'?(data.game?.winner==='mafia'?'مافیا پیروز شد!':'شهروندان پیروز شدند!'):(hasActed?'اقدامت ثبت شده؛ منتظر بقیه بازیکنان بمان.':phase==='day'?'زمان گفتگو و تحلیل است.':'نوبت خودت را انتخاب کن.');
  const savedSkin=(()=>{try{return localStorage.getItem('mafiaTableSkin')||'classic'}catch(_){return 'classic'}})();
  const skinNames={classic:'کلاسیک',velvet:'مخملی',noir:'نوآر'};
  openModal(`<span class="eyebrow">بازی زنده · ${escapeHtml(data.room?.code||'')}</span>
    <div class="game-table-wrap" data-skin="${savedSkin}">
      <div class="game-table-head"><div><small>میز بازی</small><b>${skinNames[savedSkin]||'کلاسیک'}</b></div><div class="phase-clock" id="phaseClock" role="timer" aria-label="زمان باقی‌مانده"><svg viewBox="0 0 100 100"><circle class="clock-track" cx="50" cy="50" r="43"></circle><circle class="clock-progress" id="phaseClockArc" cx="50" cy="50" r="43"></circle></svg><strong id="phaseClockText">--:--</strong></div></div>
      <div class="table-skins" aria-label="انتخاب ظاهر میز">${Object.entries(skinNames).map(([key,label])=>`<button type="button" class="table-skin-btn ${savedSkin===key?'selected':''}" data-table-skin="${key}">${label}</button>`).join('')}</div>
    </div>
    <div class="role-detail"><div class="role-portrait">${roleIcons[role]||'♟'}</div><div><small style="color:#e9bd70">نقش محرمانه تو · ${team}</small><h2>${roleNames[role]||'شهروند'}</h2><p>دور ${Number(data.game?.round_number||1)} · ${phaseNames[phase]||phase}</p></div></div>
    ${mafiaInfo}
    <div class="panel" style="padding:14px;margin-top:14px"><b>وضعیت بازی</b><p>${escapeHtml(status)}</p>${phase==='finished'?`<b>${escapeHtml(data.game?.winner==='mafia'?'پیروزی مافیا':'پیروزی شهروندان')}</b>`:''}</div>
    ${actionButtons}
    <div class="panel" style="padding:14px;margin-top:14px"><b>بازیکنان</b>${roster}</div>
    <div class="panel" style="padding:14px;margin-top:14px"><b>گزارش بازی</b>${eventHtml||'<p>هنوز گزارشی ثبت نشده است.</p>'}</div>
    <button class="outline-btn modal-action" id="refreshGame">به‌روزرسانی وضعیت بازی</button>
    ${data.room?.is_host?(phase==='finished'?`<button class="outline-btn modal-action" id="archiveRoom" style="border-color:#b77932;color:#e6bd70">آرشیو این اتاق</button>`:`<button class="outline-btn modal-action" id="terminateGame" style="border-color:#b77932;color:#e6bd70">خاتمه بازی توسط میزبان</button>`):''}`);
  $$('[data-table-skin]').forEach(btn=>btn.onclick=()=>{
    const skin=btn.dataset.tableSkin;
    const wrap=$('.game-table-wrap'); if(!wrap)return;
    wrap.dataset.skin=skin;
    $$('.table-skin-btn').forEach(x=>x.classList.toggle('selected',x===btn));
    const title=wrap.querySelector('.game-table-head b'); if(title)title.textContent=skinNames[skin];
    try{localStorage.setItem('mafiaTableSkin',skin)}catch(_){}
    notify('ظاهر میز تغییر کرد');
  });
  if(mafiaClockTimer)clearInterval(mafiaClockTimer);
  const updatePhaseClock=()=>{
    const text=$('#phaseClockText'), arc=$('#phaseClockArc'); if(!text||!arc)return;
    const end=Date.parse(data.game?.phase_ends_at||'');
    if(!Number.isFinite(end)){text.textContent=phase==='finished'?'تمام':'--:--';arc.style.strokeDashoffset='0';return}
    const remaining=Math.max(0,Math.ceil((end-Date.now())/1000));
    const total=phase==='day'?45:phase==='voting'?45:phase==='night'?75:30;
    text.textContent=`${String(Math.floor(remaining/60)).padStart(2,'0')}:${String(remaining%60).padStart(2,'0')}`;
    arc.style.strokeDashoffset=String(270*(1-Math.min(1,remaining/total)));
    if(remaining===0){clearInterval(mafiaClockTimer);}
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
  if(phase!=='finished') mafiaPollTimer=setTimeout(()=>refreshMafiaGame(data.room.code),4500);
}
async function refreshMafiaGame(code){
  if(mafiaRefreshing)return;
  mafiaRefreshing=true;
  try{
    // Host drives bot turns and timed phase transitions; server verifies host identity.
    const current=await apiPost('/api/game_state',{code});
    if(current.room?.is_host){
      try{await apiPost('/api/bot_turn',{code})}catch(e){/* no bots or no eligible bot action */}
      try{await apiPost('/api/advance_game',{code})}catch(e){notify(e.message)}
    }
    const fresh=await apiPost('/api/game_state',{code});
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
$('#quickPlay').onclick=()=>roomForm('public');$$('[data-join]').forEach(b=>b.onclick=()=>roomForm('public'));
loadPublicRooms();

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
