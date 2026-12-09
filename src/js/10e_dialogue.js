const BATCH_KEY='english-notes-dialogue-batch-v1';
const DIALOGUE_PREF_KEY='english-notes-dialogue-preferences-v1';
const AI_DIALOGUE_HISTORY_KEY='english-notes-dialogue-history-v1';
let batchActiveGroup=-1,batchActiveSegment=null;
function aiDialogueHistoryRead(){const v=aRead(AI_DIALOGUE_HISTORY_KEY,{sessions:[],favorites:[]});return {sessions:Array.isArray(v&&v.sessions)?v.sessions:[],favorites:Array.isArray(v&&v.favorites)?v.favorites:[]};}
/* 会话只存文本：最多 30 段，总计不超过 256KB（UTF-8 字节），单段不超过 64KB */
function aiDialogueTrimSessions(list){
  const out=[];let total=0;
  for(const s of (list||[])){
    if(!s||!s.id)continue;
    let json='';try{json=JSON.stringify(s);}catch(e){continue;}
    let bytes=json.length*2;try{if(typeof TextEncoder!=='undefined')bytes=(new TextEncoder().encode(json)).length;}catch(e){}
    if(bytes>64*1024)continue;
    if(out.length>=30)break;
    if(total+bytes>256*1024)break;
    out.push(s);total+=bytes;
  }
  return out;
}
function aiDialogueHistoryWrite(v){v.sessions=aiDialogueTrimSessions(v.sessions||[]);v.favorites=(v.favorites||[]).slice(0,30);try{aStore(AI_DIALOGUE_HISTORY_KEY,JSON.stringify(v));}catch(e){}}
let aiSessionDoc=null;
function aiDialogueHistoryMigrate(){
  /* 恢复自动会话记录后，启动时只裁剪到上限，不再清空 sessions */
  try{
    const raw=aRead(AI_DIALOGUE_HISTORY_KEY,null);
    if(raw&&Array.isArray(raw.sessions)&&raw.sessions.length){
      aiDialogueHistoryWrite({sessions:raw.sessions,favorites:raw.favorites||[]});
    }
  }catch(e){}
}
function aiDialogueHistoryStart(words){
  const list=Array.isArray(words)?words:[];
  aiSessionDoc={id:uid(),createdAt:Date.now(),updatedAt:Date.now(),status:'active',terms:list.map(w=>w.term),termIds:list.map(w=>w.id),scenes:[],turns:[]};
  aiState.dialogueSessionId=aiSessionDoc.id; return aiSessionDoc.id;
}
function aiDialogueHistoryScene(scene,lines,words){
  if(!aiSessionDoc) return;
  aiSessionDoc.updatedAt=Date.now();
  aiSessionDoc.scenes=aiSessionDoc.scenes||[];
  aiSessionDoc.scenes[Math.max(0,Number(aiState.sceneIndex)||0)]={title:scene&&scene.title||'情景练习',desc:scene&&scene.desc||'',wordIds:(words||[]).map(w=>w.id||w),lines:(lines||[]).map(l=>({who:l.who,en:l.en||'',cn:l.cn||'',wordId:l.wordId||'',promptCn:l.promptCn||''}))};
}
function aiDialogueHistoryTurn(data){
  if(!aiSessionDoc) return;
  aiSessionDoc.updatedAt=Date.now();
  aiSessionDoc.turns=aiSessionDoc.turns||[];
  aiSessionDoc.turns.push(Object.assign({createdAt:Date.now()},data||{}));
  const scene=aiSessionDoc.scenes&&aiSessionDoc.scenes[Number(aiState.sceneIndex)||0];
  if(scene&&Array.isArray(scene.lines)){const line=scene.lines.find(l=>l.who==='YOU'&&l.wordId===(data&&data.wordId));if(line){line.attempt=data.attempt||'';line.result=data.result||'';}}
}
function aiDialogueHistoryFinish(status){
  if(!aiSessionDoc) return;
  aiSessionDoc.status=status||'completed';
  aiSessionDoc.updatedAt=Date.now();
  aiDialogueHistoryAutoSave();
}
/* 自动存入会话历史（只存文本），供下次「旧对话复练」；没有实际场景不存 */
function aiDialogueHistoryAutoSave(){
  if(!aiSessionDoc) return;
  const scs=(aiSessionDoc.scenes||[]).filter(Boolean);
  if(!scs.length) return;
  const v=aiDialogueHistoryRead();
  v.sessions=[aiSessionDoc].concat(v.sessions.filter(s=>s.id!==aiSessionDoc.id));
  aiDialogueHistoryWrite(v);
}
/* 按词条 ID 查找最近一次会话：返回 {session,overlap,total,exact}；无交集返回 null */
function aiFindRecentSession(ids){
  const target=(ids||[]).map(String).filter(Boolean);
  if(!target.length) return null;
  const tset=new Set(target);
  let best=null;
  for(const s of (aiDialogueHistoryRead().sessions||[])){
    const sIds=(s.termIds||[]).map(String).filter(Boolean);
    if(!sIds.length) continue;
    const overlap=sIds.filter(id=>tset.has(id)).length;
    if(!overlap) continue;
    const exact=overlap===target.length&&sIds.length===target.length;
    if(!best||(exact&&!best.exact)||(exact===best.exact&&(overlap>best.overlap||(overlap===best.overlap&&(s.updatedAt||0)>(best.session.updatedAt||0))))){
      best={session:s,overlap,total:target.length,exact};
    }
  }
  return best;
}
function aiFavoriteCurrent(){
  if(!aiSessionDoc){toast('当前还没有可收藏的对话','warn');return;}
  const v=aiDialogueHistoryRead();
  const copy=JSON.parse(JSON.stringify(Object.assign({},aiSessionDoc,{favoriteAt:Date.now()})));
  v.favorites=[copy].concat(v.favorites.filter(x=>x.id!==copy.id));
  aiDialogueHistoryWrite(v);
  aiState.dialogueFavorited=true;
  const b=$('#aiFavorite');if(b){b.textContent='已收藏';b.disabled=true;}
  toast('已收藏这段对话');
}
function aiFavListView(){
  const v=aiDialogueHistoryRead(),box=$('#aiFavoritesBody');if(!box)return;
  if(!v.favorites.length){box.innerHTML='<div class="empty-state">还没有收藏的对话。进入 AI 对话后，点“收藏对话”即可保存。</div>';return;}
  box.innerHTML=v.favorites.map((s,i)=>{
    const scs=(s.scenes||[]).filter(Boolean);
    const lines=scs.reduce((n,sc)=>n+((sc.lines||[]).length),0);
    return '<button class="fav-row" data-fav="'+i+'"><span class="fav-row-main"><span class="fav-row-title">'+esc((s.terms||[]).join(' · ')||'情景对话')+'</span><span class="fav-row-meta">'+esc(aDate(s.favoriteAt||s.createdAt))+' · '+esc(s.status==='completed'?'已完成':'练习中')+' · '+scs.length+' 个场景 '+lines+' 行</span></span><span class="fav-row-arrow">›</span></button>';
  }).join('');
  $$('#aiFavoritesBody [data-fav]').forEach(b=>b.onclick=()=>aiFavDetailView(Number(b.dataset.fav)));
}
function aiFavDetailView(idx){
  const v=aiDialogueHistoryRead(),s=v.favorites[idx],box=$('#aiFavoritesBody');if(!s||!box)return;
  const scs=(s.scenes||[]).filter(Boolean);
  box.innerHTML='<div class="fav-detail-head"><button class="btn" id="favBack">‹ 返回</button><b>'+esc((s.terms||[]).join(' · ')||'情景对话')+'</b></div>'+
    '<div class="ai-favorite-meta">'+esc(aDate(s.favoriteAt||s.createdAt))+' · '+esc(s.status==='completed'?'已完成':'练习中')+'</div>'+
    scs.map(sc=>'<div class="ai-favorite-scene"><div class="ai-favorite-scene-title">'+esc(sc.title||'情景练习')+'</div>'+
      ((sc.lines||[]).map(l=>l.who==='YOU'?'<div class="ai-favorite-line you">你说：'+esc(l.promptCn||'')+(l.attempt?' → '+esc(l.attempt):'')+'</div>':'<div class="ai-favorite-line">'+esc(l.en||'')+(l.cn?' · '+esc(l.cn):'')+'</div>').join(''))+'</div>').join('');
  const back=$('#favBack'); if(back) back.onclick=aiFavListView;
}
function aiOpenFavorites(){
  aiFavListView();
  $('#aiFavoritesModal').classList.add('show');
}
function dialoguePrefs(){const p=aRead(DIALOGUE_PREF_KEY,{});const n=Number(p&&p.threshold);return {threshold:Number.isFinite(n)?Math.max(3,Math.min(10,Math.round(n))):3};}
function dialogueThreshold(){return dialoguePrefs().threshold;}
function saveDialogueThreshold(value){const n=Math.max(3,Math.min(10,Math.round(Number(value)||3)));aStore(DIALOGUE_PREF_KEY,JSON.stringify({threshold:n}));return n;}
function batchEmpty(){return {date:aDate(Date.now()),wordIds:[],recentIds:[],segmentHistory:[],activeSegment:null,plan:null,completed:[],active:-1};}
function dialogueBatchState(){const d=aRead(BATCH_KEY,null);if(d&&d.date===aDate(Date.now())&&Array.isArray(d.wordIds))return Object.assign(batchEmpty(),d);const fresh=batchEmpty();aStore(BATCH_KEY,JSON.stringify(fresh));return fresh;}
function batchSave(d){aStore(BATCH_KEY,JSON.stringify(d));}
function batchReviewedWords(d){const ids=new Set((d||dialogueBatchState()).wordIds||[]);return state.words.filter(w=>ids.has(w.id)&&!aPending(w));}
function batchReviewRecord(id){if(!id)return;const d=dialogueBatchState();if(!d.wordIds.includes(id)){d.wordIds.push(id);d.plan=null;d.completed=[];d.active=-1;}if(!d.recentIds.includes(id))d.recentIds.push(id);batchSave(d);}
function batchRecentCount(){const d=dialogueBatchState();return Array.isArray(d.recentIds)?d.recentIds.length:0;}
function batchContinueRecent(){const d=dialogueBatchState();d.recentIds=[];d.activeSegment=null;batchSave(d);if(typeof renderFlash==='function')renderFlash();}
function batchPauseRecent(){
  const d=dialogueBatchState(),ids=(d.recentIds||[]).slice();
  if(ids.length<dialogueThreshold()){toast('至少复习 '+dialogueThreshold()+' 个词后再暂停练习','warn');return;}
  const words=ids.map(id=>state.words.find(w=>w.id===id)).filter(Boolean);
  if(words.length<dialogueThreshold()){toast('最近复习的词条已发生变化，请继续复习','warn');return;}
  d.activeSegment={ids:words.map(w=>w.id),startedAt:Date.now()};batchSave(d);batchActiveSegment=words.map(w=>w.id);openAiPackPractice(words);
}
function batchReady(d){const n=batchReviewedWords(d).length;return n>=20||(dueCount()===0&&n>=5);}
function batchFallbackPlan(words){const groups=[];for(let i=0;i<words.length;i+=5){const part=words.slice(i,i+5);groups.push({title:'情景对话 '+(groups.length+1),desc:'把这组表达自然用进同一个场景',wordIds:part.map(w=>w.id)});}return {groups};}
function batchPlanValid(plan,words){
  if(!plan||!Array.isArray(plan.groups)||!plan.groups.length)return false;
  const allowed=new Set(words.map(w=>w.id)),seen=[];
  for(const g of plan.groups){if(!g||typeof g.title!=='string'||typeof g.desc!=='string'||!Array.isArray(g.wordIds)||!g.wordIds.length||g.wordIds.length>6)return false;for(const id of g.wordIds){if(!allowed.has(id)||seen.includes(id))return false;seen.push(id);}}
  return seen.length===allowed.size&&seen.every(id=>allowed.has(id));
}
async function batchPlanToday(){
  const d=dialogueBatchState(),words=batchReviewedWords(d);
  if(words.length<5){toast('至少完成 5 个复习词后再规划情景','warn');return;}
  const fallback=()=>{d.plan=batchFallbackPlan(words);d.completed=[];d.active=-1;batchSave(d);batchRender();};
  if(!aAiReady()){fallback();toast('未配置自动 AI，已按每组 5 个词生成练习分组','warn');return;}
  const body=words.map(w=>({wordId:w.id,term:w.term,definition:(w.definition||'').split('\n')[0],example:(w.examples&&w.examples[0]&&w.examples[0].en)||''}));
  const prompt='今天已经复习了这些英语表达：'+JSON.stringify(body)+'。请按真实使用场景把它们分成若干组，每组 4—6 个，尽量每组约 5 个。每个词必须且只能出现一次，场景之间不要重复。优先按语境和用途分组，不要为了凑数制造奇怪场景。严格输出 JSON：{"groups":[{"title":"6字以内的中文场景名","desc":"20字以内说明","wordIds":["原样保留的词条ID"]}]}';
  const box=$('#aBatchBody');if(box)box.innerHTML='<div class="empty-state"><div class="spinner"></div><div>正在按真实语境分组…</div></div>';
  try{const r=await aiCall([{role:'system',content:'你是英语学习计划设计者。只输出 JSON 对象，不要 markdown，不要解释。'},{role:'user',content:prompt}],{maxTokens:900,timeout:30000});if(!batchPlanValid(r,words))throw new Error('分组结果不完整');d.plan={groups:r.groups.map(g=>({title:g.title.trim(),desc:g.desc.trim(),wordIds:g.wordIds.slice()}))};d.completed=[];d.active=-1;batchSave(d);batchRender();toast('今日情景已规划完成');}catch(e){fallback();toast('AI 分组失败，已按每组 5 个词生成备用分组','warn');}
}
function batchOpen(){const el=$('#aBatch');if(!el)return;el.classList.add('show');batchRender();}
function batchClose(){const el=$('#aBatch');if(el)el.classList.remove('show');}
function batchRender(){
  const box=$('#aBatchBody');if(!box)return;const d=dialogueBatchState(),words=batchReviewedWords(d),done=new Set(d.completed||[]);
  if(!words.length){box.innerHTML='<div class="empty-state"><b>今天还没有完成的复习词</b><div>先完成今日复习，再统一练情景对话。</div></div>';return;}
  let h='<p class="a-note">今天已复习 '+words.length+' 个表达。AI 会把它们分成每组约 5 个的场景，完成后逐词记录是否独立用出。</p>';
  if(!d.plan)h+='<button class="btn primary batch-plan-btn" id="aBatchPlan">规划今日场景</button>';
  else h+='<div class="batch-group-list">'+d.plan.groups.map((g,i)=>'<div class="batch-group '+(done.has(i)?'done':'')+'"><div class="batch-group-top"><div><b>场景 '+(i+1)+' · '+esc(g.title)+'</b><small>'+esc(g.desc)+'</small></div><span>'+((done.has(i))?'已完成':g.wordIds.length+' 个词')+'</span></div><div class="batch-word-chips">'+g.wordIds.map(id=>{const w=state.words.find(x=>x.id===id);return w?'<span>'+esc(w.term)+'</span>':'';}).join('')+'</div><button class="btn '+(done.has(i)?'':'primary')+'" data-batch-group="'+i+'">'+(done.has(i)?'再练一遍':'开始这一组')+'</button></div>').join('')+'</div>';
  box.innerHTML=h;
  const plan=$('#aBatchPlan');if(plan)plan.onclick=batchPlanToday;
  $$('[data-batch-group]').forEach(b=>b.onclick=()=>batchStartGroup(Number(b.dataset.batchGroup)));
}
function batchStartGroup(index){const d=dialogueBatchState(),g=d.plan&&d.plan.groups&&d.plan.groups[index];if(!g)return;const words=g.wordIds.map(id=>state.words.find(w=>w.id===id)).filter(Boolean);if(!words.length)return;d.active=index;batchSave(d);batchActiveGroup=index;batchClose();openAiPackPractice(words);}
function batchMarkActiveGroup(){if(batchActiveGroup<0)return;const d=dialogueBatchState();if(!d.completed.includes(batchActiveGroup))d.completed.push(batchActiveGroup);d.active=-1;batchSave(d);batchActiveGroup=-1;}
function batchMarkActiveSegment(){if(!batchActiveSegment||!batchActiveSegment.length)return;const d=dialogueBatchState();const ids=batchActiveSegment.slice();d.segmentHistory=Array.isArray(d.segmentHistory)?d.segmentHistory:[];d.segmentHistory.push({ids,completedAt:Date.now()});d.recentIds=(d.recentIds||[]).filter(id=>!ids.includes(id));d.activeSegment=null;batchSave(d);batchActiveSegment=null;}
function batchAdvanceDialogueScene(){
  const completed=aiState.completedWordIds||(aiState.completedWordIds=new Set());
  for(const turn of aiState.turnResults) completed.add(turn.wordId);
  const remaining=new Set((aiState.allTermIds||aiState.termIds).filter(id=>!completed.has(id)));
  if(!remaining.size) return false;
  let next=aiState.scenes.find(scene=>scene.wordIds?.some(id=>remaining.has(id)));
  if(!next){
    // 旧对话可能只缓存了当时练过的场景，补上仍需要作答的词。
    next=aiFallbackSceneGroups([...remaining])[0];
    aiState.scenes.push(next);
  }
  toast('当前场景完成，进入下一个场景');
  startScene(next);
  return true;
}
/* 首页 AI 对话：优先用刚复习的词，不够就回退到期可练的词 */
function todayAiDialogue(){
  const d=dialogueBatchState();
  const recent=(d.recentIds||[]).map(id=>state.words.find(w=>w.id===id)).filter(Boolean);
  if(recent.length>=dialogueThreshold()){ batchPauseRecent(); return; }
  const fb=packableWords();
  if(fb&&fb.length){ openAiPackPractice(fb); }
  else toast('还没有可练的词，先去攒几个表达','warn');
}
const PRACTICE_REGISTRY=[
  {id:'free',icon:'🧭',title:'自由练',desc:'按时间/文件夹/标签随心挑词自测，不改主线到期日',run:()=>openFreeReviewModal()},
  {id:'recall',icon:'🎬',title:'场景回想',desc:'看场景先想英文 · 练主动提取',run:()=>aStartRecall()},
  {id:'flash',icon:'🗂️',title:'英文闪卡',desc:'轻量自测记忆 · 不清全库队列',run:()=>{if(typeof firstShotCommercial==='function'&&firstShotCommercial()&&typeof openSharedReview==='function')openSharedReview('flash');else{ui.mode='flash';ui.flash=null;render();}}},
  {id:'write',icon:'✍️',title:'写作练习',desc:'用学过的表达写句 · AI 批改',run:()=>openWriteModal()},
  {id:'ai',icon:'💬',title:'AI 对话',desc:'围绕刚学表达真实开口几轮',run:()=>todayAiDialogue()},
  {id:'batch',icon:'🗓️',title:'批量情景对话',desc:'按组挑选今天想用的场景',run:()=>batchOpen()},
  {id:'words',icon:'📅',title:'按日期回看',desc:'在词库按收录日期回看表达',run:()=>aOpenWords('all')},
  {id:'favorites',icon:'⭐',title:'收藏对话',desc:'回看练过的好句子与对话',run:()=>aiOpenFavorites()},
  {id:'add',icon:'➕',title:'手动添加表达',desc:'直接记下一句新词或整句表达',run:()=>aNewWord()},
  {id:'backup',icon:'💾',title:'完整备份',desc:'随时导出或恢复全部学习数据',run:()=>aOpenBackup()},
  {id:'listen_read',icon:'🎧',title:'精听跟读',desc:'逐句精听模仿节奏（下阶段接入）',soon:true},
  {id:'cloze',icon:'🧩',title:'语境填空',desc:'在真题或对话语境中辨析用法',soon:true},
  {id:'mock_test',icon:'📝',title:'阶段小测',desc:'每隔一段做次轻量化输出检查',soon:true}
];
function renderCommercialToday(box){
  $('#paneTitle').textContent='练习';$('#btnNewNote').style.display='none';
  const examView=personaIsExam();
  const organizeN=state.words.filter(aPending).length+ocrInboxRead().length;
  const slide=ui.practiceSlide===1?1:0;
  const tracks=reviewTracksRead(),dailyDone=dailyTrackRead().ids.length;
  const dailyStatus='今日已练 '+dailyDone+' / 5';
  const addTrack=tracks.length<REVIEW_TRACK_LIMIT?
    '<button class="th-btn" type="button" id="thAddTrack">＋ 添加主题</button>':'';
  const reviewContent=tracks.length?
    '<div class="track-list">'+tracks.map((track,index)=>{
      const due=trackDueWords(track).length;
      const label=esc(track.label);
      return '<div class="track-row">'+
        '<div class="track-copy"><div><b>'+label+'</b><span class="track-type">'+REVIEW_TRACK_TYPES[track.type]+'</span></div>'+
        '<small>'+(due?'本轮可练 '+Math.min(due,5)+' 个':'本主题暂已练完 ✓')+'</small></div>'+
        '<button class="th-btn primary" type="button" data-track-start="'+index+'"'+(index===0?' id="thStart"':'')+'>练一轮</button>'+
        '<button class="track-del" type="button" data-track-del="'+esc(track.id)+'" aria-label="移除主题 '+label+'">×</button>'+
      '</div>';
    }).join('')+'</div>'+(addTrack?'<div class="th-actions">'+addTrack+'</div>':''):
    '<p class="practice-sub">'+(examView?'错题一小轮':'近期积累')+'</p>'+
    '<div class="practice-tracks"><div class="ptrack is-daily">'+
      '<div class="ptrack-head"><span>今日一小轮</span><b>'+dailyStatus+' 个</b></div>'+
      '<div class="ptrack-bar" role="progressbar" aria-label="今日一小轮" aria-valuemin="0" aria-valuemax="5" aria-valuenow="'+Math.min(dailyDone,5)+'">'+
        '<i class="ptrack-fill" style="width:'+Math.min(dailyDone*20,100)+'%"></i></div>'+
    '</div></div>'+
    '<div class="th-actions">'+
      '<button class="th-btn primary" type="button" id="thStart">'+(examView?'开始错题一小轮':'开始今日一小轮')+'</button>'+
      addTrack+
    '</div>';
  const gridHtml=PRACTICE_REGISTRY.map(item=>
    '<button class="p-card'+(item.soon?' is-soon':'')+'" type="button" data-pact="'+item.id+'">'+
      '<div class="p-card-top"><span class="p-ico" aria-hidden="true">'+item.icon+'</span>'+(item.soon?'<span class="p-soon-tag">备选·即将</span>':'')+'</div>'+
      '<div class="p-t">'+esc(item.title)+'</div>'+
      '<div class="p-d">'+esc(item.desc)+'</div>'+
    '</button>'
  ).join('');
  box.innerHTML=
    '<div class="practice-stage'+(slide===1?' is-slide-1':'')+'" id="practiceStage">'+
      '<div class="practice-track" id="practiceTrack">'+
        '<section class="practice-slide" data-pslide="0" aria-label="我的复习">'+
          firstOwnCalloutHTML()+
          (organizeN?'<button class="organize-strip" type="button" id="thOrganize">待整理 '+organizeN+' 个表达 · 点击处理 →</button>':'')+
          '<div class="today-hero practice-hero">'+
            '<div class="practice-review-head"><h3 class="th-title">我的复习</h3>'+
              (tracks.length?'<span>已开 '+tracks.length+' / '+REVIEW_TRACK_LIMIT+' · '+dailyStatus+'</span>':'')+
            '</div>'+
            reviewContent+
          '</div>'+
          '<div class="quick-free-bar">'+
            '<h3>⚡ 自由热身（不改复习进度）</h3>'+
            '<div class="quick-free-actions">'+
              '<button class="btn" type="button" data-qfree="random5">随机 5 个</button>'+
              '<button class="btn" type="button" data-qfree="7d">最近 7 天</button>'+
              '<button class="btn" type="button" data-qfree="hard">易错词</button>'+
              '<button class="btn" type="button" id="thFreeReview">更多筛选…</button>'+
            '</div>'+
          '</div>'+
          '<button class="practice-peek" id="practicePeekBtn" type="button">'+
            '<span class="pp-dots"><i></i><b></b></span>'+
            '<span>想换种练法？左滑或点我看「练别的」 →</span>'+
          '</button>'+
        '</section>'+
        '<section class="practice-slide" data-pslide="1" aria-label="练别的">'+
          '<div class="practice-slide-head">'+
            '<button class="mini-btn" id="practiceBackBtn" type="button">← 回到今日一小轮</button>'+
            '<span class="practice-slide-title">练别的</span>'+
          '</div>'+
          '<div class="p-grid">'+gridHtml+'</div>'+
        '</section>'+
      '</div>'+
    '</div>';
  bindFirstOwnStart();
  if(!tracks.length)$('#thStart').onclick=()=>{
    if(firstReviewStart())return;
    ui.mode='flash';ui.flash=null;render();
  };
  $$('[data-track-start]',box).forEach(button=>button.onclick=()=>{
    if(button.id==='thStart'&&firstReviewStart())return;
    startTrackReview(tracks[Number(button.dataset.trackStart)]);
  });
  $$('[data-track-del]',box).forEach(button=>button.onclick=()=>{
    if(reviewTracksRemove(button.dataset.trackDel))render();
  });
  const add=$('#thAddTrack'); if(add)add.onclick=openTrackCreateModal;
  $('#thFreeReview').onclick=openFreeReviewModal;
  const organize=$('#thOrganize'); if(organize)organize.onclick=commercialOpenOrganize;
  $$('[data-qfree]',box).forEach(button=>button.onclick=()=>startQuickFreeReview(button.dataset.qfree));
  const setSlide=idx=>{
    ui.practiceSlide=idx===1?1:0;
    const st=$('#practiceStage');
    if(st)st.classList.toggle('is-slide-1',ui.practiceSlide===1);
  };
  const peek=$('#practicePeekBtn'); if(peek) peek.onclick=()=>setSlide(1);
  const back=$('#practiceBackBtn'); if(back) back.onclick=()=>setSlide(0);
  const stage=$('#practiceStage');
  if(stage){
    let sx=0,sy=0,tracking=false;
    stage.addEventListener('touchstart',e=>{
      if(e.touches.length!==1)return;
      sx=e.touches[0].clientX;sy=e.touches[0].clientY;tracking=true;
    },{passive:true});
    stage.addEventListener('touchend',e=>{
      if(!tracking)return;tracking=false;
      const t=e.changedTouches&&e.changedTouches[0];if(!t)return;
      const dx=t.clientX-sx,dy=t.clientY-sy;
      if(Math.abs(dx)<48||Math.abs(dx)<Math.abs(dy)*1.3)return;
      if(dx<0&&ui.practiceSlide===0)setSlide(1);
      else if(dx>0&&ui.practiceSlide===1)setSlide(0);
    },{passive:true});
  }
  box.querySelectorAll('[data-pact]').forEach(btn=>btn.onclick=()=>{
    const item=PRACTICE_REGISTRY.find(x=>x.id===btn.dataset.pact);
    if(!item)return;
    if(item.soon){toast('「'+item.title+'」已预留入口，后续版本接入');return;}
    item.run();
  });
}
renderToday=function(){
  if(isCommercialProduct()){ renderCommercialToday($('#noteList')); return; }
  $('#paneTitle').textContent='今日';$('#btnNewNote').style.display='none';
  const examView=personaIsExam();
  const pending=state.words.filter(aPending),due=dueList(),weak=aWeakWords(),box=$('#noteList');
  const quote=todayDailyQuote(),encouragement=todayEncouragement(pending.length,due.length,weak.length);
  const batch=dialogueBatchState(),reviewed=batchReviewedWords(batch).length,batchEntry=(batchReady(batch)||batch.plan)?'<div class="a-batch-entry"><div><b>今日批量情景对话</b><small>已完成复习 '+reviewed+' 个表达 · 每组约 5 个</small></div><button class="btn primary" id="aBatchOpen">'+(batch.plan?'继续场景练习':'规划今日场景')+'</button></div>':'';
  const inboxN=ocrInboxRead().length;
  const organizeN=pending.length+inboxN;
  const todayHero=
    '<div class="today-hero">'+
      '<div class="th-title">'+(examView?'今日错题':'今日任务')+'</div>'+
      '<div class="th-nums">'+
        '<div class="th-num"><b>'+due.length+'</b><span>'+(examView?'待重做':'待复习')+'</span></div>'+
        '<div class="th-num'+(organizeN?' hot':'')+'"><b>'+organizeN+'</b><span>待整理</span></div>'+
      '</div>'+
      '<div class="th-actions">'+
        '<button class="th-btn primary" type="button" id="thStart">'+(examView?'开始错题重做':'开始今日复习')+'</button>'+
        (organizeN?'<button class="th-btn" type="button" id="thOrganize">去整理</button>':'')+
      '</div>'+
    '</div>';
  const isCommercial=!!(window.APP_CONFIG&&window.APP_CONFIG.product==='commercial');
  box.innerHTML=
    (firstOwnOffered()?'<div class="a-callout"><button class="btn primary" type="button" id="firstOwnStart">'+(firstOwnDraft&&!firstOwnDraft.review?'继续写一句':'用我的截图')+'</button></div>':'')+
    todayHero+
    '<section class="daily-quote" aria-label="每日一句"><div class="daily-quote-kicker">每日一句</div><p class="daily-quote-en">'+esc(quote.en)+'</p><p class="daily-quote-cn">'+esc(quote.cn)+'</p><p class="daily-quote-foot">'+esc(encouragement)+'</p></section>'+
    '<div class="home-quick">'+
      '<button class="home-quick-item" data-hq="recall" type="button"><span class="hq-t">场景回想</span><span class="hq-d">'+(firstShotCommercial()?'补全英语例句 · 计入今日复习':'看场景说英文 · 先回忆')+'</span></button>'+
      '<button class="home-quick-item" data-hq="note" type="button"><span class="hq-t">笔记</span><span class="hq-d">打开笔记列表 · 新建或继续写</span></button>'+
      '<button class="home-quick-item" data-hq="flash" type="button"><span class="hq-t">'+(examView?'错题本':'英文闪卡')+'</span><span class="hq-d">'+(examView?'没掌握的题再做一遍':'到期回想练习')+'</span></button>'+
      '<button class="home-quick-item" data-hq="write" type="button"><span class="hq-t">写作练习</span><span class="hq-d">选词出题 · AI 批改</span></button>'+
      '<button class="home-quick-item primary" data-hq="ai" type="button"><span class="hq-t">AI 对话</span><span class="hq-d">基于刚复习的词开口</span></button>'+
    '</div>'+
    batchEntry+
    '<div class="a-tools"><button class="btn" id="aTodayWords">按日期回看</button><button class="btn" id="aTodayWrite">每周写一段</button><button class="btn" id="aTodayFavorites">收藏对话</button><button class="btn" id="aTodayNew">手动添加</button><button class="btn" id="aTodayBackup">完整备份／迁移</button></div>'+
    '<p class="a-note">普通日参考：视频与模仿 20 分钟 → 整理 8 分钟 → 回想 5 分钟 → 输出 7 分钟。每周 2 次情景练习、1 次写作，可替换当天部分任务。无需清空全部队列。</p>'+
    (isCommercial?'':'<p class="a-note">AI：'+(aRoute()==='chatgpt'?'ChatGPT 往返模式；套餐和模型由 ChatGPT 账号决定。':'OpenAI API 模式；独立计费。')+' 新地址不会自动读取手机旧地址的数据。</p>')+
    (aRead(A_TASK_KEY,null)?'<div class="a-tools"><button class="btn" id="aResumeGpt">继续未完成的 ChatGPT 练习</button></div>':'');
  box.querySelectorAll('[data-hq]').forEach(b=>b.onclick=()=>{
    const g=b.dataset.hq;
    if(g==='recall')aStartRecall();
    else if(g==='note'){ persistEditor(); ui.mode='list'; ui.folder='all'; ui.note=null; ui.tag=null; ui.sideOpen=false; render(); }
    else if(g==='flash'){if(firstShotCommercial())openSharedReview('flash');else{ui.mode='flash';ui.flash=null;render();}}
    else if(g==='write')openWriteModal();
    else if(g==='ai')todayAiDialogue();
  });
  const own=$('#firstOwnStart');
  if(own)own.onclick=()=>firstOwnDraft&&!firstOwnDraft.review?firstOwnOpen():$('#firstOwnFile').click();
  const thStart=$('#thStart');
  if(thStart)thStart.onclick=()=>{if(firstReviewStart())return;ui.mode='flash';ui.flash=null;render();};
  const thFree=$('#thFreeReview');
  if(thFree)thFree.onclick=()=>{if(typeof openFreeReviewModal==='function')openFreeReviewModal();};
  const thOrganize=$('#thOrganize');
  if(thOrganize)thOrganize.onclick=()=>{ if(inboxN)ocrInboxShow(); else aOpenWords('pending'); };
  const go=g=>{if(g==='organize')aOpenWords('pending');if(g==='recall')aStartRecall();if(g==='flash'){ui.mode='flash';ui.flash=null;render();}};
  $$('#noteList [data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));
  $('#aTodayWords').onclick=()=>aOpenWords('all');$('#aTodayWrite').onclick=()=>openWriteModal();$('#aTodayFavorites').onclick=aiOpenFavorites;$('#aTodayNew').onclick=aNewWord;$('#aTodayBackup').onclick=aOpenBackup;
  if($('#aBatchOpen'))$('#aBatchOpen').onclick=batchOpen;
  if($('#aResumeGpt'))$('#aResumeGpt').onclick=()=>{const task=aRead(A_TASK_KEY,null);const words=state.words.filter(w=>task&&task.wordIds.includes(w.id));openAiPackPractice(words);};
};
function aWeakWords(){return state.words.filter(w=>!aPending(w)&&aMeta(w).outputDue&&aMeta(w).outputDue<=Date.now());}
