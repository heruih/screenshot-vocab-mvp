/* 大图预览和收词草稿。框选以原图比例保存，缩放不会改变识别范围。 */
let ocrImageView=null;
const ocrTermDrafts=new Map();

function ocrIsGuidedMode(){
  return (typeof firstGuideInProgress==='function'&&firstGuideInProgress())||!!firstOwnImporting;
}
function ocrDraftFor(area){
  const key=area.dataset.inboxId||'single';
  if(!ocrTermDrafts.has(key)){
    ocrTermDrafts.set(key,{
      picks:new Map(),anchor:null,end:null,inputSpan:null,text:null,
      lines:[],words:[],curated:[],entries:new Map(),lastPickedId:null,pendingPhrase:null,manualOpen:false
    });
  }
  return ocrTermDrafts.get(key);
}
function ocrDiscardDraft(key='single'){
  ocrTermDrafts.delete(key);
}
function ocrSelectionHtml(){
  return '<div data-ocr-picker hidden>'+
    '<strong class="ocr-match-label" data-ocr-pick-title>从图里选词</strong>'+
    '<div class="ocr-token-list" data-ocr-tokens aria-label="可选识别文字"></div>'+
    '<div class="ocr-picker-actions"><small data-ocr-selection-hint></small>'+
    '<button class="mini-btn" type="button" data-ocr-add-selected disabled>加入已选</button></div>'+
    '<div class="ocr-picked-list" data-ocr-picked></div>'+
    '</div>';
}
function ocrRenderTermPicker(area){
  const field=area.querySelector('[data-ocr-text]');
  if(!field) return;
  const editor=field.closest('details');
  let picker=area.querySelector('[data-ocr-picker]');
  if(!picker){
    editor.insertAdjacentHTML('beforebegin',ocrSelectionHtml());
    picker=area.querySelector('[data-ocr-picker]');
  }
  const draft=ocrDraftFor(area);
  const text=field.value;
  editor.hidden=!text.trim()&&!editor.open;
  if(draft.text!==text||!picker.dataset.ready){
    draft.text=text;
    draft.anchor=draft.end=draft.inputSpan=null;
    picker.dataset.ready='1';
    let html='',offset=0;
    for(const token of text.matchAll(/[A-Za-z0-9]+(?:[’'-][A-Za-z0-9]+)*/g)){
      const start=token.index,end=start+token[0].length;
      html+=esc(text.slice(offset,start))+'<button class="ocr-token" type="button" data-ocr-token="'+start+'" data-ocr-end="'+end+'" aria-pressed="false">'+esc(token[0])+'</button>';
      offset=end;
    }
    picker.querySelector('[data-ocr-tokens]').innerHTML=html+esc(text.slice(offset));
  }
  ocrRefreshTermPicker(area);
}
function ocrSelectedSpan(area){
  const draft=ocrDraftFor(area),field=area.querySelector('[data-ocr-text]');
  if(field.selectionEnd>field.selectionStart&&document.activeElement===field){
    return [field.selectionStart,field.selectionEnd];
  }
  return draft.anchor===null?draft.inputSpan:[draft.anchor,draft.end];
}
function ocrRefreshTermPicker(area){
  const picker=area.querySelector('[data-ocr-picker]');
  if(!picker) return;
  const draft=ocrDraftFor(area);
  const smartActive=area.id==='ocrSelected'&&!ocrIsGuidedMode()&&(draft.lines.length>0||draft.entries.size>0);
  const hasText=!!draft.text?.trim();
  picker.hidden=smartActive||(!hasText&&!draft.picks.size);
  picker.querySelector('[data-ocr-pick-title]').hidden=!hasText;
  picker.querySelector('[data-ocr-tokens]').hidden=!hasText;
  picker.querySelector('.ocr-picker-actions').hidden=!hasText;
  const span=ocrSelectedSpan(area);
  picker.querySelectorAll('[data-ocr-token]').forEach(button=>{
    const included=span&&Number(button.dataset.ocrToken)>=span[0]&&Number(button.dataset.ocrEnd)<=span[1];
    button.setAttribute('aria-pressed',String(!!included));
  });
  picker.querySelector('[data-ocr-add-selected]').disabled=!span;
  picker.querySelector('[data-ocr-selection-hint]').textContent=span
    ? '选中「'+draft.text.slice(...span).trim()+'」'
    : '点一个词；选短语可点首尾两个词。';
  picker.querySelector('[data-ocr-picked]').innerHTML=draft.picks.size
    ? '<small>已选 '+draft.picks.size+' 个</small>'+Array.from(draft.picks,([key,pick])=>
      '<button class="mini-btn ocr-picked-term" type="button" data-ocr-unpick="'+esc(key)+'" aria-label="移除 '+esc(pick.term)+'">'+esc(pick.term)+' ×</button>'
    ).join('')
    : '';
  const count=ocrMatchTargets(area).length;
  const saveButton=area.querySelector('#ocrMount,[data-inbox-confirm]');
  if(saveButton) saveButton.textContent=count?'保存 '+count+' 个表达':'保存表达';
}
function ocrPickToken(area,button){
  const draft=ocrDraftFor(area);
  const field=area.querySelector('[data-ocr-text]');
  if(field.selectionStart!==field.selectionEnd) field.setSelectionRange(field.selectionEnd,field.selectionEnd);
  draft.inputSpan=null;
  const start=Number(button.dataset.ocrToken),end=Number(button.dataset.ocrEnd);
  if(draft.anchor===null||draft.extended){
    draft.anchor=start;
    draft.end=end;
    draft.extended=false;
  }else{
    draft.anchor=Math.min(draft.anchor,start);
    draft.end=Math.max(draft.end,end);
    draft.extended=true;
  }
  ocrRefreshTermPicker(area);
}
function ocrOriginalForSpan(text,start,end){
  const boundary=/[.!?。！？](?=\s|$)|\n/g;
  const previous=Array.from(text.slice(0,start).matchAll(boundary)).at(-1);
  const next=boundary.exec(text.slice(end));
  return text.slice(previous?previous.index+1:0,next?end+next.index+1:text.length).trim();
}
function ocrAddSelectedTerm(area){
  const span=ocrSelectedSpan(area);
  if(!span) return;
  const draft=ocrDraftFor(area),text=area.querySelector('[data-ocr-text]').value;
  const term=text.slice(...span).trim().replace(/\s+/g,' ');
  if(!ocrNorm(term)) return;
  draft.picks.set(ocrNorm(term),{term,original:ocrOriginalForSpan(text,...span)});
  draft.anchor=draft.end=draft.inputSpan=null;
  const field=area.querySelector('[data-ocr-text]');
  field.setSelectionRange(span[1],span[1]);
  ocrRefreshTermPicker(area);
}
function ocrTermOriginal(area,term){
  const draft=ocrDraftFor(area),norm=ocrNorm(term);
  const entry=draft.entries?.get(norm);
  if(entry?.sentence) return entry.sentence;
  const pick=draft.picks.get(norm);
  return pick?.original||area.querySelector('[data-ocr-text]')?.value.trim()||'';
}
function ocrSavedImageForTerm(area,term,fallback){
  const entry=ocrDraftFor(area).entries?.get(ocrNorm(term));
  return entry?.cropDataUrl||ocrSavedImage(area,fallback);
}

/* ============ 极简三步收词：坐标解析 / 去噪胶囊 / 防串栏局部配图 ============ */
const OCR_STOP_WORDS=new Set([
  'the','and','for','that','with','this','from','have','has','had','not','but','are','was','were',
  'been','being','will','would','could','should','can','may','might','must','into','onto','upon',
  'about','over','under','after','before','between','through','during','while','where','when',
  'what','which','who','whom','whose','why','how','than','then','they','them','their','there',
  'here','these','those','some','many','most','more','much','very','only','just','also','even',
  'still','such','other','another','each','every','both','all','any','few','one','two','three',
  'you','your','yours','she','her','hers','his','him','its','our','ours','out','off','now','way'
]);
const OCR_WATERMARK_WORDS=new Set(['bilibili','bilibil','bilibl','biibil','youtube','tiktok','douyin','xiaohongshu']);

function ocrScoreCandidate(word,line){
  const n=word.norm;
  if(!n||n.length<5) return -1;
  if(OCR_STOP_WORDS.has(n)||OCR_WATERMARK_WORDS.has(n)||/^b[il1]{4,}/.test(n)) return -1;
  if(line&&((line.y1<0.12&&line.words.length<=1)||(line.y1<0.08&&line.words.length<=2))) return -1;
  const known=state.words.find(w=>ocrNorm(w.term)===n);
  if(known?.mastered) return -1;
  let score=n.length;
  if(/(ize|ate|ous|ble|ive|tion|ment|tial|uous|cise)$/.test(n)) score+=3;
  if(/^[A-Z]/.test(word.raw)&&n.length<7) score-=2;
  return score;
}
function ocrClusterColumns(lines){
  if(lines.length<4) return;
  const hasLeft=lines.some(l=>l.x2<0.52),hasRight=lines.some(l=>l.x1>0.48);
  if(!hasLeft||!hasRight) return;
  lines.forEach(l=>{
    if(l.x2<0.54) l.col=0;
    else if(l.x1>0.46) l.col=1;
    else l.col=(l.x1+l.x2)/2<0.5?0:1;
  });
}
function ocrParseBoxesToLines(res,refW,refH){
  const texts=res?.texts||[];
  if(!texts.length) return [];
  let maxBx=0,maxBy=0;
  for(const item of texts){
    for(const pt of (item.box||[])){
      if(pt[0]>maxBx) maxBx=pt[0];
      if(pt[1]>maxBy) maxBy=pt[1];
    }
  }
  const baseW=(res.resizedWidth&&maxBx<=res.resizedWidth+4&&refW>res.resizedWidth*1.1)?res.resizedWidth:refW;
  const baseH=(res.resizedHeight&&maxBy<=res.resizedHeight+4&&refH>res.resizedHeight*1.1)?res.resizedHeight:refH;
  const mctx=document.createElement('canvas').getContext('2d');
  mctx.font='20px sans-serif';
  return texts.map((item,idx)=>{
    const cleanText=String(item.text||'').replace(/\s+/g,' ').trim();
    const xs=(item.box||[]).map(p=>p[0]),ys=(item.box||[]).map(p=>p[1]);
    if(!cleanText||!xs.length) return null;
    const x1=Math.max(0,Math.min(...xs)/baseW),x2=Math.min(1,Math.max(...xs)/baseW);
    const y1=Math.max(0,Math.min(...ys)/baseH),y2=Math.min(1,Math.max(...ys)/baseH);
    const totalW=Math.max(1,mctx.measureText(cleanText).width);
    const lineObj={id:'OL'+idx,text:cleanText,x1,y1,x2,y2,col:0,words:[]};
    for(const m of cleanText.matchAll(/[A-Za-z]+(?:[-'][A-Za-z]+)*/g)){
      const preW=mctx.measureText(cleanText.slice(0,m.index)).width;
      const wordW=mctx.measureText(m[0]).width;
      const norm=ocrNorm(m[0]);
      if(!norm) continue;
      lineObj.words.push({
        id:`OW_${idx}_${m.index}`,lineId:lineObj.id,raw:m[0],norm,
        x1:x1+(x2-x1)*(preW/totalW),y1,x2:x1+(x2-x1)*((preW+wordW)/totalW),y2
      });
    }
    return lineObj;
  }).filter(l=>l&&l.words.length>0).sort((a,b)=>a.col-b.col||a.y1-b.y1);
}
function ocrComputeContextRect(lines,words,wordIds){
  const picked=words.filter(w=>wordIds.includes(w.id));
  if(!picked.length) return {x:0.04,y:0.1,width:0.92,height:0.35,sentence:''};
  const lineIds=new Set(picked.map(w=>w.lineId));
  const targetLines=lines.filter(l=>lineIds.has(l.id));
  const targetCol=targetLines[0].col;
  const sameCol=lines.filter(l=>l.col===targetCol).sort((a,b)=>a.y1-b.y1);
  const idxs=targetLines.map(tl=>sameCol.findIndex(l=>l.id===tl.id)).filter(i=>i>=0);
  const minIdx=Math.max(0,Math.min(...idxs)-1),maxIdx=Math.min(sameCol.length-1,Math.max(...idxs)+1);
  const centerY=(Math.min(...targetLines.map(l=>l.y1))+Math.max(...targetLines.map(l=>l.y2)))/2;
  const group=[];
  for(let i=minIdx;i<=maxIdx;i++){
    const l=sameCol[i];
    if(Math.abs((l.y1+l.y2)/2-centerY)<=0.22||lineIds.has(l.id)) group.push(l);
  }
  const use=group.length?group:targetLines;
  const minX=Math.min(...use.map(l=>l.x1)),maxX=Math.max(...use.map(l=>l.x2));
  const minY=Math.min(...use.map(l=>l.y1)),maxY=Math.max(...use.map(l=>l.y2));
  const x=Math.max(0,minX-0.022),y=Math.max(0,minY-0.026);
  const x2=Math.min(1,maxX+0.022),y2=Math.min(1,maxY+0.026);
  return {x,y,width:Math.max(0.08,x2-x),height:Math.max(0.06,y2-y),sentence:use.map(l=>l.text).join(' ')};
}
function ocrCropLocalDataUrl(img,rect){
  if(!img||!img.naturalWidth) return ocrDataUrl;
  const nw=img.naturalWidth,nh=img.naturalHeight;
  const sx=Math.max(0,Math.floor(rect.x*nw)),sy=Math.max(0,Math.floor(rect.y*nh));
  const sw=Math.max(12,Math.min(nw-sx,Math.ceil(rect.width*nw)));
  const sh=Math.max(12,Math.min(nh-sy,Math.ceil(rect.height*nh)));
  const scale=Math.min(1,960/Math.max(sw,sh));
  const cv=document.createElement('canvas');
  cv.width=Math.max(1,Math.round(sw*scale));cv.height=Math.max(1,Math.round(sh*scale));
  const ctx=cv.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,cv.width,cv.height);
  ctx.drawImage(img,sx,sy,sw,sh,0,0,cv.width,cv.height);
  return cv.toDataURL('image/jpeg',0.85);
}
function ocrApplyBoxesResult(area,res,refW,refH){
  const draft=ocrDraftFor(area);
  const lines=ocrParseBoxesToLines(res,refW,refH);
  ocrClusterColumns(lines);
  const allWords=[],seen=new Map();
  for(const l of lines){
    for(const w of l.words){
      allWords.push(w);
      const sc=ocrScoreCandidate(w,l);
      if(sc>0&&!seen.has(w.norm)) seen.set(w.norm,{term:w.raw,norm:w.norm,score:sc,wordId:w.id});
    }
  }
  const curated=[...seen.values()].sort((a,b)=>b.score-a.score).slice(0,5);
  const candSet=new Set(curated.map(c=>c.norm));
  allWords.forEach(w=>{w.isCand=candSet.has(w.norm);});
  draft.lines=lines;draft.words=allWords;draft.curated=curated;
  draft.lastPickedId=null;draft.pendingPhrase=null;
  const fullText=lines.map(l=>l.text).join('\n');
  const edit=area.querySelector('[data-ocr-text]');
  if(edit) edit.value=fullText;
  ocrRenderMatchArea(area);
  ocrRenderSmartArea(area);
  return {wordCount:allWords.length,curatedCount:curated.length};
}
function ocrRenderSmartArea(area=$('#ocrSelected')){
  const draft=ocrDraftFor(area);
  const guided=ocrIsGuidedMode();
  const smartActive=area.id==='ocrSelected'&&!guided;
  const layer=$('#ocrHotspotLayer'),curWrap=$('#ocrCuratedWrap'),picksBox=$('#ocrCuratedPicks');
  const cropsBox=$('#ocrPerWordCrops'),phraseBar=$('#ocrPhraseBar'),termInput=$('#ocrTerm');
  const importWrap=$('#ocrImport'),matchesBox=area.querySelector('[data-ocr-matches]');
  if(!smartActive){
    if(importWrap) importWrap.classList.remove('ocr-smart-mode');
    if(matchesBox) matchesBox.hidden=false;
    if(layer) layer.innerHTML='';
    if(curWrap) curWrap.hidden=true;
    if(cropsBox) cropsBox.hidden=true;
    if(phraseBar) phraseBar.hidden=true;
    if(termInput) termInput.hidden=false;
    return;
  }
  const hasSmart=draft.lines.length>0;
  if(importWrap) importWrap.classList.toggle('ocr-smart-mode',hasSmart);
  if(matchesBox) matchesBox.hidden=hasSmart&&!(termInput?.value.trim());
  const selectedIds=new Set(Array.from(draft.entries.values()).flatMap(e=>e.wordIds));
  if(layer){
    layer.innerHTML=draft.words.map(w=>{
      const cls=['ocr-word-hit'];
      if(w.isCand) cls.push('cand');
      if(selectedIds.has(w.id)) cls.push('selected');
      return `<button type="button" class="${cls.join(' ')}" data-ocr-hit="${esc(w.id)}" title="${esc(w.raw)}" style="left:${(w.x1*100).toFixed(3)}%;top:${(w.y1*100).toFixed(3)}%;width:${Math.max(1.2,(w.x2-w.x1)*100).toFixed(3)}%;height:${Math.max(2.2,(w.y2-w.y1)*100).toFixed(3)}%"></button>`;
    }).join('');
  }
  if(curWrap&&picksBox){
    curWrap.hidden=!hasSmart;
    $('#ocrCuratedStat').textContent=hasSmart?`整图 ${draft.words.length} 词 · 留 ${draft.curated.length} 个`:'';
    const chips=draft.curated.map(c=>{
      const on=draft.entries.has(c.norm);
      return `<button type="button" class="ocr-curated-chip${on?' on':''}" data-ocr-curated="${esc(c.norm)}">${esc(c.term)}</button>`;
    }).join('');
    picksBox.innerHTML=chips+'<button type="button" class="ocr-curated-plus" data-ocr-toggle-manual>+ 输词/搜词</button>';
    if(termInput) termInput.hidden=hasSmart&&!draft.manualOpen&&!termInput.value.trim();
  }
  if(phraseBar){
    phraseBar.hidden=!draft.pendingPhrase;
    if(draft.pendingPhrase) $('#ocrPhraseText').textContent=`相邻两词可合为「${draft.pendingPhrase.phrase}」`;
  }
  if(cropsBox){
    const entries=[...draft.entries.entries()];
    cropsBox.hidden=!entries.length;
    cropsBox.innerHTML=entries.map(([key,entry])=>`
      <div class="ocr-crop-card">
        <div class="ocr-crop-card-top">
          <span class="ocr-crop-term">${esc(entry.term)}</span>
          <div class="ocr-crop-btns">
            <button type="button" class="mini-btn" data-ocr-edit-crop="${esc(key)}">微调裁切</button>
            <button type="button" class="mini-btn" data-ocr-del-entry="${esc(key)}">移除</button>
          </div>
        </div>
        <img class="ocr-crop-thumb" src="${esc(entry.cropDataUrl)}" alt="${esc(entry.term)} 局部配图">
        <p class="ocr-crop-sentence">${esc(entry.sentence)}</p>
      </div>`).join('');
  }
  ocrRefreshTermPicker(area);
}
function ocrToggleSmartWord(area,wordId){
  const draft=ocrDraftFor(area),w=draft.words.find(x=>x.id===wordId);
  if(!w) return;
  const hitKey=[...draft.entries.entries()].find(([,e])=>e.wordIds.includes(w.id))?.[0];
  if(hitKey){
    draft.entries.delete(hitKey);
    draft.pendingPhrase=null;draft.lastPickedId=null;
    ocrRenderSmartArea(area);
    return;
  }
  const info=ocrComputeContextRect(draft.lines,draft.words,[w.id]);
  const rect={x:info.x,y:info.y,width:info.width,height:info.height};
  draft.entries.set(w.norm,{
    term:w.raw,sentence:info.sentence,wordIds:[w.id],
    autoRect:{...rect},rect,cropDataUrl:ocrCropLocalDataUrl($('#ocrImg'),rect)
  });
  const prev=draft.words.find(x=>x.id===draft.lastPickedId);
  if(prev&&prev.lineId===w.lineId&&prev.id!==w.id){
    const lineWords=draft.words.filter(x=>x.lineId===w.lineId);
    const i1=lineWords.findIndex(x=>x.id===prev.id),i2=lineWords.findIndex(x=>x.id===w.id);
    if(i1>=0&&i2>=0&&Math.abs(i1-i2)<=3){
      const span=lineWords.slice(Math.min(i1,i2),Math.max(i1,i2)+1);
      draft.pendingPhrase={phrase:span.map(x=>x.raw).join(' '),wordIds:span.map(x=>x.id),removeKeys:[prev.norm,w.norm]};
    }else draft.pendingPhrase=null;
  }else draft.pendingPhrase=null;
  draft.lastPickedId=w.id;
  ocrRenderSmartArea(area);
}
function ocrRenderQuickNoteBar(show){
  const bar=$('#ocrQuickNoteBar'),list=$('#ocrQuickNoteList'),title=$('#ocrQuickNoteTitle');
  if(!bar) return;
  bar.hidden=!show;
  if(!show) return;
  const cur=state.notes.find(n=>n.id===ocrSingleNoteId);
  title.textContent=cur?(cur.title||'无标题'):'选择笔记';
  list.innerHTML=state.notes.slice(0,8).map(n=>
    `<button type="button" class="ocr-quick-opt${n.id===ocrSingleNoteId?' on':''}" data-quick-note="${esc(n.id)}">
      <span>${esc(n.title||'无标题')}</span><span>${n.id===ocrSingleNoteId?'当前':''}</span>
    </button>`
  ).join('');
}

function ocrPreviewSource(area){
  return ocrDraftFor(area).crop?.source||
    (area.id==='ocrSelected'?ocrSourceFile:ocrInboxRead().find(item=>item.id===area.dataset.inboxId)?.dataUrl);
}
function ocrImageControls(area){
  return area.dataset.inboxId?area.querySelector('.ocr-inbox-preview'):$('#ocrImgWrap');
}
function ocrSavedImage(area,original){
  return area?ocrDraftFor(area).crop?.dataUrl||original:original;
}
function ocrShowImageChoice(area,original){
  const controls=ocrImageControls(area),cropped=!!ocrDraftFor(area).crop;
  const image=controls.querySelector('img'),dataUrl=ocrSavedImage(area,original);
  if(image.getAttribute('src')!==dataUrl) image.src=dataUrl;
  controls.querySelector('[data-ocr-restore]').hidden=!cropped;
  controls.querySelector('[data-ocr-crop-note]').hidden=!cropped;
}
function ocrChangeCrop(area,crop){
  const id=area.dataset.inboxId;
  if(id?ocrInboxBusy.has(id):ocrMountBusy) return false;
  const original=id?ocrInboxRead().find(item=>item.id===id)?.dataUrl:ocrDataUrl;
  if(!original) return false;
  const draft=ocrDraftFor(area),field=area.querySelector('[data-ocr-text]');
  const originalText=draft.crop?.originalText??field.value;
  ocrReadRuns.delete(area);
  draft.crop=crop?{...crop,originalText}:null;
  draft.lastFrame=null;
  field.closest('details').open=false;
  field.value=crop?'':originalText;
  ocrImageControls(area).querySelector('[data-ocr-frame]').textContent='框选区域';
  ocrShowImageChoice(area,original);
  ocrRenderMatchArea(area);
  if(!crop){
    const status=id?area.querySelector('[data-ocr-row-status]'):$('#ocrStatus');
    status.textContent='已恢复原图，已选表达保留。';
  }
  return true;
}
function ocrViewClamp(value,min,max){ return Math.max(min,Math.min(max,value)); }
function ocrViewportPoint(event){
  const bounds=$('#ocrImageViewport').getBoundingClientRect();
  return {x:event.clientX-bounds.left,y:event.clientY-bounds.top};
}
function ocrImagePoint(view,point){
  const image=$('#ocrViewerImage');
  return {
    x:ocrViewClamp((point.x-view.x)/(image.naturalWidth*view.scale),0,1),
    y:ocrViewClamp((point.y-view.y)/(image.naturalHeight*view.scale),0,1)
  };
}
function ocrDrawImageView(){
  const view=ocrImageView,image=$('#ocrViewerImage'),viewport=$('#ocrImageViewport');
  if(!view?.scale||!image.naturalWidth) return;
  const width=image.naturalWidth*view.scale,height=image.naturalHeight*view.scale;
  const vw=viewport.clientWidth,vh=viewport.clientHeight;
  view.x=width<=vw?(vw-width)/2:ocrViewClamp(view.x,vw-width,0);
  view.y=height<=vh?(vh-height)/2:ocrViewClamp(view.y,vh-height,0);
  Object.assign(image.style,{left:view.x+'px',top:view.y+'px',width:width+'px',height:height+'px'});
  const box=$('#ocrRegionBox'),frame=view.frame;
  box.hidden=!frame;
  box.classList.toggle('editable',!!frame&&!ocrIsGuidedMode());
  if(frame) Object.assign(box.style,{
    left:(view.x+frame.x*width)+'px',top:(view.y+frame.y*height)+'px',
    width:(frame.width*width)+'px',height:(frame.height*height)+'px'
  });
  const unavailable=!!view.reading||!frame||frame.width*image.naturalWidth<3||frame.height*image.naturalHeight<3;
  $('#ocrRegionApply').disabled=$('#ocrRegionSave').disabled=$('#ocrRegionCropSave').disabled=unavailable;
}
function ocrFitImageView(){
  const view=ocrImageView,image=$('#ocrViewerImage'),viewport=$('#ocrImageViewport');
  if(!view||!image.naturalWidth) return;
  view.fit=Math.min(viewport.clientWidth/image.naturalWidth,viewport.clientHeight/image.naturalHeight);
  view.scale=view.fit;
  view.x=view.y=0;
  ocrDrawImageView();
}
function ocrZoomImageView(factor,from,to=from){
  const view=ocrImageView;
  if(!view?.scale) return;
  const scale=ocrViewClamp(view.scale*factor,view.fit,Math.max(2,view.fit*10));
  const localX=(from.x-view.x)/view.scale,localY=(from.y-view.y)/view.scale;
  view.x=to.x-localX*scale;view.y=to.y-localY*scale;view.scale=scale;
  ocrDrawImageView();
}
function ocrOpenImageView(area,entryKey=null){
  const source=entryKey?(ocrSourceFile||ocrDataUrl):ocrPreviewSource(area),dialog=$('#ocrImageViewer'),image=$('#ocrViewerImage');
  if(!source||dialog.open) return;
  const blobUrl=source instanceof Blob?URL.createObjectURL(source):null;
  const entry=entryKey?ocrDraftFor(area).entries.get(entryKey):null;
  ocrImageView={
    area,entryKey,blobUrl,fit:0,scale:0,x:0,y:0,pointers:new Map(),start:null,cropDrag:null,
    frame:entry?{...entry.rect}:(ocrDraftFor(area).lastFrame||null)
  };
  const isEntryMode=!!entryKey;
  $('#ocrRegionApply').hidden=isEntryMode;
  $('#ocrRegionSave').hidden=isEntryMode;
  $('#ocrRegionCropReset').hidden=!isEntryMode;
  $('#ocrRegionCropSave').hidden=!isEntryMode;
  $('#ocrImageTitle').textContent=isEntryMode?('微调配图 · '+entry.term):'截图预览';
  image.onload=ocrFitImageView;
  image.onerror=()=>{ $('#ocrViewerHint').textContent='这张图片无法打开，可以返回后重新选择。'; };
  dialog.showModal();
  $('#ocrRegionApply').disabled=$('#ocrRegionSave').disabled=$('#ocrRegionCropSave').disabled=!entry;
  $('#ocrRegionBox').hidden=!entry;
  $('#ocrViewerHint').textContent=isEntryMode
    ? '拖动四条边、四角圆点或中间整体微调配图范围。'
    : (matchMedia('(pointer: fine)').matches
      ? '拖动框选（已有框可拖边微调），滚轮缩放，按住 Shift 拖动可移动图片。'
      : '双指缩放或移动，单指框选或拖边微调。');
  image.src=blobUrl||source;
  if(!isEntryMode) firstGuideFrameOpened();
}
function ocrCropPixels(image,frame){
  const x=Math.floor(frame.x*image.naturalWidth),y=Math.floor(frame.y*image.naturalHeight);
  const width=Math.min(image.naturalWidth-x,Math.ceil((frame.x+frame.width)*image.naturalWidth)-x);
  const height=Math.min(image.naturalHeight-y,Math.ceil((frame.y+frame.height)*image.naturalHeight)-y);
  const scale=Math.min(1,RECOGNIZE_MAX_EDGE/Math.max(width,height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,x,y,width,height,0,0,canvas.width,canvas.height);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('截图裁取失败')),'image/png'));
}
async function ocrUseImageFrame(saveCrop){
  const view=ocrImageView,dialog=$('#ocrImageViewer');
  if(!view?.frame||$('#ocrRegionApply').disabled) return;
  const frame=view.frame;
  const example=firstGuideFrameText(view.area,frame);
  if(example!==null){
    if(example){dialog.close();firstGuideFrameRead(view.area,example);}
    return;
  }
  view.reading=true;
  ocrDrawImageView();
  try{
    const blob=await ocrCropPixels($('#ocrViewerImage'),frame);
    if(ocrImageView!==view||!dialog.open) return;
    if(saveCrop){
      const dataUrl=await ocrWait(shotCompress(blob),10000,'裁后图片处理超时');
      if(ocrImageView!==view||!dialog.open||!ocrChangeCrop(view.area,{source:blob,dataUrl})) return;
    }else ocrDraftFor(view.area).lastFrame=frame;
    dialog.close();
    await ocrRecognizeMatchArea(view.area,blob,!saveCrop);
  }catch(_){
    if(ocrImageView===view){
      $('#ocrViewerHint').textContent='这次没能读取框内图像，请重新框选。';
    }
  }finally{
    if(ocrImageView===view){
      view.reading=false;
      ocrDrawImageView();
    }
  }
}

function ocrBindImageGestures(){
  const viewport=$('#ocrImageViewport');
  viewport.addEventListener('pointerdown',event=>{
    const view=ocrImageView;
    if(!view?.scale||(event.pointerType==='mouse'&&event.button!==0)) return;
    const handle=event.target.closest('[data-crop-drag]');
    viewport.setPointerCapture(event.pointerId);
    const point=ocrViewportPoint(event);
    view.pointers.set(event.pointerId,point);
    if(view.pointers.size===1){
      view.previousFrame=view.frame;
      view.panWithMouse=event.pointerType==='mouse'&&event.shiftKey;
      if(handle&&view.frame&&!ocrIsGuidedMode()){
        view.cropDrag={mode:handle.dataset.cropDrag,start:point,orig:{...view.frame}};
        view.start=null;
      }else if(!view.panWithMouse){
        view.cropDrag=null;
        view.start=ocrImagePoint(view,point);
      }
    }else if(!view.multiTouch){
      view.multiTouch=true;
      view.frame=view.previousFrame;
      view.start=null;
      view.cropDrag=null;
      ocrDrawImageView();
    }
  });
  viewport.addEventListener('pointermove',event=>{
    const view=ocrImageView;
    if(!view?.pointers.has(event.pointerId)) return;
    const old=view.pointers.get(event.pointerId),point=ocrViewportPoint(event);
    view.pointers.set(event.pointerId,point);
    if(view.multiTouch){
      const pair=Array.from(view.pointers).slice(0,2);
      if(pair.length<2||!pair.some(([id])=>id===event.pointerId)) return;
      const other=pair.find(([id])=>id!==event.pointerId)[1];
      const distance=Math.hypot(old.x-other.x,old.y-other.y);
      if(distance>0) ocrZoomImageView(Math.hypot(point.x-other.x,point.y-other.y)/distance,
        {x:(old.x+other.x)/2,y:(old.y+other.y)/2},{x:(point.x+other.x)/2,y:(point.y+other.y)/2});
      return;
    }
    if(view.cropDrag){
      const image=$('#ocrViewerImage');
      const w=Math.max(1,image.naturalWidth*view.scale),h=Math.max(1,image.naturalHeight*view.scale);
      const dx=(point.x-view.cropDrag.start.x)/w,dy=(point.y-view.cropDrag.start.y)/h;
      const o=view.cropDrag.orig,m=view.cropDrag.mode,minS=0.04;
      if(m==='move'){
        view.frame={
          x:ocrViewClamp(o.x+dx,0,1-o.width),
          y:ocrViewClamp(o.y+dy,0,1-o.height),
          width:o.width,height:o.height
        };
      }else{
        let x1=o.x,y1=o.y,x2=o.x+o.width,y2=o.y+o.height;
        if(m.includes('w')) x1=ocrViewClamp(o.x+dx,0,x2-minS);
        if(m.includes('e')) x2=ocrViewClamp(o.x+o.width+dx,x1+minS,1);
        if(m.includes('n')) y1=ocrViewClamp(o.y+dy,0,y2-minS);
        if(m.includes('s')) y2=ocrViewClamp(o.y+o.height+dy,y1+minS,1);
        view.frame={x:x1,y:y1,width:x2-x1,height:y2-y1};
      }
    }else if(view.start){
      const end=ocrImagePoint(view,point);
      view.frame={x:Math.min(view.start.x,end.x),y:Math.min(view.start.y,end.y),
        width:Math.abs(view.start.x-end.x),height:Math.abs(view.start.y-end.y)};
    }else if(view.panWithMouse){
      view.x+=point.x-old.x;view.y+=point.y-old.y;
    }
    ocrDrawImageView();
  });
  const endGesture=event=>{
    const view=ocrImageView;
    if(!view?.pointers.delete(event.pointerId)||view.pointers.size) return;
    if(event.type!=='pointerup'&&(view.start||view.cropDrag)){view.frame=view.previousFrame;ocrDrawImageView();}
    view.start=null;
    view.cropDrag=null;
    view.multiTouch=false;
    view.panWithMouse=false;
    if(event.type==='pointerup'&&!view.entryKey)firstGuideFrameChanged(view.frame);
  };
  viewport.addEventListener('pointerup',endGesture);
  viewport.addEventListener('pointercancel',endGesture);
  viewport.addEventListener('lostpointercapture',endGesture);
  viewport.addEventListener('wheel',event=>{
    if(!ocrImageView?.scale) return;
    event.preventDefault();
    ocrZoomImageView(event.deltaY<0?1.2:1/1.2,ocrViewportPoint(event));
  },{passive:false});
}
function ocrBindSelectionUi(){
  const sheet=$('#ocrSheet'),dialog=$('#ocrImageViewer'),image=$('#ocrViewerImage');
  ocrBindImageGestures();
  window.addEventListener('resize',ocrFitImageView);
  $('#ocrViewerClose').onclick=()=>dialog.close();
  dialog.addEventListener('cancel',e=>{if(['frame','frameApply'].includes(firstGuideStep))e.preventDefault();});
  $('#ocrRegionApply').onclick=()=>ocrUseImageFrame(false);
  $('#ocrRegionSave').onclick=()=>ocrUseImageFrame(true);
  $('#ocrRegionCropReset').onclick=()=>{
    const view=ocrImageView;
    const entry=view?.entryKey?ocrDraftFor(view.area).entries.get(view.entryKey):null;
    if(entry){view.frame={...entry.autoRect};ocrDrawImageView();}
  };
  $('#ocrRegionCropSave').onclick=()=>{
    const view=ocrImageView;
    const entry=view?.entryKey?ocrDraftFor(view.area).entries.get(view.entryKey):null;
    if(entry&&view.frame){
      entry.rect={...view.frame};
      entry.cropDataUrl=ocrCropLocalDataUrl($('#ocrViewerImage'),entry.rect);
      ocrRenderSmartArea(view.area);
    }
    dialog.close();
  };
  dialog.addEventListener('close',()=>{
    if(dialog.open) return;
    if(ocrImageView?.blobUrl) URL.revokeObjectURL(ocrImageView.blobUrl);
    ocrImageView=null;
    image.removeAttribute('src');
  });
  sheet.addEventListener('click',event=>{
    const hit=event.target.closest('[data-ocr-hit]');
    if(hit){ocrToggleSmartWord($('#ocrSelected'),hit.dataset.ocrHit);return;}
    const cur=event.target.closest('[data-ocr-curated]');
    if(cur){
      const area=$('#ocrSelected'),draft=ocrDraftFor(area),norm=cur.dataset.ocrCurated;
      if(draft.entries.has(norm)){draft.entries.delete(norm);ocrRenderSmartArea(area);}
      else{const w=draft.words.find(x=>x.norm===norm);if(w)ocrToggleSmartWord(area,w.id);}
      return;
    }
    if(event.target.closest('[data-ocr-toggle-manual]')){
      const area=$('#ocrSelected'),draft=ocrDraftFor(area);
      draft.manualOpen=!draft.manualOpen;
      ocrRenderSmartArea(area);
      if(draft.manualOpen) $('#ocrTerm').focus();
      return;
    }
    if(event.target.id==='ocrPhraseMerge'){
      const area=$('#ocrSelected'),draft=ocrDraftFor(area),p=draft.pendingPhrase;
      if(!p) return;
      p.removeKeys.forEach(k=>draft.entries.delete(k));
      const info=ocrComputeContextRect(draft.lines,draft.words,p.wordIds);
      const rect={x:info.x,y:info.y,width:info.width,height:info.height};
      draft.entries.set(ocrNorm(p.phrase),{
        term:p.phrase,sentence:info.sentence,wordIds:p.wordIds,
        autoRect:{...rect},rect,cropDataUrl:ocrCropLocalDataUrl($('#ocrImg'),rect)
      });
      draft.pendingPhrase=null;
      ocrRenderSmartArea(area);
      return;
    }
    if(event.target.id==='ocrPhraseSkip'){
      ocrDraftFor($('#ocrSelected')).pendingPhrase=null;
      ocrRenderSmartArea($('#ocrSelected'));
      return;
    }
    const editCrop=event.target.closest('[data-ocr-edit-crop]');
    if(editCrop){ocrOpenImageView($('#ocrSelected'),editCrop.dataset.ocrEditCrop);return;}
    const delEntry=event.target.closest('[data-ocr-del-entry]');
    if(delEntry){
      const area=$('#ocrSelected');
      ocrDraftFor(area).entries.delete(delEntry.dataset.ocrDelEntry);
      ocrRenderSmartArea(area);
      return;
    }
    if(event.target.closest('#ocrQuickNoteBtn')){
      const menu=$('#ocrQuickNoteMenu'),open=menu.hidden;
      menu.hidden=!open;
      $('#ocrQuickNoteBtn').setAttribute('aria-expanded',String(open));
      return;
    }
    const qOpt=event.target.closest('[data-quick-note]');
    if(qOpt){
      ocrSingleNoteId=qOpt.dataset.quickNote;
      firstGuideSave({lastNote:ocrSingleNoteId});
      $('#ocrQuickNoteMenu').hidden=true;
      ocrRenderQuickNoteBar(true);
      return;
    }
    if(event.target.id==='ocrQuickNewBtn'){
      const nm=$('#ocrQuickNewName').value.trim();
      if(!nm){toast('先输入笔记标题','warn');return;}
      const fid=state.folders[0]?state.folders[0].id:createFolder('未分类');
      const n={id:uid(),folderId:fid,title:nm,content:'',createdAt:Date.now(),updatedAt:Date.now()};
      state.notes.push(n);save();
      ocrSingleNoteId=n.id;
      firstGuideSave({lastNote:n.id});
      $('#ocrQuickNewName').value='';
      $('#ocrQuickNoteMenu').hidden=true;
      ocrRenderQuickNoteBar(true);
      toast('已切换至新建笔记','ok');
      return;
    }
    if(event.target.id==='ocrBlurEnhance'){
      ocrBlurEnhanceEnabled=!ocrBlurEnhanceEnabled;
      const btn=$('#ocrBlurEnhance');
      btn.setAttribute('aria-pressed',String(ocrBlurEnhanceEnabled));
      btn.textContent=ocrBlurEnhanceEnabled?'模糊增强: 开':'模糊增强: 关';
      if(ocrSourceFile&&!ocrIsGuidedMode()){
        ocrRecognizeSmartSingle($('#ocrSelected'),ocrPreviewSource($('#ocrSelected'))||ocrSourceFile);
      }
      return;
    }
    const button=event.target.closest('[data-ocr-preview],[data-ocr-frame],[data-ocr-whole],[data-ocr-restore],[data-ocr-token],[data-ocr-add-selected],[data-ocr-unpick]');
    if(!button) return;
    const area=button.closest('[data-ocr-area]')||$('#ocrSelected');
    if(button.matches('[data-ocr-preview],[data-ocr-frame]')) ocrOpenImageView(area);
    if(button.hasAttribute('data-ocr-whole')) ocrRecognizeMatchArea(area,ocrPreviewSource(area),false);
    if(button.hasAttribute('data-ocr-restore')) ocrChangeCrop(area,null);
    if(button.hasAttribute('data-ocr-token')) ocrPickToken(area,button);
    if(button.hasAttribute('data-ocr-add-selected')) ocrAddSelectedTerm(area);
    firstGuideOcrPicked(button);
    if(button.hasAttribute('data-ocr-unpick')){
      ocrDraftFor(area).picks.delete(button.dataset.ocrUnpick);
      ocrRefreshTermPicker(area);
    }
  });
  window.addEventListener('paste',event=>{
    if(!$('#ocrSheet').classList.contains('show')) return;
    const item=[...(event.clipboardData?.items||[])].find(x=>x.type.startsWith('image/'));
    if(!item) return;
    const file=item.getAsFile();
    if(file&&typeof ocrImportFiles==='function'){
      toast('已粘贴截图，正在自动识别…','ok');
      ocrImportFiles([file],false);
    }
  });
  const syncTextSelection=field=>{
    if(!field?.matches('#ocrSheet [data-ocr-text]')) return;
    const area=field.closest('[data-ocr-area]'),draft=ocrDraftFor(area);
    if(field.selectionEnd>field.selectionStart){
      draft.inputSpan=[field.selectionStart,field.selectionEnd];
      draft.anchor=draft.end=null;
    }else draft.inputSpan=null;
    ocrRefreshTermPicker(area);
  };
  sheet.addEventListener('input',event=>{
    if(event.target?.matches('#ocrTerm')){
      const importWrap=$('#ocrImport'),matchesBox=$('#ocrSelected [data-ocr-matches]');
      if(importWrap&&matchesBox&&importWrap.classList.contains('ocr-smart-mode')){
        matchesBox.hidden=!event.target.value.trim();
      }
    }
  });
  sheet.addEventListener('select',event=>syncTextSelection(event.target));
  document.addEventListener('selectionchange',()=>syncTextSelection(document.activeElement));
}
ocrBindSelectionUi();
