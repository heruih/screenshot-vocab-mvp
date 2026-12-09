/* ===== 03_editor.js · 今日复习 / 编辑器 / 大标题折叠 / 赋能词整体化 ===== */
/* ============ 今日复习（间隔重复） ============ */
/* 口语练习是否从复习页发起：完成后接回复习总结，而非停在触发前的页面 */
let aiReturnToReview=false;
function reviewQueue(mode){
  const list=mode==='free'?state.words.slice():dueList();
  list.sort((a,b)=>{
    const da=srsDue(a),db=srsDue(b);
    if(da!==db) return da-db;
    return (a.term||'').localeCompare(b.term||'');
  });
  return list;
}
const REVIEW_ROUND_KEY='english-notes:review-round-v1';
const SHARED_REVIEW_KEY='screenshot-vocab-shared-review-v1';
function writeSharedReview(f){
  return aStore(SHARED_REVIEW_KEY,JSON.stringify(f.shared));
}
function setSharedReview(shared){
  const round=shared.round;
  const active=state.words.filter(w=>!aPending(w));
  const words=new Map(active.map(w=>[w.id,w]));
  const f=setReview('due',round,nextReviewIndex(round));
  f.shared=shared;
  f.graded=round.filter(card=>(words.get(card.id)?.srs?.reps||0)>card.reps).length;
  f.flipped=!!round[f.idx]?.flipped;
  return f;
}
function sharedReviewExercise(f,card,w){
  if(card.prompt) return 'recall';
  if(card.flashSeen) return 'flash';
  const lastFlash=f.shared.evidence[w.id]?.flash;
  const recommendsRecall=lastFlash?.grade===2&&lastFlash.reps===(w.srs?.reps||0);
  const wantsRecall=f.shared.preference==='recall'||(f.shared.preference==='auto'&&recommendsRecall);
  if(wantsRecall) card.prompt=reviewCloze(w);
  card.flashSeen=!card.prompt;
  writeSharedReview(f);
  return card.prompt?'recall':'flash';
}
function selectSharedReviewExercise(f,mode){
  if(!f.shared||f.idx>=f.round.length) return;
  f.shared.preference=mode;
  const current=f.round[f.idx];
  if(!current.revealed&&!current.hinted&&!current.flipped){
    if(mode==='flash'&&current.prompt){
      current.prompt=null;
      delete current.attempt;
    }else if(mode==='recall'&&current.flashSeen){
      // The flash front already exposed this answer. Bring an unseen item forward.
      const unseen=f.round.findIndex((card,i)=>i>f.idx&&!card.flashSeen&&card.grade==null&&
        state.words.some(w=>w.id===card.id&&(w.srs?.reps||0)<=card.reps&&reviewCloze(w)));
      if(unseen>=0){
        const [next]=f.round.splice(unseen,1);
        f.round.splice(f.idx,1,next);
        f.round.push(current);
        f.ids=f.round.map(card=>card.id);
      }
    }
  }
  writeSharedReview(f);
}
function openSharedReview(mode){
  const f=resumeReview();
  selectSharedReviewExercise(f,mode);
  ui.mode='flash'; ui.note=null; ui.sideOpen=false;
  render();
}
function setReview(mode,round,idx=0){
  /* 从 round 卡片上的 grade 恢复本轮评分结果（刷新/返回续练时不丢推荐依据） */
  const results=(round||[]).filter(c=>c&&c.grade!=null).map(c=>({id:c.id,grade:c.grade}));
  ui.flash={mode,round,ids:round.map(card=>card.id),idx,flipped:false,graded:idx,total:round.length,results};
  return ui.flash;
}
function nextReviewIndex(round,start=0){
  const idx=round.findIndex((card,i)=>i>=start&&state.words.some(w=>w.id===card.id&&!aPending(w)&&(w.srs?.reps||0)<=card.reps));
  return idx<0?round.length:idx;
}
function buildReview(mode='due'){
  if(mode==='free'){
    const round=reviewQueue('free').filter(w=>!aPending(w)).slice(0,10).map(w=>({id:w.id,reps:w.srs?.reps||0}));
    return setReview('free',round);
  }
  /* 默认队列：3 个最早到期且练过的词 + 2 个从未练过的词，某类不足用另一类补齐 */
  const eligible=state.words.filter(w=>!aPending(w)&&isDue(w));
  const picked=buildReviewRound(
    eligible.map(w=>({id:w.id,reps:(w.srs&&w.srs.reps)||0,due:srsDue(w)})),
    {trained:3,fresh:2,max:5}
  );
  const round=picked.map(c=>({id:c.id,reps:c.reps}));
  if(firstShotCommercial()){
    const previous=aRead(SHARED_REVIEW_KEY,{});
    const f=setSharedReview({round,preference:'auto',evidence:previous.evidence||{}});
    writeSharedReview(f);
    return f;
  }
  aStore(REVIEW_ROUND_KEY,JSON.stringify(round));
  return setReview('due',round);
}
function resumeReview(){
  const shared=firstShotCommercial()?aRead(SHARED_REVIEW_KEY,null):null;
  const stored=shared?shared.round:aRead(REVIEW_ROUND_KEY,null);
  /* 第三阶段队列上限 5：旧版遗留的 25 词轮次(按 due 排序、新词排最前)不再恢复，交给 buildReview 重排成 3 练过 + 2 新 */
  if(Array.isArray(stored)&&stored.length<=5){
    const activeIds=new Set(state.words.filter(w=>!aPending(w)).map(w=>w.id));
    const round=stored.filter(card=>card&&Number.isInteger(card.reps)&&card.reps>=0&&activeIds.delete(card.id));
    // Reconstruct the cursor from the same saved rating that increments reps.
    // 全部评完时 idx==round.length：恢复总结页（含难词推荐），不再跳过直接开新轮。
    if(round.length){
      if(firstShotCommercial()){
        const f=setSharedReview({round,preference:shared?.preference||'auto',evidence:shared?.evidence||{}});
        if(!shared||stored.length!==round.length) writeSharedReview(f);
        return f;
      }
      const idx=nextReviewIndex(round);
      return setReview('due',round,idx);
    }
  }
  return buildReview('due');
}
function flipFlash(){
  if(!ui.flash||!ui.flash.ids.length) return;
  ui.flash.flipped=!ui.flash.flipped;
  if(ui.flash.shared){
    const card=ui.flash.round[ui.flash.idx];
    card.flipped=ui.flash.flipped;
    card.revealed=true;
    writeSharedReview(ui.flash);
  }
  renderFlash();
}
function stepFlash(d){
  if(!ui.flash) return;
  const L=ui.flash.ids.length;
  let ni=ui.flash.idx+d;
  if(ni<0) ni=0;
  if(ni>L-1) ni=L-1;
  ui.flash.idx=ni; ui.flash.flipped=false;
  renderFlash();
}
let freeReviewState={time:'all',mastery:'todo',folderId:'all',tag:'',limit:10,sort:'random'};
function freeReviewFilterWords(opts){
  const o=Object.assign({},freeReviewState,opts||{});
  const now=Date.now();
  const noteFolderMap=new Map((state.notes||[]).map(n=>[n.id,n.folderId]));
  const list=(state.words||[]).filter(w=>{
    if(!w||aPending(w)) return false;
    const ts=w.updatedAt||w.createdAt||0;
    if(o.time==='7d'&&(now-ts>7*DAY)) return false;
    if(o.time==='30d'&&(now-ts>30*DAY)) return false;
    if(o.time==='older'&&(now-ts<=30*DAY)) return false;
    if(o.mastery==='todo'&&w.mastered) return false;
    if(o.mastery==='done'&&!w.mastered) return false;
    if(o.folderId&&o.folderId!=='all'){
      const hit=Array.isArray(w.notes)&&w.notes.some(ref=>ref&&noteFolderMap.get(ref.noteId)===o.folderId);
      if(!hit) return false;
    }
    if(o.tag){
      if(!Array.isArray(w.tags)||!w.tags.includes(o.tag)) return false;
    }
    return true;
  }).slice();
  if(o.sort==='recent') list.sort((a,b)=>(b.updatedAt||b.createdAt||0)-(a.updatedAt||a.createdAt||0));
  else if(o.sort==='oldest') list.sort((a,b)=>(a.updatedAt||a.createdAt||0)-(b.updatedAt||b.createdAt||0));
  else{
    for(let i=list.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      const tmp=list[i];list[i]=list[j];list[j]=tmp;
    }
  }
  const lim=Math.max(1,Number(o.limit)||10);
  return {matched:list.length,picked:list.slice(0,lim),opts:o};
}
function startFreeReview(opts){
  freeReviewState=Object.assign({},freeReviewState,opts||{});
  const {picked,opts:o}=freeReviewFilterWords(freeReviewState);
  if(!picked.length){ toast('当前条件下没有可练的表达，换个范围试试','warn'); return false; }
  const round=picked.map(w=>({id:w.id,reps:w.srs?.reps||0}));
  const f=setReview('free',round);
  f.freeFilter={...o};
  ui.mode='flash';ui.note=null;ui.sideOpen=false;
  render();
  return true;
}
function trackWordTime(w){
  return w.createdAt||w.updatedAt||0;
}
function trackMatchWords(track){
  if(track.type==='note')return noteLinkedWords(track.refId).filter(w=>!aPending(w));
  const recent=Date.now()-7*DAY;
  return state.words.filter(w=>{
    if(aPending(w))return false;
    switch(track.type){
      case 'tag': return !!w.tags?.includes(track.refId);
      case 'time7d': return trackWordTime(w)>=recent;
      case 'hard': return w.srs?.lapses>0||w.srs?.box<=2;
      case 'due': return isDue(w);
      default: return false;
    }
  });
}
function trackDueWords(track){
  return trackMatchWords(track).filter(isDue);
}
function startTrackReview(track){
  const due=trackDueWords(track);
  if(!due.length){toast('这个主题暂时练完了，可换个主题或用下方自由热身');return;}
  const previous=aRead(SHARED_REVIEW_KEY,{});
  const dueIds=new Set(due.map(w=>w.id)),saved=previous.round;
  let shared=null;
  // A rated card can already be outside the due pool. Only check ungraded cards.
  if(Array.isArray(saved)&&saved.length&&saved.length<=5&&
      saved.every(card=>card&&Number.isInteger(card.reps)&&card.reps>=0)){
    const idx=nextReviewIndex(saved);
    const remaining=saved.slice(idx);
    if(remaining.length&&remaining.every(card=>dueIds.has(card.id)))shared=previous;
  }
  if(!shared){
    const round=buildReviewRound(due.map(w=>({id:w.id,reps:w.srs?.reps||0,due:srsDue(w)})))
      .map(({id,reps})=>({id,reps}));
    shared={round,preference:'auto',evidence:previous.evidence||{}};
    if(!writeSharedReview({shared}))return;
  }
  setSharedReview(shared).track=track;
  ui.mode='flash';ui.note=null;ui.sideOpen=false;
  render();
}
function startFreeReviewWithWords(words,label){
  const round=words.filter(w=>w&&!aPending(w)).map(w=>({id:w.id,reps:w.srs?.reps||0}));
  if(!round.length){toast('当前范围没有可练的表达','warn');return false;}
  if(ui.mode==='edit')persistEditor();
  setReview('free',round).freeLabel=label;
  ui.mode='flash';ui.note=null;ui.sideOpen=false;
  render();
  return true;
}
function startQuickFreeReview(kind){
  if(kind==='random5'){
    const {picked}=freeReviewFilterWords({time:'all',mastery:'all',folderId:'all',tag:'',limit:5,sort:'random'});
    return startFreeReviewWithWords(picked,'随机 5 个');
  }
  const recent=kind==='7d';
  const type=recent?'time7d':'hard';
  const words=trackMatchWords({type}).sort(recent?
    (a,b)=>trackWordTime(b)-trackWordTime(a):
    (a,b)=>(b.srs?.lapses||0)-(a.srs?.lapses||0)||(a.srs?.box||1)-(b.srs?.box||1)||srsDue(a)-srsDue(b));
  return startFreeReviewWithWords(words.slice(0,5),REVIEW_TRACK_TYPES[type]);
}
function gradeCurrent(g){
  const f=ui.flash;
  if(!f||!f.ids.length) return;
  if(f.mode==='sample'){if(f.flipped)firstShotOpenFlash('offer');return;}
  const w=state.words.find(x=>x.id===f.ids[f.idx]);
  if(!w) return;
  if(f.mode==='free'){
    if(f.round[f.idx]) f.round[f.idx].grade=g;
    const results=(f.results||[]).filter(r=>r&&r.id!==w.id);
    results.push({id:w.id,grade:g});
    f.results=results;
    f.graded=f.round.filter(c=>c&&c.grade!=null).length;
    if(typeof dailyTrackRecord==='function') dailyTrackRecord(w.id,true);
    let nextIdx=f.round.findIndex((card,i)=>i>f.idx&&card&&card.grade==null&&state.words.some(x=>x.id===card.id&&!aPending(x)));
    if(nextIdx<0) nextIdx=f.round.findIndex((card,i)=>i<f.idx&&card&&card.grade==null&&state.words.some(x=>x.id===card.id&&!aPending(x)));
    f.idx=nextIdx>=0?nextIdx:f.round.length;
    f.flipped=false;
    renderFlash();
    toast({0:'记为「忘了」· 不改主线到期日',1:'记为「模糊」· 不改主线到期日',2:'记为「记住了」· 不改主线到期日'}[g]);
    return;
  }
  const card=f.round[f.idx];
  if(f.shared){
    if((w.srs?.reps||0)>card.reps) return;
    if(card.prompt?(!card.revealed||(g===2&&(!card.correct||card.hinted))):!f.flipped) return;
  }
  const before={srs:w.srs&&{...w.srs},mastered:w.mastered,updatedAt:w.updatedAt};
  const s=srsGrade(w,g);
  try{ save(); }
  catch(_){ Object.assign(w,before); return; }
  if(typeof dailyTrackRecord==='function') dailyTrackRecord(w.id,false);
  if(typeof batchReviewRecord==='function')batchReviewRecord(w.id);
  /* 记录本轮评分（写回 round 并持久化，刷新/返回后续练不丢结果、不重复计入） */
  if(f.round[f.idx]) f.round[f.idx].grade=g;
  f.results=(f.results||[]); f.results.push({id:w.id,grade:g});
  if(f.shared){
    const exercise=card.prompt?'recall':'flash';
    const evidence={grade:g,reps:s.reps,at:s.last};
    if(card.prompt){ evidence.hinted=!!card.hinted; evidence.correct=!!card.correct; }
    f.shared.evidence[w.id]={...f.shared.evidence[w.id],[exercise]:evidence};
    delete card.attempt;
    writeSharedReview(f);
  }else if(f.mode==='first')firstReviewSave({round:f.round});
  else aStore(REVIEW_ROUND_KEY,JSON.stringify(f.round));
  const tip={0:'已记为「忘了」，10 分钟后再练',1:'记为「有点难」',2:'记为「记住了」'}[g]+' · '+SRS_LABEL[s.box];
  f.idx=nextReviewIndex(f.round,f.idx+1); f.flipped=!!f.round[f.idx]?.flipped; f.graded++;
  renderFlash();
  toast(tip);
}
function renderFlash(){
  $('#paneTitle').textContent=personaIsExam()?'错题重做':'今日复习';
  $('#btnNewNote').style.display='none';
  const box=$('#noteList');
  if(!state.words.length){
    box.innerHTML='<div class="empty-state">'+
      '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>'+
      '<div><b>还没有单词可复习</b><br>回到笔记，选中英文单词点「empower」存入'+(isCommercialProduct()?'词库':'表达库')+'。</div></div>';
    return;
  }
  const sum=srsSummary();
  if(!ui.flash) resumeReview();
  const f=ui.flash;
  const isFree=f.mode==='free';
  const stats='<div class="rv-stats">'+
    '<div class="rv-stat hot"><div class="n">'+sum.due+'</div><div class="l">今日到期</div></div>'+
    (f.shared?'<div class="rv-stat"><div class="n">'+f.graded+' / '+f.total+'</div><div class="l">本轮进度</div></div>':'<div class="rv-stat"><div class="n">'+sum.fresh+'</div><div class="l">没练过</div></div>')+
    (firstShotCommercial()?'':'<div class="rv-stat ok"><div class="n">'+sum.done+'</div><div class="l">已掌握</div></div>')+
  '</div>';
  const freeName=isCommercialProduct()?'自由练':'自由复习';
  const topHead=isFree&&isCommercialProduct()
    ?'<div class="free-banner">🧭 '+freeName+(f.freeLabel?' · '+esc(f.freeLabel):'')+' · 自测不改主线到期日</div>'
    :stats;
  if(!f.ids.length||f.idx>=f.ids.length){
    if(f.mode==='sample'){firstShotRenderPractice(box);return;}
    if(f.mode==='first'){firstReviewRenderSummary(box,topHead,f);return;}
    const results=f.results||[];
    const cands=rankSpeakCandidates(results);
    const excluded=new Set(f.round.filter(card=>card.speakExcluded).map(card=>card.id));
    let body;
    if(!f.graded&&!isFree){
      const nxt=state.words.filter(w=>!aPending(w)).sort((a,b)=>srsDue(a)-srsDue(b))[0];
      const nxtTxt=nxt?('下一个到期：'+esc(nxt.term)+'（'+srsNextLabel(nxt)+'）'):(f.shared?'先保存一个表达，再回来练。':'全部单词都已掌握');
      body='<div class="big">🎉</div><b>现在没有到期的单词</b><div style="font-size:13px;color:var(--text2);line-height:1.7">'+nxtTxt+'</div>';
    }else{
      body=isFree
        ?'<div class="big">🧭</div><b>本轮'+freeName+'完成 · '+f.graded+' 个词</b><div style="font-size:12.5px;color:var(--text3);margin-top:4px">自由自测未改动任何主线到期日与复习计划</div>'
        :'<div class="big">🎉</div><b>本轮复习完成 · '+f.graded+' 个词</b>';
      if(cands.length){
        body+='<div class="speak-rec">'+
          '<div class="speak-rec-title">这几个词还没拿稳，建议开口练一下</div>'+
          '<div class="speak-rec-list">'+cands.map(r=>{const ww=state.words.find(x=>x.id===r.id);return ww?'<label class="a-check speak-rec-item"><input type="checkbox" data-speak="'+esc(ww.id)+'"'+(excluded.has(r.id)?'':' checked')+'>'+esc(ww.term)+' <span class="gtag'+(r.grade===0?' forgot':' hard')+'">'+(r.grade===0?'忘了':'有点难')+'</span></label>':'';}).join('')+'</div>'+
          '<button class="btn primary" id="rvSpeakGo">开始对话</button>'+
        '</div>';
      }else{
        body+='<div style="font-size:13px;color:var(--text2);line-height:1.7">这一轮都记住了，不错。</div>';
      }
    }
    box.innerHTML=topHead+
      '<div class="flash-empty">'+body+
        '<div class="rv-actions">'+
          '<button class="btn primary" id="rvHome">结束，回首页</button>'+
          '<button class="btn" id="rvAgain">'+(isFree?'换一批自由练':'再练一轮')+'</button>'+
          (isFree?'':'<button class="btn" id="rvPickSpeak">去'+(isCommercialProduct()?'词库':'表达库')+'选词开口</button>')+
        '</div>'+
        (isFree?'':'<div style="font-size:12px;color:var(--text3)">记忆曲线：1 → 3 → 7 → 15 → 30 天</div>')+
      '</div>';
    const rh=$('#rvHome'); if(rh) rh.addEventListener('click',()=>{
      if(isFree){ ui.flash=null; }
      else if(f.shared){ f.shared.round=null; writeSharedReview(f); }
      else{ try{ localStorage.removeItem(REVIEW_ROUND_KEY); }catch(_){} }
      ui.mode='today'; ui.sideOpen=false; render();
    });
    const ra=$('#rvAgain'); if(ra) ra.addEventListener('click',()=>{
      if(isFree){ if(typeof openFreeReviewModal==='function') openFreeReviewModal(); else{ buildReview('free'); renderFlash(); } }
      else if(f.track)startTrackReview(f.track);
      else{ buildReview('due'); renderFlash(); }
    });
    const rp=$('#rvPickSpeak'); if(rp) rp.addEventListener('click',()=>{ ui.mode='words'; ui.selMode=true; ui.sel=[]; ui.wordFilter='all'; render(); });
    $$('[data-speak]').forEach(input=>input.addEventListener('change',()=>{
      const card=f.round.find(item=>item.id===input.dataset.speak);
      if(!card) return;
      card.speakExcluded=!input.checked;
      if(f.shared) writeSharedReview(f);
      else if(!isFree||!isCommercialProduct())aStore(REVIEW_ROUND_KEY,JSON.stringify(f.round));
    }));
    const rg=$('#rvSpeakGo'); if(rg) rg.addEventListener('click',()=>{
      const ids=$$('[data-speak]:checked').map(el=>el.dataset.speak);
      const words=ids.map(id=>state.words.find(w=>w.id===id)).filter(Boolean);
      if(!words.length){ toast('先勾选要练的词','warn'); return; }
      openAiPackPractice(words);
      aiReturnToReview=$('#aiModal').classList.contains('show');
    });
    return;
  }
  const w=state.words.find(x=>x.id===f.ids[f.idx]);
  if(!w){ f.idx=f.ids.length; renderFlash(); return; }
  const total=f.ids.length;
  const pos=f.idx+1;
  const pct=Math.round((f.graded/total)*100);
  const sharedCard=f.shared&&f.round[f.idx];
  const exercise=sharedCard?sharedReviewExercise(f,sharedCard,w):'flash';
  const modes=sharedCard?sharedReviewModes(f,w,exercise):'';
  if(exercise==='recall'){
    renderSharedRecall(box,stats,modes,pct,f,sharedCard,w);
    return;
  }
  /* 保留原始序号：标亮的存储键是（词, 例句序号, 原文快照），过滤后序号会错位就查不到 */
  const indexedExamples=(w.examples||[]).map((x,oi)=>({x,oi}));
  const examples=indexedExamples.filter(o=>o.x.sense!=='原文');
  const s=w.srs||{box:1,due:0};
  const origEx=indexedExamples.find(o=>o.x.sense==='原文');
  const srcN=w.notes&&w.notes[0]?(state.notes.find(x=>x.id===w.notes[0].noteId)||null):null;
  const shots=(w?shotsGet(w.term):[]).slice(0,4);
  /* 方案 A：复习卡背面只读配图缓存，绝不发起网络请求（不会卡顿、不会超时） */
  const picRec=wmImgCached(w.term);
  const picCand=(picRec&&Array.isArray(picRec.cands)&&picRec.cands.length)?picRec.cands[Math.min(picRec.idx||0,picRec.cands.length-1)]:null;
  const picUrl=picCand?(picCand.thumb||picCand.src||''):'';
  const shot0=shots.length?shots[0].dataUrl:'';
  let fbMedia='';
  if(picUrl&&shot0){
    fbMedia='<div class="fb-stack" data-fbstack>'+
      '<div class="fb-card fb-card-shot" data-fbflip><img src="'+esc(shot0)+'" alt="截图" data-fbshot="0" loading="lazy"></div>'+
      '<div class="fb-card fb-card-pic" data-fbflip><img src="'+esc(picUrl)+'" alt="配图" data-fbpic="1" loading="lazy" referrerpolicy="no-referrer"></div>'+
    '</div>';
  }else if(picUrl){
    fbMedia='<div class="fb-stack single"><div class="fb-card fb-card-pic"><img src="'+esc(picUrl)+'" alt="配图" data-fbpic="1" loading="lazy" referrerpolicy="no-referrer"></div></div>';
  }else if(shot0){
    fbMedia='<div class="fb-stack single"><div class="fb-card fb-card-shot"><img src="'+esc(shot0)+'" alt="截图" data-fbshot="0" loading="lazy"></div></div>';
  }
  const backFace=
    '<div class="flash-face flash-back">'+
      (w.phonetic?'<div class="fb-phon">'+esc(w.phonetic)+'</div>':'')+
      '<div class="fb-def">'+esc(w.definition||'（暂无释义）')+'</div>'+
      (w.collocations&&w.collocations.length?'<div class="fb-coll">'+w.collocations.map(c=>'<span class="coll-chip">'+esc(c)+'</span>').join('')+'</div>':'')+
      (origEx?'<div class="fb-orig">原句：'+qwHTML(origEx.x.en,w.term,w.term,origEx.oi)+'</div>':'')+
      fbMedia+
      (examples.length?'<div class="fb-ex">'+examples.map((o,i)=>{const x=o.x;return '<div class="fb-ex-item"><div class="fb-ex-row"><div class="e" data-fbcn="'+i+'">“'+qwHTML(x.en,w.term,w.term,o.oi)+'”</div>'+speakBtn(x.en)+'</div>'+(x.cn?'<div class="c hided"><span class="cn-real">'+esc(x.cn)+'</span><span class="cn-tip">点这一行看中文</span></div>':'')+'</div>';}).join('')+'</div>':(origEx?'<div class="fb-tagline">原文句已在上方</div>':'<div class="fb-tagline">这个词还没有例句</div>'))+
      '<div class="fb-tagline">第 '+s.box+' 箱 · '+(s.due<=Date.now()?'今天到期':srsNextLabel(w))+'</div>'+
      (srcN?'<div class="fb-src">来自笔记：'+esc(srcN.title||'')+'</div>':'')+
    '</div>';
  const dueMode=f.mode!=='free';
  const sample=f.mode==='sample';
  const causeMode=dueMode&&f.mode!=='first'&&!sample&&personaIsExam();   /* 考试派错题重做才显示错因标记 */
  const selCauses=causeMode?errorCauseGet(w.id):[];
  const reviewGuide='<div class="review-guide"><div class="review-guide-copy"><span class="review-guide-kicker">今日复习</span><b>'+(sample?'示例闪卡':f.mode==='first'?'首次复习':dueMode?'到期复习':freeName)+'</b><small>先回想，再点卡片翻开</small></div><strong>'+f.graded+' / '+total+'</strong></div>';
  box.innerHTML='<div class="rv-wrap">'+topHead+
    (f.shared?modes:reviewGuide)+
    '<div class="rv-bar"><i style="width:'+pct+'%"></i></div>'+
    '<div class="flash-wrap">'+
      '<div class="flash-progress">'+(dueMode?'待复习':freeName)+'　'+pos+' / '+total+'</div>'+
      '<div class="flash-scene"><div class="flash-card'+(f.flipped?' flipped':'')+'" id="flashCard">'+
        '<div class="flash-face flash-front"><div class="flash-term-row"><div class="flash-term">'+esc(w.term)+'</div>'+speakBtn(w.term,'','word')+
          '<button class="speak-btn follow-btn" data-wordfollow="'+esc(w.term)+'" aria-label="跟读这个单词"><svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8"/></svg></button>'+
        '</div>'+(w.followBest?'<div class="flash-best">跟读最佳 '+w.followBest+' 分</div>':'')+'<div class="flash-hint">点击卡片看释义'+(w.examples&&w.examples.length?'和例句':'')+'</div></div>'+
        backFace+
      '</div></div>'+
      (f.flipped?
        (causeMode?'<div class="cause-row">'+
          '<div class="cause-row-title">错在哪（可多选·可不填）</div>'+
          '<div class="cause-chips">'+
            ERROR_CAUSES.map(c=>'<button type="button" class="cause-chip'+(selCauses.indexOf(c.id)>=0?' active':'')+'" data-cause="'+c.id+'">'+c.label+'</button>').join('')+
          '</div>'+
        '</div>':'')+
        '<div class="grade-row">'+
          '<button class="grade-btn again" data-grade="0">忘了'+(sample?'':'<small>'+(isFree?'不改主线到期日':'10 分钟后再练')+'</small>')+'</button>'+
          '<button class="grade-btn hard" data-grade="1">'+(isFree?'模糊':'有点难')+(sample?'':'<small>'+(isFree?'不改主线到期日':'缩短间隔')+'</small>')+'</button>'+
          '<button class="grade-btn good" data-grade="2">记住了'+(sample?'':'<small>'+(isFree?'不改主线到期日':'拉长间隔')+'</small>')+'</button>'+
        '</div>':'<div class="flash-hint-row">先回想，再点卡片翻开</div>')+
      (isFree
        ?'<div class="flash-actions flash-free-nav">'+
           '<button class="btn" id="flashPrev"'+(f.idx===0?' disabled':'')+'>上一张</button>'+
           '<button class="btn" id="flashNext"'+(f.idx===total-1?' disabled':'')+'>下一张</button>'+
           '<button class="btn" id="flashRepick" type="button">换范围</button>'+
           '<button class="btn" id="reviewExit" type="button">结束</button>'+
         '</div>'
        :(sample?'':'<div class="review-exit-row"><button class="btn" id="reviewExit" type="button">结束复习，返回首页</button></div>'))+
    '</div>'+
  '</div>';
  if(f.shared) bindSharedReviewControls(f);
  const card=$('#flashCard');
  if(f.mode==='first'||sample){
    card.tabIndex=0;card.setAttribute('role','button');card.setAttribute('aria-label','翻开词卡');
    if(sample)card.addEventListener('keydown',e=>{
      if(e.target===card&&(e.key==='Enter'||e.key===' ')){e.preventDefault();flipFlash();}
    });
  }
  card.addEventListener('click',flipFlash);
  $$('#flashCard [data-wordfollow]').forEach(b=>b.addEventListener('click',e=>{
    e.stopPropagation();
    openFollow(b.getAttribute('data-wordfollow'),b.getAttribute('data-wordfollow'),'');
  }));
  $$('#flashCard [data-play]').forEach(b=>b.addEventListener('click',e=>{
    e.stopPropagation();
    if(b.getAttribute('data-play-kind')==='word') speakWord(b.getAttribute('data-play'));
    else speak(b.getAttribute('data-play'),b.getAttribute('data-play-lang')||'en-US');
  }));
  /* 叠放卡片：点下层露出边角先交换，点当前在上的主图执行原动作；左滑也可交换 */
  const fbStack=$('#flashCard [data-fbstack]');
  if(fbStack){
    let fbLastFlip=0;
    const doFlip=()=>{fbStack.classList.toggle('flipped');fbLastFlip=Date.now();};
    let sx=0,sy=0;
    fbStack.addEventListener('touchstart',e=>{const p=e.touches[0];sx=p.clientX;sy=p.clientY;},{passive:true});
    fbStack.addEventListener('touchend',e=>{
      const p=e.changedTouches[0],dx=p.clientX-sx,dy=p.clientY-sy;
      if(Math.abs(dx)<45||Math.abs(dx)<Math.abs(dy)*1.2)return;
      if(fbStack.classList.contains('single'))return;
      e.stopPropagation();doFlip();
    },{passive:true});
    fbStack.addEventListener('click',e=>{
      if(Date.now()-fbLastFlip<450)return;            /* 触摸滑动后的合成 click 忽略 */
      const shotEl=e.target.closest('[data-fbshot]');
      const picEl=e.target.closest('[data-fbpic]');
      if(!shotEl&&!picEl)return;
      e.stopPropagation();
      const isSingle=fbStack.classList.contains('single');
      const flipped=fbStack.classList.contains('flipped');
      if(shotEl){
        if(!isSingle&&!flipped){doFlip();return;}
        openShotViewerFor(w.term,0);
      }else{
        if(!isSingle&&flipped){doFlip();return;}
        openWordModal(w.term,null,null,w);
      }
    });
  }
  $$('#flashCard [data-fbcn]').forEach(el=>el.addEventListener('click',e=>{
    e.stopPropagation();            /* 别让卡片跟着翻回去 */
    const it=el.closest('.fb-ex-item');
    const c=it&&it.querySelector('.c');
    if(c) c.classList.toggle('hided');
  }));
  /* 中文那一行自己也能点开/收起 */
  $$('#flashCard .fb-ex-item .c').forEach(el=>el.addEventListener('click',e=>{
    e.stopPropagation();
    el.classList.toggle('hided');
  }));
  $$('.cause-chip').forEach(b=>b.addEventListener('click',e=>{
    e.stopPropagation();            /* 不触发卡片翻回 */
    errorCauseToggle(w.id,b.dataset.cause);
    renderFlash();
  }));
  $$('.grade-btn').forEach(b=>b.addEventListener('click',()=>gradeCurrent(Number(b.dataset.grade))));
  const rex=$('#reviewExit');if(rex)rex.addEventListener('click',()=>{ if(ui.flash&&ui.flash.mode==='free') ui.flash=null; ui.mode='today'; ui.sideOpen=false; render(); });
  const pv=$('#flashPrev'), nx=$('#flashNext'), ex=$('#flashExit'), rp=$('#flashRepick');
  if(pv) pv.addEventListener('click',()=>stepFlash(-1));
  if(nx) nx.addEventListener('click',()=>stepFlash(1));
  if(rp) rp.addEventListener('click',()=>{ if(typeof openFreeReviewModal==='function') openFreeReviewModal(); });
  if(ex) ex.addEventListener('click',()=>{ resumeReview(); renderFlash(); });
  firstReviewRenderCard(f);
}

function sharedReviewModes(f,w,exercise){
  let message='';
  if(f.shared.preference!=='auto'&&f.shared.preference!==exercise){
    message=exercise==='flash'&&!reviewCloze(w)?'这个表达暂无可用例句，先练闪卡。':f.idx+1<f.total?'这题继续完成，下一题切换。':'先完成本轮最后一题。';
  }
  return '<div class="review-mode-group" role="group" aria-label="复习方式">'+
    '<button type="button" class="btn" data-review-mode="flash" aria-pressed="'+(exercise==='flash')+'">闪卡</button>'+
    '<button type="button" class="btn" data-review-mode="recall" aria-pressed="'+(exercise==='recall')+'">场景回想</button>'+
    '</div>'+(message?'<p class="review-mode-note" role="status">'+message+'</p>':'');
}
function bindSharedReviewControls(f){
  $$('[data-review-mode]').forEach(button=>button.onclick=()=>{
    selectSharedReviewExercise(f,button.dataset.reviewMode);
    renderFlash();
  });
}
function renderSharedRecall(box,stats,modes,pct,f,card,w){
  const prompt=card.prompt;
  const meaning=(prompt.hint||w.definition||'').trim();
  const safeMeaning=meaning&&!normalizeRecallAnswer(meaning).includes(normalizeRecallAnswer(prompt.answer));
  const hint=card.hinted&&safeMeaning?'<p class="recall-meaning">'+esc(meaning)+'</p>':'';
  const sentence=esc(prompt.before)+(card.revealed?'<strong>'+esc(prompt.answer)+'</strong>':'<span class="recall-gap" aria-label="填空">____</span>')+esc(prompt.after);
  const shown=card.correct?(card.hinted?'看提示后补对了。':'补对了。'):card.attempt?.trim()?'你填的是 '+esc(card.attempt.trim())+'。':'先读一遍完整的句子。';
  const question=card.revealed?
    '<p class="recall-feedback">'+shown+'</p><div class="grade-row">'+
      '<button class="grade-btn again" data-grade="0">忘了<small>10 分钟后再练</small></button>'+
      '<button class="grade-btn hard" data-grade="1"'+(!card.attempt?.trim()&&!card.hinted?' disabled':'')+'>有点难<small>缩短间隔</small></button>'+
      '<button class="grade-btn good" data-grade="2"'+(!card.correct||card.hinted?' disabled':'')+'>记住了<small>延长间隔</small></button>'+
    '</div>':
    '<form id="reviewRecallForm"><label for="reviewRecallAttempt">补全这个英语句子</label>'+
    '<input type="text" id="reviewRecallAttempt" lang="en" maxlength="160" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" value="'+esc(card.attempt||'')+'">'+
    '<div class="recall-actions">'+
      '<button class="btn primary" type="submit"'+(!card.attempt?.trim()?' disabled':'')+'>核对</button>'+
      (safeMeaning&&!card.hinted?'<button class="btn" type="button" id="reviewRecallHint">看中文提示</button>':'')+
      '<button class="btn" type="button" id="reviewRecallReveal">看答案</button>'+
    '</div></form>';
  box.innerHTML='<div class="rv-wrap">'+stats+modes+'<div class="rv-bar"><i style="width:'+pct+'%"></i></div>'+
    '<div class="flash-wrap"><div class="recall-exercise">'+
    '<div class="flash-progress">场景回想 '+(f.idx+1)+' / '+f.total+'</div>'+
    '<p class="recall-sentence" lang="en">'+sentence+'</p>'+hint+question+
    '</div><div class="review-exit-row"><button class="btn" id="reviewExit" type="button">结束复习，返回首页</button></div></div></div>';
  bindSharedReviewControls(f);
  const form=$('#reviewRecallForm');
  if(form){
    const input=$('#reviewRecallAttempt');
    input.oninput=()=>{
      card.attempt=input.value;
      form.querySelector('button[type="submit"]').disabled=!input.value.trim();
      writeSharedReview(f);
    };
    const reveal=check=>{
      card.attempt=input.value;
      card.revealed=true;
      card.correct=check&&normalizeRecallAnswer(card.attempt)===normalizeRecallAnswer(prompt.answer);
      writeSharedReview(f);
      renderFlash();
    };
    form.onsubmit=event=>{event.preventDefault();if(input.value.trim()) reveal(true);};
    $('#reviewRecallReveal').onclick=()=>reveal(false);
    const hintButton=$('#reviewRecallHint');
    if(hintButton) hintButton.onclick=()=>{card.hinted=true;writeSharedReview(f);renderFlash();};
  }
  $$('.grade-btn').forEach(button=>button.onclick=()=>gradeCurrent(Number(button.dataset.grade)));
  $('#reviewExit').onclick=()=>{ui.mode='today';ui.sideOpen=false;render();};
}

/* ============ 编辑器 ============ */
const titleEl=$('#noteTitle'), bodyEl=$('#noteBody'), editorWrap=$('#editorWrap');
function renderEditor(){
  const n=state.notes.find(x=>x.id===ui.note);
  if(!n||ui.mode!=='edit'){ editorWrap.classList.add('hidden'); closeNoteOrganize(); const lp=$('#lookPop'); if(lp) lp.hidden=true; resetEditorBar(); return; }
  editorWrap.classList.remove('hidden');
  if(ui.lastNote!==ui.note){
    resetEditorBar();
    titleEl.innerText=(n.title==='无标题')?'':n.title;
    bodyEl.innerHTML=n.content||'';
    ui.lastNote=ui.note;
    applyFolds();
    lockWords();
    const h=$('#edHint'); if(h) h.classList.remove('out');
  }
  updatePlaceholders();
  syncEdHint();
  syncEditorBar();
  if(typeof placePill==='function') placePill();
  if(typeof updateNoteInboxBar==='function')updateNoteInboxBar();
}
function noteLinkedWords(noteId){
  return state.words.filter(w=>Array.isArray(w.notes)&&w.notes.some(x=>x&&x.noteId===noteId));
}
function closeNoteOrganize(){
  const panel=$('#noteOrganize');
  if(!panel)return;
  panel.classList.remove('show');
  panel.setAttribute('aria-hidden','true');
}
function openNoteOrganize(){
  const panel=$('#noteOrganize'),summary=$('#noteOrganizeSummary'),list=$('#noteOrganizeWords');
  const n=state.notes.find(x=>x.id===ui.note);
  if(!panel||!n)return;
  persistEditor();
  const words=noteLinkedWords(n.id);
  const library=isCommercialProduct()?'词库':'表达库';
  if(summary)summary.textContent=words.length?'这篇笔记已关联 '+words.length+' 个表达。点词条可直接查看，完整整理仍在'+library+'中进行。':'这篇笔记暂时还没有关联表达。选中文字后点 empower，就能加入'+library+'。';
  if(isCommercialProduct()){
    $('#noteOrganizeWordsBtn').textContent='打开词库';
    $('#noteOrganizeFlashBtn').hidden=true;
    const ready=words.some(w=>!aPending(w)),pin=$('#noteOrganizePinBtn');
    $('#noteOrganizeFreeBtn').disabled=!ready;
    pin.disabled=!ready;
    pin.textContent=noteReviewTrack(n.id)?'✓ 已在每日复习':'加入每日复习';
  }
  if(list){
    list.innerHTML=words.length?words.map(w=>'<button class="note-organize-word" type="button" data-note-organize-word="'+esc(w.id)+'"><span>'+esc(w.term)+'</span><small>'+esc((w.definition||'待补释义').split('\n')[0])+'</small></button>').join(''):'<div class="note-organize-empty">还没有关联表达</div>';
  }
  panel.classList.add('show');
  panel.setAttribute('aria-hidden','false');
}

/* 首次新建笔记时的一行提示：用够 3 次就不再出现，输入第一个字就收起 */
const HINT_KEY='english-notes-hint-v1';
function hintShown(){ try{ return +(localStorage.getItem(HINT_KEY)||0)||0; }catch(_){ return 9; } }
function hintBump(){ try{ localStorage.setItem(HINT_KEY,String(Math.min(9,hintShown()+1))); }catch(_){ } }
let hintTimer=0;
function syncEdHint(){
  const el=$('#edHint');
  if(!el) return;
  const empty=!bodyEl.textContent.trim()&&!titleEl.textContent.trim();
  if(ui.mode!=='edit'||!empty||hintShown()>=3){ el.classList.add('hidden'); return; }
  el.classList.remove('hidden','out');
  clearTimeout(hintTimer);
  hintTimer=setTimeout(()=>{ hideEdHint(false); },7000);
}
function hideEdHint(countIt){
  const el=$('#edHint');
  if(!el||el.classList.contains('hidden')) return;
  el.classList.add('out');
  clearTimeout(hintTimer);
  setTimeout(()=>el.classList.add('hidden'),500);
  if(countIt) hintBump();
}
function updatePlaceholders(){
  titleEl.classList.toggle('empty',!titleEl.textContent.trim());
  bodyEl.classList.toggle('empty',!bodyEl.textContent.trim());
}
let saveTimer=null;
/* ============ 编辑历史栈（内存，限 20 步，覆盖输入/移动/粘贴/跨笔记操作） ============ */
const HIST_MAX=20;
let histStack=[];
let histLastInput=0;
function histSnapshot(){
  return {noteId:ui.note, title:titleEl.innerText.trim()||'无标题', content:bodyCleanHTML()};
}
/* 压入一个「可回到的过去状态」；与栈顶相同不重复压，超长度丢最旧 */
function histPush(clipboardChange=null,affectedWords=[]){
  const snap=histSnapshot();
  const words=[...new Set(affectedWords)];
  snap.links=words.map(word=>{
    const index=(word.notes||[]).findIndex(link=>link.noteId===snap.noteId);
    return {wordId:word.id,index,link:index<0?null:{...word.notes[index]}};
  });
  snap.clipboardChange=clipboardChange;
  const top=histStack[histStack.length-1];
  if(!clipboardChange&&!words.length&&top&&top.noteId===snap.noteId&&top.title===snap.title&&top.content===snap.content)return;
  histStack.push(snap);
  if(histStack.length>HIST_MAX)histStack.shift();
  histSyncUndoBtn();
}
/* 离散操作（移动/粘贴/剪切/折叠）前调用；连续输入由 onEditorInput 按时间节流 */
function histArmInput(){
  const now=Date.now();
  if(now-histLastInput>1200)histPush();
  histLastInput=now;
}
function histSyncUndoBtn(){
  const b=$('#btnHistUndo');
  if(!b)return;
  b.classList.toggle('disabled',!histStack.length);
  b.disabled=!histStack.length;
}
function histUndo(){
  if(!histStack.length){toast('没有可撤销的操作');return;}
  const snap=histStack.pop();
  if(!state.notes.some(note=>note.id===snap.noteId)){
    histSyncUndoBtn();editorUndoFeedback('');toast('原笔记已不存在，无法撤销这一步','warn');return;
  }
  /* 快照属于另一篇笔记：先切过去（openNote 已不再清空历史），再恢复那篇的状态 */
  if(snap.noteId&&snap.noteId!==ui.note){
    try{ openNote(snap.noteId); }catch(_){ }
  }
  resetEditorBar();
  titleEl.innerText=snap.title;
  bodyEl.innerHTML=snap.content;
  for(const {wordId,index,link} of snap.links||[]){
    const word=state.words.find(item=>item.id===wordId);
    if(!word) continue;
    const notes=(word.notes||[]).filter(item=>item.noteId!==snap.noteId);
    if(link) notes.splice(index,0,link);
    word.notes=notes;
  }
  const change=snap.clipboardChange;
  let clipboardRestored=true;
  if(change&&JSON.stringify(clipGet())===JSON.stringify(change.after)){
    clipboardRestored=change.before?clipSet(change.before):clipClear();
  }
  try{ lockWords(bodyEl); }catch(_){ }
  try{ mvDecorate(); }catch(_){ }
  try{ applyFolds(); }catch(_){ }
  try{ persistEditor(); }catch(_){ }
  histSyncUndoBtn();
  try{ if(navigator.vibrate)navigator.vibrate(8); }catch(_){}
  toast(clipboardRestored?'已撤销':'正文已撤销，剪贴板恢复失败',clipboardRestored?'ok':'warn');
}
function onEditorInput(){
  try{ histArmInput(); }catch(_){ }
  try{ healWords(); }catch(_){ }
  try{ autoHeading(); }catch(_){ }
  try{ hideEdHint(true); }catch(_){ }
  clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>{ persistEditor(); renderSidebar(); renderPane(); },400);
}
function persistEditor(){
  const n=state.notes.find(x=>x.id===ui.note);
  if(!n) return;
  n.title=titleEl.innerText.trim()||'无标题';
  n.content=bodyCleanHTML();
  n.sel=captureCaret();
  n.updatedAt=Date.now();
  updatePlaceholders();
  save();
}
/* 记忆输入位置：像备忘录一样，随时退出、下次进入还在原处 */
function captureCaret(){
  const el=bodyEl, s=window.getSelection();
  if(!s||s.rangeCount===0||!el.contains(s.anchorNode)) return null;
  const r=s.getRangeAt(0);
  let node=r.startContainer, path=[];
  while(node&&node!==el){
    const parent=node.parentNode;
    if(!parent) break;
    const idx=Array.prototype.indexOf.call(parent.childNodes,node);
    if(idx<0) break;
    path.unshift({i:idx,e:node.nodeType===1});
    node=parent;
  }
  if(node!==el) return null;
  return {path,off:r.startOffset};
}
function restoreCaret(sel){
  if(!sel){ focusEnd(bodyEl); return; }
  try{
    let node=bodyEl;
    for(const p of sel.path){
      const kids=node.childNodes;
      node=(p.i<kids.length)?kids[p.i]:null;
      if(!node){ node=null; break; }
    }
    if(!node){ focusEnd(bodyEl); return; }
    const r=document.createRange();
    if(node.nodeType===3) r.setStart(node,Math.min(sel.off||0,node.length));
    else r.setStart(node,Math.min(sel.off||0,node.childNodes.length));
    r.collapse(true);
    const s=window.getSelection(); s.removeAllRanges(); s.addRange(r);
    bodyEl.focus();
  }catch(_){ focusEnd(bodyEl); }
}
function focusEnd(el){
  el.focus();
  try{
    const r=document.createRange(); r.selectNodeContents(el); r.collapse(false);
    const s=window.getSelection(); s.removeAllRanges(); s.addRange(r);
  }catch(_){}
}
/* ============ 正文大标题 + 点一下收起（备忘录那套） ============ */
const FOLD_KEY='english-notes-fold-v1';
function foldAll(){
  try{ const o=JSON.parse(localStorage.getItem(FOLD_KEY)||'{}'); return (o&&typeof o==='object'&&!Array.isArray(o))?o:{}; }catch(_){ return {}; }
}
function foldOf(id){
  const a=foldAll()[id];
  return (a&&typeof a==='object'&&!Array.isArray(a))?a:{};
}
function foldSet(id,idx,on){
  if(!id) return;
  const all=foldAll();
  const m=Object.assign({},all[id]||{});
  if(on) m[idx]=1; else delete m[idx];
  if(Object.keys(m).length) all[id]=m; else delete all[id];
  try{ localStorage.setItem(FOLD_KEY,JSON.stringify(all)); }catch(_){ }
}
function isHead(el){ return !!(el&&el.nodeType===1&&el.classList&&el.classList.contains('nh')); }
function blockAtCaret(){
  const s=window.getSelection();
  if(!s||!s.rangeCount) return null;
  let n=s.anchorNode;
  if(!n) return null;
  if(n.nodeType===3) n=n.parentNode;
  while(n&&n!==bodyEl&&n.parentNode!==bodyEl) n=n.parentNode;
  return (n&&n!==bodyEl&&n.parentNode===bodyEl)?n:null;
}
function caretTo(el){
  try{
    const r=document.createRange(); r.selectNodeContents(el); r.collapse(false);
    const s=window.getSelection(); s.removeAllRanges(); s.addRange(r);
    bodyEl.focus();
  }catch(_){ }
}
function caretAtStart(el){
  const s=window.getSelection();
  if(!s||!s.rangeCount) return false;
  const r=s.getRangeAt(0);
  if(!r.collapsed||!el.contains(r.startContainer)) return false;
  const pre=document.createRange();
  pre.selectNodeContents(el);
  try{ pre.setEnd(r.startContainer,r.startOffset); }catch(_){ return false; }
  return pre.toString().length===0;
}
function headingIdx(h){
  let i=-1;
  for(const el of bodyEl.children){ if(isHead(el)) i++; if(el===h) return i; }
  return -1;
}
/* 把「折叠」画出来：只加视图用的 class，保存时会清掉 */
function applyFolds(){
  if(!bodyEl||!ui.note) return;
  const folded=foldOf(ui.note);
  let hi=-1, hide=false;
  Array.prototype.forEach.call(bodyEl.children,el=>{
    el.classList.remove('nh-fold');
    if(isHead(el)){
      hi++;
      hide=!!folded[hi];
      el.classList.toggle('folded',hide);
      return;
    }
    if(hide) el.classList.add('nh-fold');
  });
  try{ mvDecorate(); }catch(_){ }
}
function toggleFold(h,force){
  if(!h||!ui.note) return;
  const idx=headingIdx(h);
  if(idx<0) return;
  const next=(force===undefined)?!h.classList.contains('folded'):!!force;
  foldSet(ui.note,idx,next);
  applyFolds();
  try{ if(navigator.vibrate) navigator.vibrate(8); }catch(_){ }
}
/* 光标如果落在被收起的段落里，把那一节展开，免得看不见自己在哪 */
function revealCaret(){
  const b=blockAtCaret();
  if(!b||!b.classList.contains('nh-fold')) return;
  let p=b.previousElementSibling;
  while(p&&!isHead(p)) p=p.previousElementSibling;
  if(p) toggleFold(p,false);
}
/* 保存出去的正文：把只给界面看的 class 摘掉，内容一个字不改 */
function bodyCleanHTML(){
  const c=bodyEl.cloneNode(true);
  c.querySelectorAll('.mf,.mv-drop').forEach(e=>e.remove());
  c.querySelectorAll('.nh-fold').forEach(e=>e.classList.remove('nh-fold'));
  c.querySelectorAll('.folded').forEach(e=>e.classList.remove('folded'));
  c.querySelectorAll('.mv-pick').forEach(e=>e.classList.remove('mv-pick'));
  c.querySelectorAll('.en-word').forEach(e=>{
    e.removeAttribute('contenteditable');
    e.removeAttribute('spellcheck');
    e.classList.remove('mv-lift','sel-pick');
    if(!e.getAttribute('class')) e.removeAttribute('class');
  });
  c.querySelectorAll('.mv-hit').forEach(e=>e.classList.remove('mv-hit'));
  c.querySelectorAll('[style=""]').forEach(e=>e.removeAttribute('style'));
  c.querySelectorAll('[class=""]').forEach(e=>e.removeAttribute('class'));
  /* 局部字体：去掉用于占位的零宽空格，解包没有实际内容的空字体壳 */
  c.querySelectorAll('.tf-serif,.tf-rounded,.tf-mono').forEach(e=>{
    if(e.innerHTML.indexOf('​')>=0) e.innerHTML=e.innerHTML.split('​').join('');
    if(!e.textContent && !e.querySelector('img,.en-word')){ while(e.firstChild) e.parentNode.insertBefore(e.firstChild,e); e.remove(); }
  });
  c.querySelectorAll('[class=""]').forEach(e=>e.removeAttribute('class'));
  return c.innerHTML;
}

/* ============ 赋能词 = 一个整体：光标进不去，也改不了字母 ============ */
/* 用系统级的 contenteditable="false" 做原子块；再留一层自愈，防粘贴/输入法把字改掉 */
const wSnap=new WeakMap();
function wOK(s,t){ return s.childElementCount===0 && s.textContent===t; }
function wFix(s,t){ if(t!=null&&!wOK(s,t)) s.textContent=t; }
function lockWords(root){
  const b=root||bodyEl;
  if(!b||!b.querySelectorAll) return;
  const list=b.classList&&b.classList.contains('en-word')?[b]:Array.prototype.slice.call(b.querySelectorAll('.en-word'));
  list.forEach(s=>{
    if(!wSnap.has(s)) wSnap.set(s,s.textContent);
    else wFix(s,wSnap.get(s));
    if(s.getAttribute('contenteditable')!=='false') s.setAttribute('contenteditable','false');
    if(s.getAttribute('spellcheck')!=='false') s.setAttribute('spellcheck','false');
  });
}
/* 万一词里的字变了（粘贴、输入法、撤销），立刻还原成一个整体 */
function healWords(){
  if(!bodyEl) return 0;
  let n=0;
  bodyEl.querySelectorAll('.en-word').forEach(s=>{
    const t=wSnap.get(s);
    if(t!=null&&!wOK(s,t)){ s.textContent=t; n++; }
    if(s.getAttribute('contenteditable')!=='false') s.setAttribute('contenteditable','false');
  });
  return n;
}
/* 行首输入 # 空格 → 这一行变大标题 */
function autoHeading(){
  const b=blockAtCaret();
  if(!b||isHead(b)) return false;
  const t=b.textContent||'';
  const m=t.match(/^#{1,4}\s(.*)$/);
  if(!m) return false;
  const rest=(m[1]||'').replace(/\s+$/,'');
  b.classList.add('nh');
  b.textContent=rest;
  if(!rest) b.appendChild(document.createElement('br'));
  caretTo(b);
  return true;
}


