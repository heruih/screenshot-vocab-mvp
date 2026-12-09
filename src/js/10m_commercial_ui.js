/* ============ 商业版导航、搜索和练习入口 ============ */
const commercialNarrowPane=window.matchMedia('(max-width: 767px)');

function placeCommercialScope(){
  const scope=$('#btnScopeMenu');
  const anchor=ui.mode==='edit'&&commercialNarrowPane.matches?$('#btnHistUndo'):$('#btnTopSearch');
  if(scope.nextElementSibling!==anchor)anchor.before(scope);
}

function openCommercialWords(filter='all'){
  if(ui.mode==='edit')persistEditor();
  Object.assign(ui,{note:null,tag:null,wordTag:'',wordNote:'',sideOpen:false});
  aOpenWords(filter);
}

function openScopeMenu(){
  const selectFolder=folder=>{
    if(ui.mode==='edit')persistEditor();
    Object.assign(ui,{folder,mode:'list',note:null,tag:null,sideOpen:false});
    render();
  };
  const isSelected=id=>ui.mode!=='words'&&ui.folder===id?'✓ ':'';
  const items=[
    {text:isSelected('all')+'📒 全部笔记（'+state.notes.length+' 篇）',act:()=>selectFolder('all')},
    ...state.folders.map(f=>({
      text:isSelected(f.id)+'📁 '+f.name+'（'+state.notes.filter(n=>n.folderId===f.id).length+' 篇）',
      act:()=>selectFolder(f.id)
    }))
  ];
  if(ui.mode!=='words'&&state.folders.some(f=>f.id===ui.folder)){
    items.push({text:'⚙️ 管理当前文件夹',act:()=>openFolderMenu(ui.folder)});
  }
  items.push({text:'＋ 新建文件夹',act:()=>$('#btnNewFolder').click()});
  const wordsIndex=items.length;
  items.push(
    {text:(ui.mode==='words'?'✓ ':'')+'📚 词库（共 '+state.words.length+' 个）',act:()=>openCommercialWords()},
    {text:'取消',cancel:true}
  );
  openRowMenu('笔记与词库',items);
  $('#rowMenuBody [data-rmi="'+wordsIndex+'"]').dataset.scopeWords='1';
}

function noteReviewTrack(noteId){
  return reviewTracksRead().find(track=>track.type==='note'&&track.refId===noteId);
}

function toggleNoteReviewTrack(note){
  const existing=noteReviewTrack(note.id);
  const ok=existing?reviewTracksRemove(existing.id):
    reviewTracksAdd({type:'note',refId:note.id,label:note.title||'无标题'});
  if(ok)toast(existing?'已移出每日复习':'已加入每日复习');
  return ok;
}

function wordsPracticeItems(words,label){
  return [
    {text:'🗂️ 闪卡速刷（不改复习进度）',act:()=>startFreeReviewWithWords(words,label)},
    {text:'💬 AI 对话',act:()=>openAiPackPractice(words.slice(0,8))},
    {text:'✍️ 造句写作',act:()=>aOpenWriteWith(words.slice(0,8))}
  ];
}

function openNotePracticeMenu(noteId){
  const note=state.notes.find(n=>n.id===noteId);
  if(!note)return;
  const ready=noteLinkedWords(note.id).filter(w=>!aPending(w));
  if(!ready.length){toast('这篇笔记还没有可练的表达','warn');return;}
  const title='「'+(note.title||'无标题')+'」';
  const pinText=noteReviewTrack(note.id)?'✓ 已在每日复习（点此移除）':'📅 加入每日复习';
  openRowMenu(title+' · '+ready.length+' 个表达',[
    ...wordsPracticeItems(ready,title),
    {text:pinText,act:()=>toggleNoteReviewTrack(note)},
    {text:'取消',cancel:true}
  ]);
}

function openWordsPracticeMenu(words,label){
  const ready=words.filter(w=>!aPending(w));
  if(!ready.length){toast('所选表达待整理，整理后就能练','warn');return;}
  openRowMenu(label+' · '+ready.length+' 个表达',[
    ...wordsPracticeItems(ready,label),
    {text:'取消',cancel:true}
  ]);
}

function commercialOpenOrganize(){
  if(ocrInboxRead().length)ocrInboxShow();
  else openCommercialWords('pending');
}

function trackCreateSelection(){
  const type=$('#trackCreateType').value,ref=$('#trackCreateRef');
  const hasRef=type==='note'||type==='tag';
  return {type,refId:hasRef?ref.value:'',label:hasRef?ref.selectedOptions[0]?.textContent:REVIEW_TRACK_TYPES[type]};
}

function syncTrackCreatePreview(){
  const track=trackCreateSelection();
  const matched=trackMatchWords(track);
  $('#trackCreatePreview').textContent='匹配 '+matched.length+' 个表达 · 到期 '+matched.filter(isDue).length+' 个';
  $('#trackCreateSave').disabled=!track.label;
}

function syncTrackCreateScope(){
  const type=$('#trackCreateType').value,hasRef=type==='note'||type==='tag';
  $('#trackCreateRefField').hidden=!hasRef;
  $('#trackCreateRefLabel').textContent=type==='note'?'笔记':'标签';
  const options=type==='note'?state.notes.map(n=>[n.id,n.title||'无标题']):tagNames().map(tag=>[tag,tag]);
  const ref=$('#trackCreateRef');
  ref.replaceChildren();
  if(hasRef){
    for(const [value,label] of options)ref.append(new Option(label,value));
  }
  syncTrackCreatePreview();
}

function openTrackCreateModal(){
  const modal=$('#trackCreateModal');
  $('#trackCreateType').value=state.notes.length?'note':'time7d';
  syncTrackCreateScope();
  modal.hidden=false;
  modal.classList.add('show');
  $('#trackCreateClose').focus();
}

function closeTrackCreateModal(){
  const modal=$('#trackCreateModal');
  modal.classList.remove('show');
  modal.hidden=true;
  $('#thAddTrack')?.focus();
}

function bindCommercialUi(){
  if(!isCommercialProduct())return;
  commercialNarrowPane.addEventListener('change',placeCommercialScope);
  $('#btnTabFold').onclick=()=>{
    if(tabbarFoldedSet(!tabbarFoldedGet()))syncTabbar();
  };
  $('#btnScopeMenu').onclick=openScopeMenu;

  const search=$('#globalSearch'),clear=$('#searchClear');
  clear.addEventListener('click',()=>{ui.searchOpen=false;},true);
  search.addEventListener('input',e=>{
    if(!ui.searchOpen||search.value.trim())return;
    e.stopImmediatePropagation();
    ui.search='';
    renderSearch();
  },true);
  $('#btnTopSearch').onclick=()=>{
    if(ui.searchOpen){clear.click();return;}
    if(ui.mode==='edit')persistEditor();
    ui.prevMode=ui.mode;
    Object.assign(ui,{mode:'search',searchOpen:true,search:'',selMode:false,sel:[]});
    search.value='';
    render();
    search.focus();
  };

  document.addEventListener('click',e=>{
    const batch=e.target.closest('[data-batch="practice"]');
    if(batch){
      e.stopImmediatePropagation();
      e.preventDefault();
      const sel=state.words.filter(w=>ui.sel.includes(w.id));
      if(sel.length)openWordsPracticeMenu(sel,'已选表达');
      else toast('先在卡片上点选单词','warn');
      return;
    }
    const note=e.target.closest('[data-note-practice]');
    if(note){
      e.stopPropagation();
      openNotePracticeMenu(note.dataset.notePractice);
      return;
    }
    const action=e.target.closest('[data-search-act]')?.dataset.searchAct;
    if(action==='words')openCommercialWords();
    else if(action==='organize')commercialOpenOrganize();
  },true);
  $('#noteList').addEventListener('touchstart',e=>{
    if(e.target.closest('[data-note-practice]'))e.stopImmediatePropagation();
  },{capture:true,passive:true});

  $('#noteOrganizeFreeBtn').onclick=()=>{
    const note=state.notes.find(n=>n.id===ui.note);
    if(note)startFreeReviewWithWords(noteLinkedWords(note.id),note.title||'无标题');
  };
  $('#noteOrganizePinBtn').onclick=()=>{
    const note=state.notes.find(n=>n.id===ui.note);
    if(note&&toggleNoteReviewTrack(note))openNoteOrganize();
  };

  const modal=$('#trackCreateModal');
  $('#trackCreateClose').onclick=closeTrackCreateModal;
  modal.addEventListener('click',e=>{if(e.target===modal)closeTrackCreateModal();});
  modal.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.stopPropagation();closeTrackCreateModal();}
  });
  $('#trackCreateType').onchange=syncTrackCreateScope;
  $('#trackCreateRef').onchange=syncTrackCreatePreview;
  modal.querySelector('form').addEventListener('submit',e=>{
    e.preventDefault();
    const track=trackCreateSelection();
    if(track.label&&reviewTracksAdd(track)){
      closeTrackCreateModal();
      render();
      $('#thAddTrack, #thStart')?.focus();
    }
  });

  const freeModal=$('#freeReviewModal');
  freeModal.setAttribute('aria-label','自由练');
  $('.wm-head b',freeModal).textContent='🧭 自由练';
  $('#frClose').setAttribute('aria-label','关闭自由练');
  $('#frStartBtn').textContent='开始自由练';
}
