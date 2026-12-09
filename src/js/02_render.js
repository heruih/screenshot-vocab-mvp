/* ===== 02_render.js · 朗读与单词操作 / 视图渲染 / 标签 / 表达库 / 搜索 ===== */
/* ============ 单词操作 ============ */
function voiceQuality(voice){
  const name=voice.name+' '+(voice.voiceURI||'');
  if(/\bpremium\b/i.test(name)) return 3;
  if(/\b(natural|neural|enhanced)\b/i.test(name)) return 2;
  return 0;
}
function pickVoice(voices,lang){
  const locale=(lang||'en-US').toLowerCase();
  const base=locale.split('-')[0];
  const candidates=(voices||[]).filter(v=>v.lang?.toLowerCase().split('-')[0]===base);
  const exact=candidates.filter(v=>v.lang.toLowerCase()===locale);
  const matching=exact.length?exact:candidates;
  const local=matching.filter(v=>v.localService);
  const available=local.length?local:matching;
  const preferred=base==='zh'?/xiaoxiao|tingting|meijia|sinji|female/i:/ava|allison|samantha|karen|moira|zira|aria|joanna|female/i;
  const score=v=>voiceQuality(v)*10+(preferred.test(v.name)?2:0)+(v.default?1:0);
  return available.sort((a,b)=>score(b)-score(a))[0]||null;
}
const READING_SPEED_KEY='en-tts-playback-speed-v1';
let readingPlaybackRate=1;
const readingSpeedSelect=document.getElementById('stReadingSpeed');
if(window.APP_CONFIG?.product==='commercial'&&readingSpeedSelect){
  try{if(localStorage.getItem(READING_SPEED_KEY)==='slow')readingPlaybackRate=0.85;}catch(_){}
  readingSpeedSelect.value=readingPlaybackRate===0.85?'slow':'normal';
  readingSpeedSelect.closest('.st-field').hidden=false;
  readingSpeedSelect.addEventListener('change',()=>{
    readingPlaybackRate=readingSpeedSelect.value==='slow'?0.85:1;
    try{localStorage.setItem(READING_SPEED_KEY,readingSpeedSelect.value);}catch(_){}
  });
}
function applyReadingRate(audio){
  audio.defaultPlaybackRate=readingPlaybackRate;
  audio.playbackRate=readingPlaybackRate;
}
const speechPreviewEnabled=window.APP_CONFIG?.product==='commercial'&&window.APP_CONFIG?.cosyVoicePreview===true;
const commercialSpeechEnabled=window.APP_CONFIG?.product==='commercial'&&!speechPreviewEnabled;
const siteSpeechCacheScope=window.APP_CONFIG?.siteSpeechCacheScope;
const SPEECH_PREVIEW_SOURCE_KEY='en-tts-preview-source-v1';
const speechPreviewSource=document.getElementById('stSpeechPreviewSource');
if(speechPreviewEnabled&&speechPreviewSource){
  let savedSource='system';
  try{savedSource=localStorage.getItem(SPEECH_PREVIEW_SOURCE_KEY)||'system';}catch(_){}
  speechPreviewSource.value=['system','doubao','site'].includes(savedSource)?savedSource:'system';
  speechPreviewSource.closest('.st-field').hidden=false;
  speechPreviewSource.addEventListener('change',()=>{
    stopSpeech();
    try{localStorage.setItem(SPEECH_PREVIEW_SOURCE_KEY,speechPreviewSource.value);}catch(_){}
  });
  const listen=document.getElementById('stSpeechPreviewListen');
  const livePreview=window.APP_CONFIG.siteSpeechLive===true;
  const sample=livePreview?'Could you save me a seat by the window?':'Would you mind checking the total before we pay? Sure, let me take a look.';
  if(livePreview)listen.textContent='试听新句';
  listen.addEventListener('click',()=>speak(sample,'en-US'));
}
const COMMERCIAL_SPEECH_SOURCE_KEY='en-tts-commercial-source-v1';
const commercialSpeechSource=document.getElementById('stCommercialSpeechSource');
if(commercialSpeechEnabled&&commercialSpeechSource){
  try{ const saved=commercialSpeechMode(); if(['auto','system','doubao'].includes(saved)) commercialSpeechSource.value=saved; }catch(_){}
  document.getElementById('stCommercialSpeech').hidden=false;
  commercialSpeechSource.addEventListener('change',()=>{
    try{localStorage.setItem(COMMERCIAL_SPEECH_SOURCE_KEY,commercialSpeechSource.value);}catch(_){}
    stopSpeech();
  });
  document.getElementById('stCommercialSpeechListen').addEventListener('click',()=>
    speak('Could you save me a seat by the window?','en-US'));
  document.getElementById('stCommercialSpeechRefresh').addEventListener('click',()=>accountRefresh());
}

/* 用户显式选择的英文朗读来源：auto（默认，优先站方语音包）/ system（系统朗读）/ doubao（自配豆包） */
function commercialSpeechMode(){
  let m='auto';
  try{ const v=localStorage.getItem(COMMERCIAL_SPEECH_SOURCE_KEY); if(v==='auto'||v==='system'||v==='doubao') m=v; }catch(_){}
  return m;
}

/* 当前账号是否永久免费（站方给自己/内测账号开的不限量标记） */
function accountUnlimited(){
  const status=accountStatusCache;
  return !!(accountLoggedIn()&&status&&status.account.email===accountEmail()&&status.account.status!=='disabled'&&status.account.unlimited===true);
}
/* 当前是否有站方语音包（已开通且发放过，含已用尽的情况）；是否可用看 freeRemaining+paidRemaining。
 * 永久免费账号返回一个"不限量"虚拟包，走站方 CosyVoice 且不扣额度。 */
function activeSiteVoicePack(){
  const status=accountStatusCache;
  if(!accountLoggedIn()||!status||status.account.email!==accountEmail()||status.account.status==='disabled')return null;
  if(status.account.unlimited===true) return { hasPackage:true, unlimited:true, freeRemaining:Infinity, paidRemaining:0 };
  const pack=status.entitlements?.limits?.tts;
  return pack&&(pack.hasPackage===true||pack.freeDaily>0)?pack:null;
}
function siteVoiceTotal(pack){
  if(!pack)return 0;
  if(pack.unlimited)return Infinity;
  const today=new Date(Date.now()+8*60*60*1000).toISOString().slice(0,10);
  const knownDay=accountStatusCache?.entitlements?.day;
  return knownDay&&knownDay!==today?(pack.freeDaily||0)+(pack.grantRemaining||0):
    (pack.freeLeft||0)+(pack.freeRemaining||0)+(pack.paidRemaining||0);
}
/* auto（默认）模式下，有站方额度就用站方 CosyVoice；显式选 system/doubao 则不用 */
function useSiteSpeech(){
  if(commercialSpeechMode()!=='auto')return false;
  return siteVoiceTotal(activeSiteVoicePack())>0;
}

/* 当前实际朗读方式（供账号页与设置页显示） */
function currentReadingMethodLabel(){
  if(!commercialSpeechEnabled) return '';
  const mode=commercialSpeechMode();
  if(mode==='system') return '系统朗读';
  if(mode==='doubao') return ownVolcTtsConfig()?'自配豆包语音':'系统朗读（未填豆包 Key）';
  if(accountUnlimited()) return '永久免费（CosyVoice）';
  const pack=activeSiteVoicePack();
  if(pack&&siteVoiceTotal(pack)>0) return '站方语音包（CosyVoice）';
  return ownVolcTtsConfig()?'自配豆包语音':'系统朗读';
}

function refreshCommercialSpeechSettings(){
  if(!commercialSpeechEnabled||!commercialSpeechSource)return;
  const pack=activeSiteVoicePack();
  const mode=commercialSpeechMode();
  commercialSpeechSource.value=['auto','system','doubao'].includes(mode)?mode:'auto';
  document.getElementById('stCommercialSpeechRefresh').hidden=!accountLoggedIn();
  const status=document.getElementById('stCommercialSpeechStatus');
  if(accountUnlimited()){
    status.textContent='永久免费账号：不限量使用站方 CosyVoice，不扣句数。';
  }else if(pack&&siteVoiceTotal(pack)>0){
    status.textContent='站方语音：共可生成 '+siteVoiceTotal(pack)+' 句。已生成的本机语音仍可重播。';
  }else if(accountLoggedIn()&&pack){
    status.textContent='免费语音已用完，当前使用'+(mode==='system'?'系统朗读':(mode==='doubao'?'自配豆包语音':'系统朗读'))+'。';
  }else{
    status.textContent=accountLoggedIn()?'暂未取得语音额度，点击刷新状态后再试。':'验证邮箱后每天可生成 20 句免费语音。';
  }
}

const VOLC_TTS_KEY='en-tts-v1';
const VOLC_TTS_DEFAULT={apiKey:'',speaker:'zh_female_vv_uranus_bigtts',resourceId:'seed-tts-2.0',speechRate:0,pitchRate:0,relayUrl:'https://english-notes-tts.english-notes.workers.dev'};
let volcAudio=null,cancelVolcSpeech=null,volcTtsPlayPending=0,volcTtsLastError='',volcRecentAudio=null;
function volcTtsConfig(){try{const raw=JSON.parse(localStorage.getItem(VOLC_TTS_KEY)||'{}');return Object.assign({},VOLC_TTS_DEFAULT,raw);}catch(_){return Object.assign({},VOLC_TTS_DEFAULT);}}
function volcTtsSave(patch){const next=Object.assign(volcTtsConfig(),patch||{});try{localStorage.setItem(VOLC_TTS_KEY,JSON.stringify(next));}catch(_){}return next;}
function volcTtsReady(){const cfg=volcTtsConfig();return !!(String(cfg.speaker||'').trim()&&(String(cfg.apiKey||'').trim()||String(cfg.relayUrl||'').trim()));}
function ownVolcTtsConfig(cfg=volcTtsConfig()){
  if(!String(cfg.apiKey||'').trim()||!String(cfg.speaker||'').trim())return null;
  return {...cfg,relayUrl:'',ownKey:true};
}
function volcTtsCacheKey(text,lang,cfg=volcTtsConfig()){return [cfg.ownKey?'doubao-own-v1':(cfg.relayUrl||'direct'),cfg.resourceId,cfg.speaker,cfg.speechRate,cfg.pitchRate,lang||'en-US',String(text||'').trim()].join('|');}
async function volcTtsRequest(text,signal,cfg=volcTtsConfig()){
  const relay=String(cfg.relayUrl||'').trim(),body={req_params:{text:String(text||''),speaker:String(cfg.speaker||''),audio_params:{format:'mp3',sample_rate:24000,speech_rate:Number(cfg.speechRate)||0,pitch_rate:Number(cfg.pitchRate)||0}}};
  const headers={'Content-Type':'application/json'};
  if(cfg.ownKey){
    headers['X-Doubao-Key']=String(cfg.apiKey||'').trim();
    body.resourceId=String(cfg.resourceId||'seed-tts-2.0');
  }else if(!relay){
    headers['X-Api-Key']=String(cfg.apiKey||'').trim();
    headers['X-Api-Resource-Id']=String(cfg.resourceId||'seed-tts-2.0');
  }
  const url=cfg.ownKey?TEXT_RELAY_DEFAULT+'/v1/tts/doubao-own':(relay||'https://openspeech.bytedance.com/api/v3/tts/unidirectional');
  const res=await fetch(url,{method:'POST',headers,body:JSON.stringify(body),signal,redirect:'error'});
  if(!res.ok)throw new Error((relay?'豆包中转 HTTP ':'豆包语音 HTTP ')+res.status);
  const rawBody=await res.text();let data;
  try{data=JSON.parse(rawBody);}catch(_){
    const chunks=rawBody.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(x=>x.replace(/^data:\s*/,'')).map(x=>{try{return JSON.parse(x);}catch(_){return null;}}).filter(Boolean);
    if(!chunks.length)throw new Error('豆包语音返回格式无法解析');
    const error=chunks.find(x=>Number(x.code||0)!==0);
    const parts=chunks.map(x=>String(x.data||'')).filter(Boolean);
    data=error||{code:0,data:cfg.ownKey&&parts.length>1?btoa(parts.map(atob).join('')):parts.join('')};
  }
  const apiCode=data&&data.code!==undefined?data.code:data&&data.header&&data.header.code;
  const apiMessage=data&&data.message||data&&data.header&&data.header.message;
  if(apiCode&&Number(apiCode)!==0)throw new Error('豆包语音 '+(apiMessage||apiCode));
  const raw=String(data&&data.data||'').trim();if(!raw)throw new Error('豆包语音没有返回音频');return raw.indexOf('data:')===0?raw:'data:audio/mpeg;base64,'+raw;
}
async function volcTtsPlay(src,onend){
  const audio=volcAudio||(volcAudio=new Audio());
  const events=new AbortController();
  const clear=()=>{
    events.abort();
    if(cancelVolcSpeech===cancel)cancelVolcSpeech=null;
  };
  const cancel=()=>{clear();audio.pause();};
  cancelVolcSpeech=cancel;
  audio.addEventListener('ended',()=>{clear();onend?.();},{once:true,signal:events.signal});
  audio.src=src;
  applyReadingRate(audio);
  try{await audio.play();}
  catch(e){if(cancelVolcSpeech===cancel)cancel();throw e;}
  if(events.signal.aborted)return;
  audio.addEventListener('error',()=>{
    clear();
    toast('朗读中断，请再点一次喇叭','warn');
    onend?.();
  },{once:true,signal:events.signal});
}
function playVolcAudio(text,lang,onend,cfg=volcTtsConfig()){
  return playCachedCloudSpeech(text,lang,onend,volcTtsCacheKey(text,lang,cfg),signal=>volcTtsRequest(text,signal,cfg));
}
const siteSpeechPending=new Map();
function playSitePreviewSpeech(text,lang,onend){
  if(!siteSpeechCacheScope){
    toast('这个浏览器还未开通测试语音包，已使用系统朗读','warn');
    speakQueued(text,lang,onend);
    return;
  }
  const key=JSON.stringify(['cosyvoice-site-preview-v2',siteSpeechCacheScope,lang,text]);
  return playCachedCloudSpeech(text,lang,onend,key,()=>{
    if(siteSpeechPending.has(key))return siteSpeechPending.get(key);
    const pending=fetch(new URL('preview-tts',location.href),{
      method:'POST',credentials:'same-origin',signal:AbortSignal.timeout(12000),
      headers:{'Content-Type':'application/json'},body:JSON.stringify({text})
    }).then(async response=>{
      const result=await response.json();
      if(!response.ok||typeof result.audio!=='string'||!result.audio.startsWith('data:audio/mpeg;base64,')){
        throw new Error(result.message||'站方语音暂不可用');
      }
      await ttsCacheSet(key,result.audio);
      return result.audio;
    }).finally(()=>siteSpeechPending.delete(key));
    siteSpeechPending.set(key,pending);
    return pending;
  },true);
}
/* 正式站方 CosyVoice：走账号权益接口，带 Authorization；过量/失败/封顶由 playCachedCloudSpeech 回系统朗读 */
function playSiteSpeech(text,lang,onend){
  const token=accountToken();
  const key=JSON.stringify(['cosyvoice-site-v1',accountEmail(),lang,text]);
  return playCachedCloudSpeech(text,lang,onend,key,()=>{
    const pack=activeSiteVoicePack();
    if(token!==accountToken()||!pack||siteVoiceTotal(pack)<=0)throw new Error('站方语音包尚未开通或句数已用完');
    if(siteSpeechPending.has(key))return siteSpeechPending.get(key);
    const pending=fetch(accountBase()+'/v1/tts/synthesize',{
      method:'POST',signal:AbortSignal.timeout(12000),
      headers:{'Content-Type':'application/json',...accountAuthHeader()},
      body:JSON.stringify({text})
    }).then(async response=>{
      const result=await response.json().catch(()=>({}));
      if(token!==accountToken())throw new Error('登录状态已变化');
      if(response.ok||[401,402,403].includes(response.status))accountRefresh();
      if(!response.ok||typeof result.audio!=='string'||!result.audio.startsWith('data:audio/mpeg;base64,')){
        throw new Error(result.message||'站方语音暂不可用');
      }
      await ttsCacheSet(key,result.audio);
      return result.audio;
    }).finally(()=>siteSpeechPending.delete(key));
    siteSpeechPending.set(key,pending);
    return pending;
  },true);
}
async function playCachedCloudSpeech(text,lang,onend,key,requestAudio,isSitePreview=false){
  stopSpeech();
  const seq=volcTtsPlayPending;
  try{
    let src=volcRecentAudio?.key===key?volcRecentAudio.src:await ttsCacheGet(key);
    if(volcTtsPlayPending!==seq)return false;
    if(!src){
      const request=new AbortController();
      const timer=setTimeout(()=>request.abort(),12000);
      cancelVolcSpeech=()=>request.abort();
      try{src=await requestAudio(request.signal);}
      finally{clearTimeout(timer);}
      if(volcTtsPlayPending!==seq)return false;
      if(!isSitePreview)ttsCacheSet(key,src);
    }
    volcRecentAudio={key,src};
    await volcTtsPlay(src,onend);
    if(volcTtsPlayPending!==seq)return false;
    if(!isSitePreview)volcTtsLastError='';
    return true;
  }catch(e){
    if(volcTtsPlayPending!==seq)return false;
    cancelVolcSpeech=null;
    if(e?.name==='NotAllowedError'){
      if(!isSitePreview)volcTtsLastError='浏览器拦截了播放，请再点一次';
      toast('音频已准备好，请再点一次喇叭','warn');
      onend?.();
      return false;
    }
    const value=String(text||'').trim();
    if(isSitePreview){
      const raw=e?.message||'站方语音暂不可用';
      toast(raw.includes('系统朗读')?raw:raw+'，已使用系统朗读','warn');
      speakQueued(value,lang,onend);
      return false;
    }
    volcTtsLastError=e?.name==='AbortError'?'豆包语音请求超时':(e?.message||'豆包语音请求失败');
    if(!commercialSpeechEnabled&&lang==='en-US'&&!/\s/.test(value))playYoudaoAudio(value,lang,onend);
    else speakQueued(value,lang,onend);
    return false;
  }
}
let cancelDictionarySpeech=null;
function stopSpeech(){
  speechSeq++;
  volcTtsPlayPending++;
  if(cancelVolcSpeech){cancelVolcSpeech();cancelVolcSpeech=null;}
  if(cancelDictionarySpeech)cancelDictionarySpeech();
  try{window.speechSynthesis?.cancel();}catch(_){}
}
function speakRaw(text,lang,onend,voice,interrupt=true){
  if(!text) return;
  if(interrupt)stopSpeech();
  if(!window.speechSynthesis){toast('当前浏览器不支持语音朗读','warn');onend?.();return;}
  const utterance=new SpeechSynthesisUtterance(text);
  utterance.lang=lang;
  utterance.rate=lang.toLowerCase().startsWith('en')?0.96*readingPlaybackRate:0.95;
  try{utterance.voice=voice||pickVoice(speechSynthesis.getVoices(),lang);}catch(_){}
  if(onend){
    utterance.onend=onend;
    utterance.onerror=e=>{if(e.error!=='canceled'&&e.error!=='interrupted')onend();};
  }
  speechSynthesis.speak(utterance);
}
/* 长文本切分：优先在句末标点切，其次逗号/空格，绝不切断单词；每块不超过 max 字符 */
function chunkSpeech(text,max){
  const str=String(text||'').trim();
  if(str.length<=max) return [str];
  const out=[]; let cur='';
  const flush=s=>{ const t=s.trim(); if(t)out.push(t); };
  const sentences=str.match(/[^.!?;。！？；]+[.!?;。！？；]?\s*/g)||[str];
  for(const s of sentences){
    if((cur+s).length<=max){ cur+=s; continue; }
    if(cur)flush(cur);
    if(s.trim().length<=max){ cur=s; continue; }
    cur='';
    const tokens=s.split(/(\s+)/); let c='';
    for(const tk of tokens){
      if((c+tk).length<=max){ c+=tk; continue; }
      if(c)flush(c);
      c=tk;
    }
    cur=c;
  }
  if(cur)flush(cur);
  return out;
}
let speechSeq=0;
/* 长句队列：逐块顺序播放，前一块结束再播下一块；被 stopSpeech 中断即停止 */
function speakQueued(text,lang,onend,voice){
  const chunks=chunkSpeech(text,180);
  if(!chunks.length){ onend?.(); return; }
  if(chunks.length===1){ speakRaw(chunks[0],lang,onend,voice); return; }
  stopSpeech();
  const seq=speechSeq; let i=0;
  const next=()=>{
    if(seq!==speechSeq) return;
    if(i>=chunks.length){ onend?.(); return; }
    speakRaw(chunks[i++],lang,next,voice,false);
  };
  next();
}
function playYoudaoAudio(text,lang,onend){
  stopSpeech();
  const audio=new Audio('https://dict.youdao.com/dictvoice?audio='+encodeURIComponent(text)+'&type=2');
  applyReadingRate(audio);
  let done=false;
  const finish=()=>{
    if(done)return false;
    done=true;
    clearTimeout(timer);
    cancelDictionarySpeech=null;
    return true;
  };
  const cancel=()=>{if(finish())audio.pause();};
  const fallback=()=>{if(finish()){audio.pause();speakRaw(text,lang,onend);}};
  const timer=setTimeout(fallback,3000);
  cancelDictionarySpeech=cancel;
  audio.addEventListener('playing',()=>clearTimeout(timer),{once:true});
  audio.addEventListener('error',fallback,{once:true});
  audio.addEventListener('ended',()=>{if(finish())onend?.();},{once:true});
  audio.play().catch(fallback);
}
function speak(text,lang,onend){
  const value=String(text||'').trim(),locale=lang||'en-US';
  if(!value)return;
  if(speechPreviewEnabled&&locale.toLowerCase().startsWith('en')){
    if(speechPreviewSource.value==='site'){
      playSitePreviewSpeech(value,locale,onend);
      return;
    }
    if(speechPreviewSource.value==='doubao'){
      const cfg=volcTtsConfig();
      if(String(cfg.apiKey||'').trim()){
        playVolcAudio(value,locale,onend,{...cfg,relayUrl:''});
        return;
      }
      toast('还未填写自己的豆包 Key，已使用系统朗读','warn');
    }
    speakQueued(value,locale,onend);
    return;
  }
  if(locale.toLowerCase().startsWith('en')&&commercialSpeechEnabled){
    const mode=commercialSpeechMode();
    if(mode==='system'){ speakQueued(value,locale,onend); return; }
    if(mode==='doubao'){
      const own=ownVolcTtsConfig();
      if(own) playVolcAudio(value,locale,onend,own);
      else { toast('还未填写自己的豆包 Key，已使用系统朗读','warn'); speakQueued(value,locale,onend); }
      return;
    }
    /* auto（默认）：优先站方语音包，用完或未开通再回退自配豆包/系统朗读 */
    if(useSiteSpeech()){ playSiteSpeech(value,locale,onend); return; }
    const own=ownVolcTtsConfig();
    if(own)playVolcAudio(value,locale,onend,own);
    else speakQueued(value,locale,onend);
    return;
  }
  if(locale.toLowerCase().startsWith('en')&&volcTtsReady()){playVolcAudio(value,locale,onend);return;}
  let voice;
  try{voice=pickVoice(window.speechSynthesis?.getVoices(),locale);}catch(_){}
  const usWord=locale.toLowerCase()==='en-us'&&!/\s/.test(value);
  if(usWord&&(!voice||voiceQuality(voice)===0)&&navigator.onLine!==false){
    playYoudaoAudio(value,locale,onend);
    return;
  }
  speakQueued(value,locale,onend,voice);
}
function speakWord(term){speak(term,'en-US');}
if('speechSynthesis' in window){
  const warm=()=>{ try{ speechSynthesis.getVoices(); }catch(e){} };
  try{ speechSynthesis.addEventListener('voiceschanged',warm); }catch(e){}
  warm();
  // iOS 首次发声必须在用户手势内：第一次触摸/点击时 resume 解锁，避免后续播放被静默拦截
  const unlock=()=>{ try{ if(speechSynthesis.paused)speechSynthesis.resume(); speechSynthesis.getVoices(); }catch(e){} };
  try{ window.addEventListener('pointerdown',unlock,{once:true,passive:true}); }
  catch(_){ window.addEventListener('touchstart',unlock,{once:true,passive:true}); }
}
function speakBtn(text,lang,kind){
  return '<button class="speak-btn" data-play="'+esc(text)+'"'+(lang?' data-play-lang="'+lang+'"':'')+(kind?' data-play-kind="'+kind+'"':'')+' aria-label="朗读"><svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg></button>';
}
function upsertWord(w){
  const key=w.term.trim().toLowerCase();
  const ex=state.words.find(x=>x.term.toLowerCase()===key);
  const t=Date.now();
  if(ex){
    if(w.phonetic) ex.phonetic=w.phonetic;
    if(w.definition) ex.definition=w.definition;
    if(w.examples&&w.examples.length) ex.examples=w.examples;
    if(Array.isArray(w.collocations)) ex.collocations=w.collocations.slice();
    ex.tags=[...new Set([...(ex.tags||[]),...(w.tags||[])])];
    ex.notes=mergeNotes(ex.notes||[],w.notes||[]);
    if(w.mastered!==undefined) ex.mastered=!!w.mastered;
    ex.updatedAt=t;
    return ex;
  }
  const nw={id:uid(),term:w.term.trim(),phonetic:w.phonetic||'',definition:w.definition||'',examples:w.examples||[],collocations:Array.isArray(w.collocations)?w.collocations.slice():[],tags:[...(w.tags||[])],notes:w.notes||[],source:w.source||'manual',mastered:!!w.mastered,createdAt:t,updatedAt:t};
  state.words.push(nw);
  return nw;
}
function mergeNotes(a,b){
  const map=new Map();
  a.concat(b).forEach(n=>{ if(n&&n.noteId) map.set(n.noteId,n); });
  return [...map.values()];
}

/* ============ 视图渲染 ============ */
function render(){
  renderSidebar();
  renderPane();
  renderEditor();
  const gs=$('#globalSearch');
  if(isCommercialProduct()){
    if(ui.mode!=='search')ui.searchOpen=false;
    $('#globalSearchBar').classList.toggle('open',ui.searchOpen);
    $('#btnTopSearch').setAttribute('aria-expanded',String(ui.searchOpen));
    $('#btnTopSearch').setAttribute('aria-label',ui.searchOpen?'关闭搜索':'打开搜索');
    $('#searchClear').classList.toggle('hidden',!ui.searchOpen);
  }
  if(gs&&gs.value&&ui.mode!=='search'){ gs.value=''; ui.search=''; $('#searchClear').classList.add('hidden'); }
  /* 重绘时保留底部浮条相关的 class，否则它们的定位会瞬间掉回去 */
  const keepBar=(document.body.classList.contains('mv-bar')?' mv-bar':'')+(document.body.classList.contains('undo-bar')?' undo-bar':'');
  document.body.className=(ui.sideOpen?'side-open ':'')+'mode-'+ui.mode+(isCommercialProduct()?' commercial-shell':'')+keepBar;
  syncKbUI();
  syncTabbar();
  firstReviewMaybe();
}

/* 底部导航的高亮与小红点 */
function syncTabbar(){
  const comm=isCommercialProduct();
  if(comm){
    const folded=tabbarFoldedGet(),button=$('#btnTabFold');
    $('#tabbar').classList.toggle('folded',folded);
    document.body.classList.toggle('tabbar-folded',folded);
    button.textContent=folded?'⌃':'⌄';
    button.setAttribute('aria-expanded',String(!folded));
    button.setAttribute('aria-label',folded?'展开底栏':'收起底栏');
  }
  const cur=comm
    ?(ui.mode==='today'||ui.mode==='flash'?'today':'list')
    :(ui.mode==='today'?'today':(ui.mode==='words'?'words':(ui.mode==='flash'?'flash':(ui.mode==='tags'||ui.mode==='speak'?'more':'list'))));
  $$('#tabbar .tab-item').forEach(el=>el.classList.toggle('on',el.dataset.tab===cur));
  const n=typeof dueCount==='function'?dueCount():0;
  const d=$('#tabFlashDot'); if(d) d.classList.toggle('hidden',!(n>0));
  const dt=$('#tabFlashDotToday'); if(dt) dt.classList.toggle('hidden',!(n>0));
}

function renderSidebar(){
  const sum=srsSummary();
  const tagN=$('#navTagCount'); if(tagN) tagN.textContent=new Set(state.words.flatMap(w=>w.tags)).size;
  const sc=$('#navSpeakCount');
  if(sc) sc.textContent=state.aiLog.length;
  $('#statWords').textContent='收录 '+sum.all+' 词 · 待复习 '+sum.due+(sum.done?' · 已掌握 '+sum.done:'');
  $$('#sideNav .nav-item').forEach(el=>{
    const k=el.dataset.nav;
    el.classList.toggle('active',(k==='tags'&&ui.mode==='tags')||(k==='speak'&&ui.mode==='speak'));
  });
  const fl=$('#folderList');
  fl.innerHTML=state.folders.map(f=>{
    const cnt=state.notes.filter(n=>n.folderId===f.id).length;
    return '<div class="nav-item folder-item'+(ui.folder===f.id?' active':'')+'" data-folder="'+f.id+'">'+
      '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>'+
      '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+esc(f.name)+'</span>'+
      '<span class="count">'+cnt+'</span>'+
      '<button class="fd-more" data-fmore="'+f.id+'" aria-label="文件夹 '+esc(f.name)+' 的更多操作"><svg class="icon-sm" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg></button>'+
      '</div>';
  }).join('');
}

function syncPaneHeader(){
  const scope=$('#btnScopeMenu'),title=$('#paneTitle');
  const showScope=isCommercialProduct()&&['list','edit','words'].includes(ui.mode);
  $('#paneNoteSeg').hidden=true;
  title.hidden=showScope;
  scope.hidden=!showScope;
  if(showScope){
    scope.textContent=ui.mode==='words'?'📚 词库 ▾':'📁 '+folderName()+' ▾';
    placeCommercialScope();
  }
}

function renderPane(){
  syncPaneHeader();
  if(ui.mode==='today'){ renderToday(); return; }
  if(ui.mode==='edit'){ renderNoteList(); return; }
  if(ui.mode==='tags'){ renderTagsPane(); return; }
  if(ui.mode==='words'){ renderWordsPane(); return; }
  if(ui.mode==='flash'){ renderFlash(); return; }
  if(ui.mode==='speak'){ renderSpeakLog(); return; }
  if(ui.mode==='search'){ renderSearch(); return; }
  renderNoteList();
}

function folderName(){
  if(ui.folder==='all') return '全部笔记';
  const f=state.folders.find(x=>x.id===ui.folder);
  return f?f.name:'全部笔记';
}
function notesForFolder(){
  const notes=ui.folder==='all'?state.notes.slice():state.notes.filter(n=>n.folderId===ui.folder);
  return notes.sort((a,b)=>{
    const pa=a.pinAt||0,pb=b.pinAt||0;
    if(pa!==pb)return pb-pa;                 /* 置顶的在前，多个置顶按置顶时间排 */
    return b.updatedAt-a.updatedAt;
  });
}

function lightTipDismissedGet(){
  try{ return localStorage.getItem(LIGHT_TIP_DISMISS_KEY)==='1'; }catch(_){ return false; }
}
function lightTipDismiss(){
  try{ localStorage.setItem(LIGHT_TIP_DISMISS_KEY,'1'); }catch(_){}
}
function firstOwnCalloutHTML(){
  if(typeof firstOwnOffered!=='function'||!firstOwnOffered()) return '';
  return '<div class="a-callout"><button class="btn primary" type="button" id="firstOwnStart">'+(typeof firstOwnDraft!=='undefined'&&firstOwnDraft&&!firstOwnDraft.review?'继续写一句':'用我的截图')+'</button></div>';
}
function bindFirstOwnStart(){
  const own=$('#firstOwnStart');
  if(own) own.onclick=()=>typeof firstOwnDraft!=='undefined'&&firstOwnDraft&&!firstOwnDraft.review?firstOwnOpen():$('#firstOwnFile').click();
}
function commNotePrefixHTML(){
  if(!isCommercialProduct()) return '';
  const due=typeof dueCount==='function'?dueCount():0;
  const tipHtml=lightTipDismissedGet()?'':(
    '<div class="note-env-tip" id="noteEnvTip">'+
      '<span class="note-env-txt">'+(due>0?'✨ 今日有一小轮轻量复习可做，随时去练一轮':'🌱 随手记下表达即可，有空再去「练习」里过一小轮')+'</span>'+
      (due>0?'<button class="mini-btn" id="btnNoteGoToday" type="button">去练一轮</button>':'')+
      '<button class="note-tip-x" id="btnNoteDismissTip" type="button" aria-label="关闭提示">×</button>'+
    '</div>'
  );
  return firstOwnCalloutHTML()+tipHtml;
}
function bindCommNotePrefix(){
  bindFirstOwnStart();
  const go=$('#btnNoteGoToday'); if(go) go.onclick=()=>{ persistEditor(); ui.mode='today'; ui.practiceSlide=0; render(); };
  const dis=$('#btnNoteDismissTip'); if(dis) dis.onclick=()=>{ lightTipDismiss(); renderNoteList(); };
}

function renderNoteList(){
  const commercial=isCommercialProduct();
  $('#paneTitle').textContent=folderName();
  $('#btnNewNote').style.display=commercial&&ui.mode!=='list'?'none':'inline-flex';
  const notes=notesForFolder();
  const box=$('#noteList');
  const prefix=commNotePrefixHTML();
  if(!notes.length){
    box.innerHTML=prefix+'<div class="empty-state">'+
      '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/></svg>'+
      '<div><b>'+(ui.folder==='all'?'还没有笔记':'这个文件夹还没有笔记')+'</b><br>点下面按钮或'+(commercial?'右下角':'右上角')+' ＋ 新建一篇笔记，开始积累你的英语表达。'+(commercial?'':'<br><span style="font-size:12px;color:var(--text3)">如果这是新候选文件，请从旧文件导出完整备份，再到设置中导入。</span>')+'</div>'+
      '<button class="btn primary" id="emptyNewNote" type="button" style="margin-top:18px;min-height:48px;padding:0 28px">＋ 新建一篇笔记</button>'+
    '</div>';
    bindCommNotePrefix();
    const en=$('#emptyNewNote'); if(en) en.addEventListener('click',newNote);
    return;
  }
  box.innerHTML=prefix+notes.map(n=>{
    const fb=ui.folder==='all'?(state.folders.find(f=>f.id===n.folderId)?.name||''):'';
    const readyN=commercial?noteLinkedWords(n.id).filter(w=>!aPending(w)).length:0;
    const practice=readyN?'<button class="ni-practice-chip" type="button" data-note-practice="'+esc(n.id)+'">'+readyN+'词 · 练 ▸</button>':'';
    const pinSvg='<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';
    return '<div class="note-item'+(ui.note===n.id?' active':'')+(n.pinAt?' pinned':'')+'" data-note="'+n.id+'">'+
      '<div class="ni-main">'+
        '<div class="ni-title">'+(n.pinAt?'<span class="ni-pinmark" aria-hidden="true">'+pinSvg+'</span>':'')+esc(n.title||'无标题')+'</div>'+
        '<div class="ni-snippet">'+esc(snippet(n.content))+'</div>'+
        '<div class="ni-meta">'+(fb?'<span class="folder-badge">'+esc(fb)+'</span>':'')+'<span>'+fmtDate(n.updatedAt)+'</span>'+practice+'</div>'+
      '</div>'+
      '<button class="ni-pin'+(n.pinAt?' on':'')+'" data-npin="'+n.id+'" aria-label="'+(n.pinAt?'取消置顶':'置顶')+'笔记 '+esc(n.title||'')+'">'+pinSvg+'</button>'+
    '</div>';
  }).join('');
  bindCommNotePrefix();
}

function srsPill(w){
  const s=w.srs||{box:1,due:0};
  if(w.mastered) return '<span class="srs-pill done">已掌握</span>';
  if(s.due<=Date.now()) return '<span class="srs-pill due">待复习</span>';
  return '<span class="srs-pill">'+esc(srsNextLabel(w))+'</span>';
}
function wordCardHTML(w){
  const ex0=(w.examples&&w.examples[0])?w.examples[0]:null;
  const exHtml=ex0?'<div class="wc-ex-row"><span class="wc-ex">“'+esc(ex0.en)+'”</span>'+speakBtn(ex0.en)+'</div>'+
    ((w.examples.length>1)?'<div class="wc-ex-more">共 '+w.examples.length+' 句例句 · 点卡片查看全部</div>':''):
    '<div class="wc-ex-more missing">还没有例句 · <button class="wc-fixex" data-fixex="'+w.id+'">补例句</button></div>';
  const sel=ui.selMode?'<span class="wc-check"'+(ui.sel.includes(w.id)?' data-on="1"':'')+'>'+(ui.sel.includes(w.id)?'<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>':'')+'</span>':'';
  return '<div class="word-card'+(ui.sel.includes(w.id)?' sel':'')+'" data-wid="'+w.id+'">'+
    sel+
    '<div class="wc-head"><span class="wc-term-row"><span class="wc-term">'+esc(w.term)+'</span>'+speakBtn(w.term,'','word')+'</span>'+
    (w.phonetic?'<span class="wc-phon">'+esc(w.phonetic)+'</span>':'')+
    '<span class="badge badge-'+esc(w.source||'manual')+'">'+SOURCE_LABEL[w.source||'manual']+'</span></div>'+
    '<div class="wc-def">'+esc(w.definition||'（暂无释义）')+'</div>'+
    (w.collocations&&w.collocations.length?'<div class="wc-coll">'+w.collocations.map(c=>'<span class="coll-chip">'+esc(c)+'</span>').join('')+'</div>':'')+
    shotsHTML(w)+
    exHtml+
    (w.tags&&w.tags.length?'<div class="wc-tags">'+w.tags.map(t=>'<span class="chip" data-chip="'+esc(t)+'"># '+esc(t)+'</span>').join('')+'</div>':'')+
    '<div class="wc-meta">'+
      srsPill(w)+
      '<span>'+(w.notes&&w.notes[0]?'来自：<button class="wc-link" data-wlink="'+w.notes[0].noteId+'">'+esc(w.notes[0].noteTitle)+'</button>':'未关联笔记')+'</span>'+
    '</div>'+
  '</div>';
}

function renderTagsPane(){
  $('#paneTitle').textContent='标签聚合';
  $('#btnNewNote').style.display='none';
  const names=tagNames();
  const editing=!!ui.tagEdit;
  let head='<div class="tg-head">'+
    '<button class="btn" id="tagNewBtn">＋ 新建标签</button>'+
    (names.length?'<button class="btn'+(editing?' primary':'')+'" id="tagEditBtn">'+(editing?'完成':'管理')+'</button>':'')+
  '</div>';
  if(ui.tagNewOpen){
    head+='<div class="tg-new"><input id="tagNameInput" placeholder="标签名，如 职场 / 考研" autocomplete="off" enterkeyhint="done"><button class="btn primary" id="tagNameOk">添加</button></div>';
  }
  const chips=names.map(t=>{
    const n=tagCount(t);
    const ops=editing?('<span class="tg-ops"><i data-tg-edit="'+esc(t)+'">✎</i><i data-tg-del="'+esc(t)+'">✕</i></span>'):'';
    return '<button class="tag-chip'+(ui.tag===t?' active':'')+'" data-tag="'+esc(t)+'"># '+esc(t)+'<span class="tag-n">'+n+'</span>'+ops+'</button>';
  }).join('');
  const sel=ui.tag?'<div class="tg-sel"><span>当前标签：# '+esc(ui.tag)+'</span><button class="wc-link" id="tagClear">清除筛选</button></div>':'';
  let wordsHtml='';
  if(ui.tag){
    const words=state.words.filter(w=>(w.tags||[]).includes(ui.tag)).sort((a,b)=>b.updatedAt-a.updatedAt);
    wordsHtml=words.length?'<div class="words-grid">'+words.map(wordCardHTML).join('')+'</div>':'<div class="empty-state" style="padding:40px 24px"><b>该标签下暂无单词</b><br>回笔记选中英文词点「empower」收集，再给它打上这个标签。</div>';
  }else if(names.length){
    wordsHtml='<div class="empty-state" style="padding:40px 24px">点击上方标签，查看该标签下的所有单词</div>';
  }else{
    wordsHtml='<div class="empty-state" style="padding:40px 24px"><b>还没有标签类别</b><br>点上面「＋ 新建标签」建一个，之后在单词卡里直接勾选就行。</div>';
  }
  $('#noteList').innerHTML=head+(chips?('<div class="toolbar tg-chips">'+chips+'</div>'):'')+sel+wordsHtml;
  const inp=$('#tagNameInput');
  if(inp) setTimeout(()=>inp.focus(),50);
}
function tagNames(){
  if(!Array.isArray(state.tagList)) state.tagList=[];
  const list=state.tagList.slice();
  state.words.forEach(w=>(w.tags||[]).forEach(t=>{ if(t&&list.indexOf(t)<0) list.push(t); }));
  return list;
}
function tagCount(name){ return state.words.filter(w=>(w.tags||[]).includes(name)).length; }
/* 把标签收进类别表（单词里用到的标签一定能在类别表里找到） */
function putTag(name){
  const t=String(name||'').replace(/^#/,'').trim();
  if(!t) return '';
  if(!Array.isArray(state.tagList)) state.tagList=[];
  if(state.tagList.indexOf(t)<0) state.tagList.push(t);
  return t;
}
function renameTag(from,to){
  from=String(from||'').replace(/^#/,'').trim();
  to=String(to||'').replace(/^#/,'').trim();
  if(!from||!to||from===to) return false;
  if(!Array.isArray(state.tagList)) state.tagList=[];
  const i=state.tagList.indexOf(from), exist=state.tagList.indexOf(to)>=0;
  if(i>=0){ if(exist) state.tagList.splice(i,1); else state.tagList[i]=to; }
  else if(!exist) state.tagList.push(to);
  state.words.forEach(w=>{
    const tags=w.tags||[];
    if(tags.indexOf(from)>=0){
      w.tags=[...new Set(tags.map(t=>t===from?to:t))];
      w.updatedAt=Date.now();
    }
  });
  addGrave('tag',from);
  if(ui.tag===from) ui.tag=to;
  if(ui.wordTag===from) ui.wordTag=to;
  return true;
}
function deleteTag(name){
  const t=String(name||'').replace(/^#/,'').trim();
  if(!t) return 0;
  const n=tagCount(t);
  state.tagList=(state.tagList||[]).filter(x=>x!==t);
  state.words.forEach(w=>{
    if((w.tags||[]).indexOf(t)>=0){ w.tags=w.tags.filter(x=>x!==t); w.updatedAt=Date.now(); }
  });
  addGrave('tag',t);
  if(ui.tag===t) ui.tag=null;
  if(ui.wordTag===t) ui.wordTag='';
  return n;
}
function addTagFromPane(){
  const inp=$('#tagNameInput');
  const t=String(inp?inp.value:'').replace(/^#/,'').trim();
  if(!t){ toast('先输入标签名','warn'); if(inp) inp.focus(); return; }
  if(tagNames().indexOf(t)>=0){ toast('已经有这个标签了','warn'); if(inp){ inp.value=''; inp.focus(); } return; }
  putTag(t); save();
  ui.tagNewOpen=false;
  render();
  toast('已新建标签 #'+t);
  /* 从单词卡点「新建类别」过来的：建完自动回到那个词，已填内容都在 */
  resumeWmDraft(t);
}
function renameTagDialog(oldName){
  showConfirm({title:'重命名标签',msg:'',okText:'保存'});
  const msg=$('#cfMsg');
  msg.innerHTML='<input id="cfInput" value="'+esc(oldName)+'" style="width:100%;border:1px solid var(--s5);border-radius:10px;padding:11px 12px;font-size:16px;background:var(--s0);color:var(--text);box-sizing:border-box">';
  msg.style.padding='12px 20px 0';
  const inp=msg.querySelector('#cfInput');
  setTimeout(()=>{ inp.focus(); inp.select(); },60);
  confirmCb=()=>{
    const v=inp.value.replace(/^#/,'').trim();
    if(!v){ toast('标签名不能为空','warn'); return; }
    if(v===oldName) return;
    if(tagNames().indexOf(v)>=0){ toast('已经有同名标签了','warn'); return; }
    renameTag(oldName,v); save(); render(); toast('已改为 #'+v);
  };
  inp.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); $('#cfOk').click(); } });
}
function deleteTagDialog(name){
  const n=tagCount(name);
  showConfirm({
    title:'删除标签',
    msg:n?('「# '+name+'」下还有 '+n+' 个单词。删掉标签不会动这些单词本身，只是它们会变成无标签。'):
         ('「# '+name+'」下没有单词，删除不会影响任何内容。'),
    okText:'删除',danger:true,
    onOk:()=>{ deleteTag(name); save(); render(); toast('已删除标签 #'+name); }
  });
}
function allTags(){
  const m=new Map();
  state.words.forEach(w=>(w.tags||[]).forEach(t=>m.set(t,(m.get(t)||0)+1)));
  return [...m.entries()].sort((a,b)=>b[1]-a[1]);
}
function filteredWords(){
  let list=state.words.slice();
  if(ui.wordFilter==='due') list=list.filter(w=>!aPending(w)&&isDue(w));
  else if(ui.wordFilter==='today') list=list.filter(w=>isToday(w.createdAt));
  else if(ui.wordFilter==='todo') list=list.filter(w=>!w.mastered);
  else if(ui.wordFilter==='done') list=list.filter(w=>w.mastered);
  else if(ui.wordFilter==='noex') list=list.filter(w=>!(w.examples&&w.examples.length));
  if(ui.wordFilter==='pending') list=list.filter(aPending);
  if(ui.wordDate) list=list.filter(w=>aDate(w.createdAt)===ui.wordDate);
  if(ui.wordTag) list=list.filter(w=>(w.tags||[]).includes(ui.wordTag));
  if(ui.wordNote) list=list.filter(w=>(w.notes||[]).some(l=>l.noteId===ui.wordNote));
  const sort=ui.wordSort||'time';
  list.sort((a,b)=>{
    if(sort==='alpha') return a.term.toLowerCase().localeCompare(b.term.toLowerCase());
    if(sort==='due') return srsDue(a)-srsDue(b);
    if(sort==='created') return (b.createdAt||0)-(a.createdAt||0);
    return (b.updatedAt||0)-(a.updatedAt||0);
  });
  return list;
}
function renderWordsPane(){
  const title=isCommercialProduct()?'词库':'表达库';
  $('#paneTitle').textContent=title;
  $('#btnNewNote').style.display='none';
  const box=$('#noteList');
  if(!state.words.length){
    box.innerHTML='<div class="empty-state">'+
      '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/></svg>'+
      '<div><b>'+title+'还是空的</b><br>回到笔记，选中英文单词点「empower」，单词就会出现在这里。</div></div>';
    return;
  }
  const nAll=state.words.length;
  const nDue=dueCount();
  const nTodo=state.words.filter(w=>!w.mastered).length;
  const nDone=nAll-nTodo;
  const nNoEx=state.words.filter(w=>!(w.examples&&w.examples.length)).length;
  const chip=(k,label,n)=>'<button class="tag-chip'+(ui.wordFilter===k?' active':'')+'" data-wfilter="'+k+'">'+label+(n!=null?' <span class="tag-n">'+n+'</span>':'')+'</button>';
  const chips=chip('all','全部',nAll)+chip('due','待复习',nDue)+chip('today','今日新增',todayNewWords().length)+chip('todo','未掌握',nTodo)+chip('done','已掌握',nDone)+chip('noex','缺例句',nNoEx);
  const tagOpts=['<option value="">全部标签</option>'].concat(allTags().map(([t,n])=>'<option value="'+esc(t)+'"'+(ui.wordTag===t?' selected':'')+'># '+esc(t)+' ('+n+')</option>')).join('');
  const noteOpts=['<option value="">全部笔记</option>'].concat(state.notes.map(n=>'<option value="'+esc(n.id)+'"'+(ui.wordNote===n.id?' selected':'')+'>'+esc(n.title||'无标题')+'</option>')).join('');
  const sortOpts=[['time','最近更新'],['created','最近添加'],['alpha','字母顺序'],['due','到期时间']]
    .map(([v,l])=>'<option value="'+v+'"'+(ui.wordSort===v?' selected':'')+'>'+l+'</option>').join('');
  let words=filteredWords();
  const grid=words.length?'<div class="words-grid">'+words.map(wordCardHTML).join('')+'</div>'
    :'<div class="empty-state" style="padding:40px 24px"><b>没有符合条件的单词</b><br>换个筛选条件，或点上方「全部」看所有词。</div>';
  const batch=ui.selMode?'<div class="batch-bar">'+
      '<span class="batch-info">已选 <b>'+(ui.sel.length)+'</b> / '+words.length+'</span>'+
      (isCommercialProduct()?'<button class="btn primary" data-batch="practice" type="button">自由练</button>':'')+
      '<button class="btn" data-batch="all">全选</button>'+
      '<button class="btn" data-batch="tag">打标签</button>'+
      '<button class="btn" data-batch="ex">补例句</button>'+
      '<button class="btn" data-batch="master">标记已掌握</button>'+
      '<button class="btn danger" data-batch="del">删除</button>'+
      '<button class="btn" data-batch="exit">完成</button>'+
    '</div>':'';
  box.innerHTML='<div class="word-filter">'+chips+'</div>'+
    '<div class="wb-bar">'+
      '<select class="wb-sel" id="wbSort">'+sortOpts+'</select>'+
      '<select class="wb-sel" id="wbTag">'+tagOpts+'</select>'+
      '<select class="wb-sel" id="wbNote">'+noteOpts+'</select>'+
      '<span class="wb-spacer"></span>'+
      '<span class="wb-count">'+words.length+' 个</span>'+
      '<button class="mini-btn" id="wbSelMode">'+(ui.selMode?'退出多选':'多选')+'</button>'+
    '</div>'+
    grid+batch;
}
/* 批量补例句：限速串行，避免一次打爆 API */
let batchState=null;
async function batchGenExamples(list){
  if(batchState) { toast('还有一批在生成中，请稍候','warn'); return; }
  if(!aAiReady()){ toast('请先选择 AI 使用方式','warn'); openSettings(); return; }
  const queue=list.filter(w=>w&&w.term);
  if(!queue.length){ toast('没有需要补例句的单词','warn'); return; }
  batchState={done:0,total:queue.length,stop:false};
  const bar=document.createElement('div');
  bar.className='batch-bar';
  bar.id='batchProgress';
  bar.innerHTML='<span class="batch-info">正在补例句 <b>0</b> / '+queue.length+'</span>'+
    '<div class="rv-bar" style="flex:1;margin:0;min-width:80px"><i style="width:0%"></i></div>'+
    '<button class="btn" id="batchStop">停止</button>';
  $('#noteList').appendChild(bar);
  bar.querySelector('#batchStop').addEventListener('click',()=>{ batchState.stop=true; });
  for(const w of queue){
    if(batchState.stop) break;
    try{
      const r=await aiPack(w.term);
      const ex=(r.examples||[]).filter(x=>x&&String(x.en).trim()).slice(0,3)
        .map(x=>({en:String(x.en).trim(),cn:String(x.cn||'').trim(),sense:String(x.sense||'').trim()}));
      if(ex.length) w.examples=ex;
      if(!w.phonetic&&r.phonetic) w.phonetic=String(r.phonetic).trim();
      if(!w.definition&&r.definition) w.definition=String(r.definition).trim();
      w.updatedAt=Date.now();
    }catch(e){ /* 单个失败继续下一个 */ }
    batchState.done++;
    const info=bar.querySelector('.batch-info');
    if(info) info.innerHTML='正在补例句 <b>'+batchState.done+'</b> / '+batchState.total;
    const fill=bar.querySelector('.rv-bar i');
    if(fill) fill.style.width=Math.round(batchState.done/batchState.total*100)+'%';
    save();
    await new Promise(r=>setTimeout(r,350));
  }
  const stopped=batchState.stop, done=batchState.done, total=batchState.total;
  batchState=null;
  if(bar&&bar.parentNode) bar.parentNode.removeChild(bar);
  save(); render();
  toast((stopped?'已停止，':'')+'为 '+done+' 个单词补好例句');
}

/* ============ 全局模糊搜索 ============ */
function fuzzyScore(q,text){
  text=String(text||'').toLowerCase();
  q=String(q||'').toLowerCase();
  if(!q||!text) return 0;
  const si=text.indexOf(q);
  if(si>=0) return 100-si*0.5;
  let pos=0,sum=0;
  for(const ch of q){
    const idx=text.indexOf(ch,pos);
    if(idx<0) return 0;
    sum+=idx; pos=idx+1;
  }
  return Math.max(1,50-sum/q.length);
}
function noteText(n){
  const d=document.createElement('div'); d.innerHTML=n.content||'';
  return d.textContent.replace(/\s+/g,' ').trim();
}
function markHit(text,q){
  const t=esc(text);
  const s=String(q||'').trim();
  if(!s) return t;
  const qs=s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  try{ return t.replace(new RegExp('('+qs+')','ig'),'<mark>$1</mark>'); }catch(_){ return t; }
}
function searchNotes(q){
  const out=[];
  state.notes.forEach(n=>{
    const title=n.title||'';
    const text=noteText(n);
    let best=fuzzyScore(q,title)*1.2;
    const idx=text.toLowerCase().indexOf(q.toLowerCase());
    if(idx>=0) best=Math.max(best,90-idx*0.05);
    else{
      const m=fuzzyScore(q,text)*0.55;
      best=Math.max(best,m);
    }
    if(best>0) out.push({n,best,text});
  });
  out.sort((a,b)=>b.best-a.best);
  return out.slice(0,20);
}
function renderSearch(){
  $('#paneTitle').textContent='搜索';
  $('#btnNewNote').style.display='none';
  const box=$('#noteList');
  const q=(ui.search||'').trim();
  if(!q){
    const organizeN=isCommercialProduct()?state.words.filter(aPending).length+ocrInboxRead().length:0;
    const shortcuts=isCommercialProduct()?'<div class="search-shortcuts">'+
      '<button class="btn" type="button" data-search-act="words">📚 浏览词库（'+state.words.length+' 个）</button>'+
      (organizeN?'<button class="btn" type="button" data-search-act="organize">📥 待整理（'+organizeN+'）</button>':'')+
      '</div>':'';
    box.innerHTML='<div class="empty-state">搜索单词或笔记内容<br>单词支持模糊匹配：dl → deadline，pi → pitch'+shortcuts+'</div>';
    return;
  }
  const hits=[];
  state.words.forEach(w=>{
    const fields=[{t:w.term,w:10},{t:w.phonetic||'',w:6},{t:w.definition||'',w:5}];
    (w.examples||[]).forEach(x=>{ fields.push({t:x.en,w:4},{t:x.cn||'',w:3}); });
    (w.collocations||[]).forEach(c=>fields.push({t:c,w:5}));
    (w.tags||[]).forEach(t=>fields.push({t:t,w:4}));
    let best=0;
    fields.forEach(f=>{ const s=fuzzyScore(q,f.t)*f.w/10; if(s>best) best=s; });
    if(best>0) hits.push({w,best});
  });
  hits.sort((a,b)=>b.best-a.best);
  const notes=searchNotes(q);
  let h='';
  if(notes.length){
    h+='<div class="sr-group"><div class="sr-group-title">笔记 <span>'+notes.length+'</span></div><div class="sr-notes">'+
      notes.map(r=>{
        const text=r.text;
        const i=text.toLowerCase().indexOf(q.toLowerCase());
        const s=i>=0?text.slice(Math.max(0,i-24),i+56):text.slice(0,72);
        return '<div class="sr-note" data-srnote="'+r.n.id+'">'+
          '<div class="t">'+markHit(r.n.title||'无标题',q)+'</div>'+
          '<div class="s">'+markHit((i>24?'…':'')+s,q)+'</div>'+
        '</div>';
      }).join('')+'</div></div>';
  }
  h+='<div class="sr-group"><div class="sr-group-title">单词 <span>'+hits.length+'</span></div>'+
    (hits.length?'<div class="words-grid" style="padding:0 0 14px">'+hits.map(x=>wordCardHTML(x.w)).join('')+'</div>'
      :'<div class="empty-state" style="padding:20px 0 40px;font-size:13px">没有匹配「'+esc(q)+'」的单词</div>')+'</div>';
  box.innerHTML=h;
}


