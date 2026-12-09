const $ = (id) => document.getElementById(id);
const CLOUD_API = 'https://uebmrtsyixgiauviumgj.supabase.co/functions/v1/dvn-publisher';
const CLOUD_MEDIA = 'https://uebmrtsyixgiauviumgj.supabase.co/storage/v1/object/public/dvn-publisher-media';
let adminPassword = sessionStorage.getItem('dvnPublisherAdminPassword') || '';
function cloudMediaUrl(path) { return `${CLOUD_MEDIA}/${String(path || '').split('/').map(encodeURIComponent).join('/')}`; }
async function getAdminPassword() {
  if (adminPassword) return adminPassword;
  const value = prompt('Пароль панели DV Navigator Publisher');
  if (!value) throw new Error('Введи пароль панели для продолжения.');
  if (value.length < 16) throw new Error('Пароль должен содержать минимум 16 символов.');
  adminPassword = value; sessionStorage.setItem('dvnPublisherAdminPassword', value);
  return value;
}
const state = { data: null, filter: 'all', search: '', selectedDate: localDate(new Date()), monthDate: new Date(), showAll: false, editingId: null, editingPayload: null, mediaPaths: [], busy: false };

function localDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
function dateObj(iso) { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(dateString, days) { const d = dateObj(dateString); d.setDate(d.getDate() + days); return localDate(d); }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function plainText(value) { return String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim(); }
function timeZoneLabel(task) { return task.plannedTimezone === 'Europe/Moscow' ? 'МСК' : 'UTC'; }
function typeLabel(kind) { return ({photo:'Фото',animation:'Анимация',album:'Альбом',poll:'Квиз',message:'Текст',message_then_poll:'Текст + квиз'})[kind] || kind || 'Публикация'; }
function statusInfo(item) {
  if (item.payload?.releaseApproved === false || item.record?.status === 'blocked_manual_release') return {label:'HOLD', cls:'hold'};
  const status = item.record?.status || 'pending';
  if (status === 'sent') return {label:'Опубликовано', cls:'sent'};
  if (['failed','missed','partial','sending'].includes(status)) return {label:({failed:'Ошибка',missed:'Пропущено',partial:'Частично',sending:'Отправляется'})[status],cls:'error'};
  return {label:'Запланировано',cls:'pending'};
}
function shortPreview(payload) {
  if (!payload) return 'Нет пакета контента';
  if (payload.kind === 'poll') return plainText(payload.poll?.question || 'Опрос');
  return plainText(payload.caption || payload.comment?.text || '');
}
function toast(message) {
  const el = $('toast'); el.textContent = message; el.classList.remove('hidden');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.add('hidden'), 3200);
}
async function api(url, body) {
  const actions = {
    '/api/overview':'overview',
    '/api/tasks/save':'save',
    '/api/tasks/delete':'delete',
    '/api/automation/preflight':'preflight',
    '/api/automation/arm':'arm',
    '/api/automation/disarm':'disarm',
    '/api/tasks/retry':'retry',
  };
  const action = actions[url];
  if (!action) throw new Error('Неизвестная операция панели: ' + url);
  let password = await getAdminPassword();
  let response = await fetch(CLOUD_API, {
    method:'POST',
    headers:{'Content-Type':'application/json','x-publisher-admin-password':password},
    body:JSON.stringify({action,...(body || {})}),
    cache:'no-store'
  });
  let data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    adminPassword = ''; sessionStorage.removeItem('dvnPublisherAdminPassword');
    password = await getAdminPassword();
    response = await fetch(CLOUD_API, {
      method:'POST', headers:{'Content-Type':'application/json','x-publisher-admin-password':password},
      body:JSON.stringify({action,...(body || {})}), cache:'no-store'
    });
    data = await response.json().catch(() => ({}));
  }
  if (!response.ok) throw new Error(data.error || `Ошибка сервера (${response.status})`);
  return data;
}
async function uploadCloudMedia(file, path) {
  const password = await getAdminPassword();
  const form = new FormData();
  form.append('action','uploadMedia'); form.append('path',path); form.append('file',file,file.name);
  const response = await fetch(CLOUD_API,{method:'POST',headers:{'x-publisher-admin-password':password},body:form});
  const data = await response.json().catch(()=>({}));
  if (response.status === 401) { adminPassword=''; sessionStorage.removeItem('dvnPublisherAdminPassword'); throw new Error('Сессия панели истекла. Обнови страницу и введи пароль снова.'); }
  if (!response.ok) throw new Error(data.error || `Ошибка загрузки (${response.status})`);
  return data;
}
async function refresh() {
  try {
    state.data = await api('/api/overview');
    renderAll();
  } catch (error) { toast(error.message); }
}
function renderAll() {
  const data = state.data;
  if (!data) return;
  $('statTotal').textContent = data.counts.total;
  $('statPending').textContent = data.counts.pending;
  $('statSent').textContent = data.counts.sent;
  $('statHold').textContent = data.counts.hold;
  $('statFailed').textContent = data.counts.failed;
  const badge = $('automationBadge');
  badge.classList.toggle('enabled', data.settings.enabled);
  badge.innerHTML = `<span class="status-dot"></span><span>${data.settings.enabled ? 'Автопубликация включена' : 'Автопубликация выключена'}</span>`;
  renderCalendar(); renderAgenda(); renderStories(); renderLogs();
}
function renderCalendar() {
  const monthDate = state.monthDate;
  const y = monthDate.getFullYear(), m = monthDate.getMonth();
  $('monthTitle').textContent = new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric'}).format(new Date(y,m,1));
  const first = new Date(y,m,1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(y,m,1-offset);
  const filtered = state.data.tasks.filter((item) => state.filter === 'all' || item.task.language === state.filter);
  const dayMap = new Map();
  for (const item of filtered) {
    const date = item.task.date;
    if (!dayMap.has(date)) dayMap.set(date, []);
    dayMap.get(date).push(item);
  }
  let html = '';
  for (let i=0;i<42;i++) {
    const d = new Date(start); d.setDate(start.getDate()+i);
    const key = localDate(d), entries = dayMap.get(key) || [];
    const isCurrentMonth = d.getMonth() === m;
    const cls = ['calendar-cell',!isCurrentMonth?'outside':'',key===state.selectedDate?'selected':'',key===localDate(new Date())?'today':''].filter(Boolean).join(' ');
    const hasRu = entries.some(x=>x.task.language==='ru');
    const hasEn = entries.some(x=>x.task.language==='en');
    const hasHold = entries.some(x=>statusInfo(x).cls==='hold');
    html += `<button class="${cls}" data-date="${key}" aria-label="${key}, ${entries.length} задач"><span class="day-number">${d.getDate()}</span><span class="day-dots">${hasRu?'<i class="ru"></i>':''}${hasEn?'<i class="en"></i>':''}${hasHold?'<i class="hold"></i>':''}</span></button>`;
  }
  $('calendarGrid').innerHTML = html;
  $('calendarGrid').querySelectorAll('[data-date]').forEach((button) => button.addEventListener('click', () => {
    state.selectedDate = button.dataset.date; state.monthDate = dateObj(state.selectedDate); state.showAll = false; renderCalendar(); renderAgenda();
  }));
}
function renderAgenda() {
  const data = state.data;
  const date = state.selectedDate;
  $('agendaTitle').textContent = state.showAll ? 'Все публикации' : dateObj(date).toLocaleDateString('ru-RU',{day:'numeric',month:'long'});
  let items = data.tasks.filter((item) => state.showAll || item.task.date === date);
  if (state.filter !== 'all') items = items.filter((item) => item.task.language === state.filter);
  if (state.search) {
    const q = state.search.toLowerCase();
    items = items.filter((item) => `${item.task.id} ${item.task.description} ${shortPreview(item.payload)}`.toLowerCase().includes(q));
  }
  $('agendaList').innerHTML = items.map(renderTask).join('');
  $('emptyAgenda').classList.toggle('hidden', items.length !== 0);
  $('agendaList').querySelectorAll('[data-action]').forEach((button) => button.addEventListener('click', async () => {
    const item = data.tasks.find(x => x.task.id === button.dataset.id);
    if (!item) return;
    const action = button.dataset.action;
    if (action === 'edit') openEditor(item);
    if (action === 'duplicate') openEditor(item, true);
    if (action === 'delete') await deleteTask(item);
    if (action === 'comment') await copyComment(item);
  }));
}
function renderTask(item) {
  const t = item.task, p = item.payload || {}, status = statusInfo(item);
  const terminal = ['sent','sending','failed','missed','partial'].includes(item.record?.status);
  const time = t.plannedLocalTime || new Date(t.scheduledAt).toISOString().slice(11,16);
  const preview = shortPreview(p);
  const lang = t.language === 'ru' ? 'RU' : 'EN';
  const firstMedia = p.media?.[0];
  const mediaVisual = firstMedia && firstMedia.toLowerCase().endsWith('.png')
    ? `<img src="${cloudMediaUrl(firstMedia)}" alt="">`
    : firstMedia ? '<span>MP4</span>' : `<span>${p.kind==='poll'?'QZ':p.kind==='message'?'TXT':'DV'}</span>`;
  return `<article class="task-card">
    <div><div class="task-time">${escapeHtml(time)}</div><div class="task-zone">${timeZoneLabel(t)}</div></div>
    <div class="task-visual">${mediaVisual}</div>
    <div class="task-main"><div class="task-title">${escapeHtml(t.description || typeLabel(p.kind))}</div><div class="task-preview">${escapeHtml(preview)}</div><div class="task-meta"><span class="pill ${lang.toLowerCase()}">${lang}</span><span class="pill">${escapeHtml(typeLabel(p.kind))}</span><span class="pill status-${status.cls}">${escapeHtml(status.label)}</span></div></div>
    <div class="task-actions">
      ${p.kind==='album' && p.comment ? `<button class="mini-action" data-action="comment" data-id="${escapeHtml(t.id)}" title="Скопировать ручной комментарий">↗</button>`:''}
      <button class="mini-action" data-action="edit" data-id="${escapeHtml(t.id)}" title="Редактировать" ${terminal?'disabled':''}>✎</button>
      <button class="mini-action" data-action="duplicate" data-id="${escapeHtml(t.id)}" title="Создать копию">⧉</button>
      ${!terminal ? `<button class="mini-action" data-action="delete" data-id="${escapeHtml(t.id)}" title="Удалить задачу">×</button>`:''}
    </div>
  </article>`;
}
function renderStories() {
  const stories = state.data.stories || [];
  $('storyCount').textContent = `${stories.length} шт.`;
  $('storiesList').innerHTML = stories.map((story) => `<article class="story-card"><img class="story-thumb" src="${escapeHtml(story.publicUrl || cloudMediaUrl(story.file))}" alt="Telegram Story ${escapeHtml(story.id)}"><div class="story-info"><strong>${escapeHtml(story.id.replaceAll('_',' ').toUpperCase())}</strong><span>${escapeHtml(story.date)} · ${escapeHtml(story.time)} ${story.timezone==='Europe/Moscow'?'МСК':'UTC'}</span><a href="${escapeHtml(story.url)}" target="_blank" rel="noreferrer">Открыть startapp ↗</a></div></article>`).join('');
}
function renderLogs() {
  $('logList').innerHTML = (state.data.logs || []).slice().reverse().map(line => `<div class="log-line">${escapeHtml(line)}</div>`).join('') || '<div class="log-line">Журнал пока пуст.</div>';
}
function openEditor(item = null, duplicate = false) {
  state.editingId = item && !duplicate ? item.task.id : null;
  state.editingPayload = item ? structuredClone(item.payload || {}) : {};
  state.mediaPaths = item?.payload?.media ? [...item.payload.media] : [];
  const task = item?.task;
  $('editorTitle').textContent = item && !duplicate ? 'Редактировать публикацию' : duplicate ? 'Новая копия публикации' : 'Новая публикация';
  $('language').value = item?.payload?.language || item?.task?.language || 'ru';
  $('kind').value = item?.payload?.kind || 'photo';
  let date = task?.date || localDate(new Date());
  if (duplicate) date = addDays(date, 1);
  $('postDate').value = date;
  $('postTime').value = task?.plannedLocalTime || ($('language').value === 'ru' ? '12:00' : '13:00');
  $('description').value = duplicate ? `${task?.description || 'Публикация'} (копия)` : (task?.description || '');
  $('caption').value = item?.payload?.caption || '';
  $('captionAbove').checked = Boolean(item?.payload?.captionAbove);
  $('pin').checked = Boolean(item?.payload?.pin);
  $('buttonText').value = item?.payload?.button?.text || '';
  $('buttonUrl').value = item?.payload?.button?.url || '';
  $('commentText').value = item?.payload?.comment?.text || '';
  $('commentButtonText').value = item?.payload?.comment?.button?.text || item?.payload?.button?.text || '';
  $('commentButtonUrl').value = item?.payload?.comment?.button?.url || item?.payload?.button?.url || '';
  $('pollQuestion').value = item?.payload?.poll?.question || '';
  $('pollOptions').value = (item?.payload?.poll?.options || []).join('\n');
  $('pollCorrect').value = Number(item?.payload?.poll?.correctOptionId ?? 0) + 1;
  $('pollExplanation').value = item?.payload?.poll?.explanation || '';
  const hold = item?.payload?.releaseApproved === false;
  $('hold').checked = hold;
  $('holdReason').value = item?.payload?.holdReason || '';
  $('deletePostBtn').classList.toggle('hidden', !item || duplicate || ['sent','sending','failed','missed','partial'].includes(item.record?.status));
  $('formError').classList.add('hidden');
  $('mediaInput').value = '';
  renderEditorFields();
  $('editorBackdrop').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}
function closeEditor() {
  $('editorBackdrop').classList.add('hidden'); document.body.style.overflow = '';
  state.editingId = null; state.editingPayload = null; state.mediaPaths = [];
}
function renderEditorFields() {
  const kind = $('kind').value;
  if (kind !== 'album' && state.mediaPaths.length > 1) state.mediaPaths = state.mediaPaths.slice(0, 1);
  const hasMedia = ['photo','animation','album'].includes(kind);
  $('textSection').classList.toggle('hidden', kind === 'poll');
  $('mediaSection').classList.toggle('hidden', !hasMedia);
  $('buttonSection').classList.toggle('hidden', !['photo','animation','message','message_then_poll'].includes(kind));
  $('commentSection').classList.toggle('hidden', kind !== 'album');
  $('pollSection').classList.toggle('hidden', !['poll','message_then_poll'].includes(kind));
  $('captionAboveWrap').classList.toggle('hidden', !['photo','animation'].includes(kind));
  $('pinWrap').classList.toggle('hidden', !['photo','animation','album'].includes(kind));
  $('holdReasonWrap').classList.toggle('hidden', !$('hold').checked);
  $('mediaInput').accept = kind === 'animation' ? 'video/mp4' : 'image/png';
  $('mediaInput').multiple = kind === 'album';
  if (kind === 'photo' || kind === 'animation') $('mediaCounter').textContent = `${state.mediaPaths.length} / 1 файл`;
  else $('mediaCounter').textContent = `${state.mediaPaths.length} файлов`;
  $('timezoneHint').textContent = $('language').value === 'ru' ? 'Время RU: Europe/Moscow (Москва, UTC+3). В файл будет сохранено время UTC.' : 'Время EN: UTC. В файл будет сохранено время UTC.';
  const max = ['message','message_then_poll'].includes(kind) ? 4096 : 1024;
  $('captionCounter').textContent = `${plainText($('caption').value).length} / ${max}`;
  renderMediaList();
}
function renderMediaList() {
  const kind = $('kind').value;
  if (kind !== 'album' && state.mediaPaths.length > 1) state.mediaPaths = state.mediaPaths.slice(0, 1);
  $('mediaList').innerHTML = state.mediaPaths.map((file, index) => {
    const url = cloudMediaUrl(file);
    const ext = file.toLowerCase().split('.').pop();
    const thumb = ext === 'png' ? `<img src="${url}" alt="">` : `<div class="file-badge">MP4</div>`;
    return `<div class="media-item">${thumb}<span>${escapeHtml(file)}</span><button type="button" data-remove-media="${index}" title="Удалить файл">×</button></div>`;
  }).join('');
  $('mediaList').querySelectorAll('[data-remove-media]').forEach((button) => button.addEventListener('click', () => {
    state.mediaPaths.splice(Number(button.dataset.removeMedia), 1); renderEditorFields();
  }));
}
async function uploadFiles(files) {
  if (!files.length) return;
  const kind = $('kind').value;
  if (kind !== 'album' && state.mediaPaths.length + files.length > 1) { toast('Для замены сначала удали текущий файл. Фото/анимация содержит один файл.'); return; }
  if (kind === 'album' && state.mediaPaths.length + files.length > 10) { toast('В альбоме максимум 10 изображений.'); return; }
  $('savePostBtn').disabled = true;
  try {
    for (const file of files) {
      const expected = kind === 'animation' ? 'video/mp4' : 'image/png';
      if (file.type !== expected) throw new Error(kind === 'animation' ? 'Для анимации выбери MP4.' : 'Для фото и альбома выбери PNG.');
      if (file.size > 18 * 1024 * 1024) throw new Error(`${file.name}: размер больше 18 МБ.`);
      const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g,'_').replace(/\.\.+/g,'_');
      const path = `out/uploads/${Date.now()}_${crypto.randomUUID().slice(0,8)}_${safeName}`;
      const result = await uploadCloudMedia(file,path);
      state.mediaPaths.push(result.path);
    }
    renderEditorFields(); toast(`Загружено файлов: ${files.length}`);
  } catch (error) { showFormError(error.message); }
  finally { $('savePostBtn').disabled = false; $('mediaInput').value = ''; }
}
function makePayload() {
  const kind = $('kind').value;
  const language = $('language').value;
  const p = structuredClone(state.editingPayload || {});
  p.id = state.editingId || '';
  p.language = language;
  p.channelEnv = language === 'ru' ? 'RU_CHANNEL' : 'EN_CHANNEL';
  p.kind = kind;
  if (kind !== 'poll') p.caption = $('caption').value.trim(); else delete p.caption;
  if (['photo','animation','album'].includes(kind)) p.media = [...state.mediaPaths]; else delete p.media;
  if (['photo','animation'].includes(kind)) p.captionAbove = $('captionAbove').checked; else delete p.captionAbove;
  if (['photo','animation','album'].includes(kind)) p.pin = $('pin').checked; else delete p.pin;
  if (['photo','animation','message','message_then_poll'].includes(kind)) {
    const text = $('buttonText').value.trim(), url = $('buttonUrl').value.trim();
    if (text || url) p.button = {text,url}; else delete p.button;
  } else if (kind !== 'album') delete p.button;
  if (kind === 'album') {
    p.comment = {text:$('commentText').value.trim(),button:{text:$('commentButtonText').value.trim(),url:$('commentButtonUrl').value.trim()}};
  } else delete p.comment;
  if (['poll','message_then_poll'].includes(kind)) {
    p.poll = {
      question:$('pollQuestion').value.trim(),
      options:$('pollOptions').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),
      correctOptionId:Number($('pollCorrect').value)-1,
      explanation:$('pollExplanation').value.trim(),
      type:'quiz', isAnonymous:true,
    };
  } else delete p.poll;
  if ($('hold').checked) {
    p.releaseApproved = false; p.hold = true; p.holdReason = $('holdReason').value.trim() || 'Требуется ручная проверка перед отправкой.';
  } else {
    p.releaseApproved = true; delete p.hold; delete p.holdReason;
  }
  return p;
}
function showFormError(message) { $('formError').textContent = message; $('formError').classList.remove('hidden'); }
async function savePost(event) {
  event.preventDefault();
  if (state.busy) return;
  const language = $('language').value;
  const task = {id:state.editingId || '',language,date:$('postDate').value,plannedLocalTime:$('postTime').value,description:$('description').value.trim()};
  const payload = makePayload();
  if (state.editingPayload?.releaseApproved === false && payload.releaseApproved !== false) {
    const confirmed = confirm('Ты снимаешь HOLD. Планировщик сможет отправить эту публикацию в назначенное время. Подтверждаешь выпуск?');
    if (!confirmed) return;
  }
  $('formError').classList.add('hidden'); $('savePostBtn').disabled = true; state.busy = true;
  try {
    const result = await api('/api/tasks/save',{task,payload});
    closeEditor(); await refresh(); toast(result.edited ? 'Изменения сохранены.' : 'Публикация добавлена в расписание.');
  } catch (error) { showFormError(error.message); }
  finally { $('savePostBtn').disabled = false; state.busy = false; }
}
async function deleteTask(item) {
  const title = item.task.description || item.task.id;
  if (!confirm(`Удалить задачу «${title}»? Уже отправленные публикации удалить из Telegram нельзя.`)) return;
  try { await api('/api/tasks/delete',{id:item.task.id}); await refresh(); toast('Задача удалена из расписания.'); }
  catch (error) { toast(error.message); }
}
async function copyComment(item) {
  const comment = item.payload?.comment;
  if (!comment) return;
  const body = plainText(comment.text);
  const text = [body, comment.button?.text, comment.button?.url].filter(Boolean).join('\n\n');
  try { await navigator.clipboard.writeText(text); toast('Текст комментария и ссылка скопированы.'); }
  catch { toast('Не удалось скопировать. Проверь разрешение буфера обмена браузера.'); }
}
function bindEvents() {
  $('refreshBtn').addEventListener('click',refresh);
  $('automationBadge').addEventListener('click',async()=>{
    try {
      if (state.data?.settings?.enabled) {
        if (!confirm('Остановить облачную автопубликацию?')) return;
        await api('/api/automation/disarm',{}); await refresh(); toast('Облачная автопубликация остановлена.');
      } else {
        const check = await api('/api/automation/preflight',{});
        const phrase = prompt(`Проверка Telegram пройдена: ${check.bot}.

RU: ${check.channels?.[0]?.title}
EN: ${check.channels?.[1]?.title}

Для включения введи точно:
ENABLE DV NAVIGATOR CLOUD SCHEDULE`);
        if (phrase !== 'ENABLE DV NAVIGATOR CLOUD SCHEDULE') return;
        await api('/api/automation/arm',{confirmation:phrase}); await refresh(); toast('Облачная автопубликация включена.');
      }
    } catch (error) { toast(error.message); }
  });
  $('newPostBtn').addEventListener('click',()=>openEditor());
  $('closeEditor').addEventListener('click',closeEditor);
  $('cancelEditor').addEventListener('click',closeEditor);
  $('editorBackdrop').addEventListener('click',(e)=>{if(e.target===$('editorBackdrop'))closeEditor();});
  $('postForm').addEventListener('submit',savePost);
  $('kind').addEventListener('change',renderEditorFields);
  $('language').addEventListener('change',renderEditorFields);
  $('hold').addEventListener('change',renderEditorFields);
  $('caption').addEventListener('input',renderEditorFields);
  $('mediaInput').addEventListener('change',(e)=>uploadFiles([...e.target.files]));
  $('deletePostBtn').addEventListener('click',async()=>{
    const item=state.data.tasks.find(x=>x.task.id===state.editingId);
    if(item){await deleteTask(item);closeEditor();}
  });
  $('prevMonth').addEventListener('click',()=>{state.monthDate=new Date(state.monthDate.getFullYear(),state.monthDate.getMonth()-1,1);renderCalendar();});
  $('nextMonth').addEventListener('click',()=>{state.monthDate=new Date(state.monthDate.getFullYear(),state.monthDate.getMonth()+1,1);renderCalendar();});
  $('todayBtn').addEventListener('click',()=>{state.selectedDate=localDate(new Date());state.monthDate=new Date();state.showAll=false;renderCalendar();renderAgenda();});
  $('showAllBtn').addEventListener('click',()=>{state.showAll=true;renderAgenda();});
  $('languageFilter').querySelectorAll('button').forEach(button=>button.addEventListener('click',()=>{
    state.filter=button.dataset.filter; $('languageFilter').querySelectorAll('button').forEach(b=>b.classList.toggle('active',b===button)); renderCalendar();renderAgenda();
  }));
  $('searchInput').addEventListener('input',(e)=>{state.search=e.target.value.trim();state.showAll=true;renderAgenda();});
  document.addEventListener('keydown',(e)=>{if(e.key==='Escape'&&!$('editorBackdrop').classList.contains('hidden'))closeEditor();});
}

bindEvents();
refresh();
setInterval(refresh,15000);
