import init, {fonts_ready, import_file, prepare_audio, restore_user_file, set_persistence_callbacks, set_lifecycle_callback, start_game, start_ra2} from './pkg/vera20k.js';
import {planUserRestore} from './user-data.mjs';
import {entriesFromFolder,entriesFromDrop,entriesFromZip,downloadZip,libraryFromEntries,RA2_REQUIRED,isRa2RetailPath} from './resources.mjs';
import {installFullscreen} from './fullscreen.mjs';
const $=id=>document.getElementById(id);
globalThis.vera20kToggleFullscreen=installFullscreen(document,$('game'),$('fullscreen-status'),message=>{
 $('fullscreen-status').textContent=message;
});
if(typeof $('game').requestFullscreen==='function'&&typeof document.exitFullscreen==='function'){
 globalThis.vera20kBattlefieldFullscreen=globalThis.vera20kToggleFullscreen;
 globalThis.vera20kBattlefieldFullscreenAvailability=globalThis.vera20kToggleFullscreen.setBattlefieldAvailable;
}
const status=$('status'), button=$('start'), files=$('files');
const ra2Entry=globalThis.location?.hash==='#start-ra2';
const ra2Required=typeof RA2_REQUIRED==='undefined'?['ra2.mix','language.mix','multi.mix']:RA2_REQUIRED;
if(ra2Entry){$('import-title').textContent='导入原版红警 2 游戏文件';}

let selectionRevision=0, restoreRevision=0, engineLoading=false;
let ready=false, busy=false, failed=false, selecting=false, selected=[];
let importController,lastImport,exiting=false;
const editionSelector=$('edition-switch');
editionSelector.querySelector('input[value='+(ra2Entry?'ra2':'yr')+']').checked=true;
editionSelector.addEventListener('change', ({target}) => {
 const url=new URL(location.href);
 url.hash=target.value==='ra2'?'start-ra2':'';
 history.replaceState(null,'',url);
 location.reload();
});
const store=globalThis.createVeraStorage('vera20k-pages-'+(ra2Entry?'ra2':'yr')+'-layout-c3475e7d',{migrateLegacy:false});
const enginePin='f0e5a0ebb2b250b745ed984232336af191f257d9';
const priorBackupPin='79edebfa25eb3411105117409a3363497e4529b6';
let storageAvailable=false, cachedSelection=false, saving=false;
const pending=new Map();
let saveTask;
window.addEventListener('beforeunload',event=>{if(pending.size){event.preventDefault();event.returnValue='';}});
function storageStatus(message,error=false){$('storage-status').textContent=message;$('storage-status').classList.toggle('error',error);if(error)$('storage-panel').open=true;}
const userPath=path=>typeof path==='string'&&(path==='/config.toml'||/^\/(retail|saves)\/.+/.test(path))&&!path.split('/').some(part=>part==='..'||part==='.');
function flushUserData(){
 if(saving)return saveTask;
 if(!storageAvailable)return Promise.resolve();
 saving=true;storageStatus('正在保存到本机…');
 saveTask=(async()=>{
 try{
  while(pending.size){
   const [path,row]=pending.entries().next().value;
   if(row)await store.write(row);else await store.remove(path);
   if(pending.get(path)===row)pending.delete(path);
  }
  $('retry-storage').hidden=true;storageStatus('本机数据已保存');
 }catch(error){storageStatus(`保存失败：${error.message}。请重试或导出备份。`,true);$('retry-storage').hidden=false;}
 finally{saving=false;}
 })();
 return saveTask;
}
globalThis.vera20kPersistWrite=(path,bytes,modified_ms)=>{
 if(!userPath(path))return;
 // wasm-bindgen lends a view into Wasm memory only for this call.
 pending.set(path,{path,bytes:bytes.slice(),modified_ms});void flushUserData();
};
globalThis.vera20kPersistRemove=path=>{if(userPath(path)){pending.set(path,null);void flushUserData();}};
function downloadUserBackup(rows,name){
 const data={format:'vera20k-web-user-data',version:1,files:rows.map(row=>({...row,bytes:Array.from(row.bytes)}))};
 const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('export-data').onclick=async()=>{
 try{
  const rows=new Map((storageAvailable?await store.users():[]).map(row=>[row.path,row]));
  for(const [path,row] of pending){if(row)rows.set(path,row);else rows.set(path,{path,bytes:new Uint8Array(),modified_ms:Date.now(),deleted:true});}
  downloadUserBackup([...rows.values()],'vera20k-backup.json');
 }catch(error){storageStatus(`导出失败：${error.message}`,true);}
};
async function exportPreservedUsers(pin){
 try{
  const rows=await store.preservedUsers(pin);
  if(rows===null)throw Error('这个版本没有保存升级前备份。');
  downloadUserBackup(rows,'vera20k-before-'+pin.slice(0,12)+'.json');
 }catch(error){storageStatus(error.message,true);}
}
$('export-before-upgrade').onclick=()=>exportPreservedUsers(enginePin);
$('export-prior-upgrade').onclick=()=>exportPreservedUsers(priorBackupPin);
$('import-data').onclick=()=>{$('backup-file').value='';$('backup-file').click();};
$('backup-file').onchange=async()=>{
 const file=$('backup-file').files[0];if(!file)return;
 try{
  if(file.size>128*1024**2)throw Error('备份文件过大');
  const data=JSON.parse(await file.text());
  if(data.format!=='vera20k-web-user-data'||data.version!==1||!Array.isArray(data.files))throw Error('备份格式不受支持');
  const paths=new Set();
  const rows=data.files.map(row=>{
   if((row.deleted!==undefined&&typeof row.deleted!=='boolean')||!userPath(row.path)||paths.has(row.path)||!Number.isSafeInteger(row.modified_ms)||row.modified_ms<0||!Array.isArray(row.bytes)||!row.bytes.every(byte=>Number.isInteger(byte)&&byte>=0&&byte<=255))throw Error('备份含有无效数据');
   paths.add(row.path);return {...row,bytes:Uint8Array.from(row.bytes)};
  });
  await store.importUsers(rows);
  storageStatus('备份已导入，下次启动游戏时生效');
 }catch(error){storageStatus(`导入失败：${error.message}`,true);}
};
const droppedPaths=new WeakMap();
const relativePath=file=>droppedPaths.get(file) ?? (file.webkitRelativePath ? file.webkitRelativePath.split('/').slice(1).join('/') : file.name);
const sizeLabel=bytes=>bytes>=1024**3 ? `${(bytes/1024**3).toFixed(1)} GB` : `${Math.max(1,Math.round(bytes/1024**2))} MB`;
function missingRa2Archives(){
 const rootNames=new Set(selected.map(file=>relativePath(file).toLowerCase()));
 return ra2Required.filter(name=>!rootNames.has(name));
}
function syncButton(){
 button.disabled=exiting||!ready||busy||failed||selecting||!selected.length;
 const ra2Available=typeof start_ra2==='function';
 $('edition-switch').hidden=!ra2Available;
 const missing=missingRa2Archives();
 if(ra2Entry&&(!ra2Available||missing.length>0))button.disabled=true;
 editionSelector.disabled=busy||exiting;
 $('ra2-resource-note').textContent=selected.length&&missing.length?`原版红警 2 缺少：${missing.join('、')}`:'';
 $('start-label').textContent=busy?'正在进入战场…':!ready?'正在准备游戏…':'开始游戏';
 $('choose-folder').disabled=exiting||busy||failed||selecting;
 $('change-folder').disabled=exiting||busy||failed||selecting;
 for(const id of ['choose-zip','zip-url','download-zip','cache-resources','clear-cache','retry-cache'])$(id).disabled=exiting||busy||failed||selecting||document.body.classList.contains('playing');
 $('retry-import').hidden=!lastImport||busy||failed||selecting;
 $('import-data').disabled=exiting||busy||selecting||document.body.classList.contains('playing')||!storageAvailable;
}
function feedback(message,error=false){$('feedback').textContent=message;$('feedback').classList.toggle('error',error);}
function fail(message,detail=message){
 if(failed)return;
 failed=true;busy=false;document.body.classList.remove('playing');
 feedback(message,true);$('error-message').textContent=detail;$('error-details').hidden=false;$('retry').hidden=false;
 $('button-caption').textContent='重新加载后可以再次选择目录';syncButton();
}
function progress(value,detail){
 const percent=Math.max(0,Math.min(100,Math.round(value)));
 $('progress-area').hidden=false;$('progress-fill').style.width=`${percent}%`;
 $('progress').setAttribute('aria-valuenow',String(percent));$('progress-percent').textContent=`${percent}%`;$('progress-detail').textContent=detail;
}
function enterGame(){
 if(failed)return;
 busy=false;document.body.classList.add('playing');
 const canvas=$('game').querySelector('canvas');if(canvas)canvas.focus({preventScroll:true});
}
async function finishExit(){
 if(exiting)return;
 exiting=true;busy=false;
 const canvas=$('game').querySelector('canvas');if(canvas)canvas.hidden=true;
 document.body.classList.remove('playing');syncButton();
 feedback('游戏已停止，正在保存本机数据…');
 await flushUserData();
 if(pending.size){feedback('游戏已退出，但有数据尚未保存。请重试保存或导出备份后再关闭页面。',true);return;}
 feedback('游戏已退出，数据已保存。若页面未自动关闭，请手动关闭此标签页。');
 window.close();
}
function engineStatus(message){
 if(exiting)return;
 status.textContent=message;
}
function engineLifecycle(event){
 if(event?.type==='engine-error'||event?.type==='engine-exited'&&event.error)fail('引擎已停止，请查看详细信息。',String(event.error));
 else if(event?.type==='engine-exited')void finishExit();
}
window.addEventListener('error',event=>{if(busy||document.body.classList.contains('playing'))fail('游戏运行出错，请查看错误详情。',event.message||String(event.error));});
window.addEventListener('unhandledrejection',event=>{if(busy||document.body.classList.contains('playing'))fail('游戏运行出错，请查看错误详情。',String(event.reason));});
$('retry').onclick=()=>{if(!ready){failed=false;$('retry').hidden=true;$('error-details').hidden=true;void prepareEngine();}else location.reload();};
function selectResources(chosen,folderName){
 selectionRevision++;
 const keep=chosen;
 const rootNames=new Set(keep.filter(file=>!relativePath(file).includes('/')).map(file=>file.name.toLowerCase()));
 if(ra2Entry ? ra2Required.some(name=>!rootNames.has(name)) : !rootNames.has('ra2.mix')||!rootNames.has('ra2md.mix'))throw Error('请选择对应版本的完整资源；旧选择保留');
 selected=keep;cachedSelection=false;
 $('folder-name').textContent=folderName;
 $('folder-meta').textContent=`${selected.length} 个资源文件 · ${sizeLabel(selected.reduce((sum,file)=>sum+file.size,0))}`;
 $('choose-folder').hidden=true;$('folder-selected').hidden=false;
 $('button-caption').textContent='首次读取可能需要一些时间，请保持页面打开';
 feedback(ready?(ra2Entry?'资源已就绪，点击「开始游戏」。':'资源已就绪，点击「开始游戏」。'):'游戏目录已选好，正在准备网页引擎，请稍候…');syncButton();
}
function resourceFiles(library){
 return library.files.map(entry=>{
  const file=entry.blob instanceof File?entry.blob:new File([entry.blob],entry.path.split('/').at(-1),{type:entry.blob.type,lastModified:0});
  droppedPaths.set(file,entry.path);return file;
 });
}
async function saveSelection(chosen,label){
 await store.saveLibrary(label,chosen.map(file=>({path:relativePath(file),file})));
 cachedSelection=true;$('retry-cache').hidden=true;storageStatus('资源已缓存；设置与存档独立保留');
}
function resourceProgress(value){
 const detail=value.phase+(value.file?' · '+value.file:` · ${sizeLabel(value.loaded)}${value.total?' / '+sizeLabel(value.total):''}`);
 progress(value.total?value.loaded/value.total*100:0,detail);feedback(detail);
}
async function importResources(read,label){
 if(selecting||busy||failed||document.body.classList.contains('playing'))return;
 const controller=new AbortController();importController=controller;
 lastImport=()=>importResources(read,label);selectionRevision++;selecting=true;
 $('cancel-import').hidden=false;$('cancel-import').disabled=false;$('retry-cache').hidden=true;syncButton();
 try{
  const entries=await read({signal:controller.signal,onProgress:resourceProgress});controller.signal.throwIfAborted();
  const candidate=libraryFromEntries(entries,label,undefined,ra2Entry?"ra2":"yr"),chosen=resourceFiles(candidate);controller.signal.throwIfAborted();
  let cached=false,cacheError;
  if($('cache-resources').checked){
   $('cancel-import').disabled=true;feedback('资源校验完成，正在原子保存缓存…');
   try{await saveSelection(chosen,candidate.label);cached=true;}catch(error){cacheError=error;}
  }
  selectResources(chosen,candidate.label);cachedSelection=cached;lastImport=undefined;
  if(cacheError){storageStatus(`缓存失败：${cacheError.message}。旧缓存保留，当前资源仍可启动。`,true);$('retry-cache').hidden=false;}
  else if(!cached)storageStatus('本次不缓存资源；旧缓存与用户数据保留');
 }catch(error){feedback(controller.signal.aborted?'已取消；旧资源、缓存和用户数据保留。':`${error.message}；旧资源、缓存和用户数据保留。`,!controller.signal.aborted);}
 finally{if(importController===controller){importController=undefined;selecting=false;$('cancel-import').hidden=true;$('progress-area').hidden=true;syncButton();}}
}
files.onchange=()=>{
 const chosen=[...files.files];if(!chosen.length)return;
 void importResources(options=>entriesFromFolder(chosen,options),chosen[0].webkitRelativePath.split('/')[0]||'本地资源');
};
function chooseFolder(){files.value='';files.click();}
$('choose-folder').onclick=chooseFolder;$('change-folder').onclick=chooseFolder;
$('choose-zip').onclick=()=>{$('zip-file').value='';$('zip-file').click();};
function importZip(file){return importResources(options=>entriesFromZip(file,{...options,edition:ra2Entry?"ra2":"yr"}),file.name||'本地 ZIP');}
$('zip-file').onchange=()=>{const file=$('zip-file').files[0];if(file)void importZip(file);};
$('zip-form').onsubmit=event=>{
 event.preventDefault();const url=$('zip-url').value.trim();let label='远程 ZIP';
 try{label='ZIP · '+new URL(url).hostname;}catch{}
 void importResources(async options=>entriesFromZip(await downloadZip(url,options),{...options,edition:ra2Entry?"ra2":"yr"}),label);
};
$('cancel-import').onclick=()=>importController?.abort();
$('retry-import').onclick=()=>{if(lastImport)void lastImport();};
$('retry-cache').onclick=async()=>{
 if(selecting||busy||failed||!selected.length)return;
 selecting=true;syncButton();
 try{await saveSelection(selected,$('folder-name').textContent);}catch(error){storageStatus(`缓存失败：${error.message}；旧缓存保留。`,true);}
 finally{selecting=false;syncButton();}
};
const dropZone=$('drop-zone');let dragDepth=0;
for(const type of ['dragenter','dragover','dragleave','drop'])document.addEventListener(type,event=>event.preventDefault());
dropZone.addEventListener('dragenter',()=>{if(!busy&&!failed&&!selecting){dragDepth++;dropZone.classList.add('dragging');}});
dropZone.addEventListener('dragleave',()=>{dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)dropZone.classList.remove('dragging');});
dropZone.addEventListener('drop',event=>{
 dragDepth=0;dropZone.classList.remove('dragging');if(busy||failed||selecting)return;
 const items=[...event.dataTransfer.items].filter(item=>item.kind==='file'),file=items.length===1&&items[0].getAsFile();
 if(file&&/\.zip$/i.test(file.name)){void importZip(file);return;}
 void importResources(options=>entriesFromDrop(items,options),'拖入的游戏资源');
});
button.onclick=()=>launch(ra2Entry);
async function launch(ra2){
 if(button.disabled||busy||document.body.classList.contains('playing'))return;
 busy=true;syncButton();feedback('正在读取游戏资源，请保持页面打开。');
 let loaded=0;const launchFiles=ra2?selected.filter(file=>typeof isRa2RetailPath==='undefined'||isRa2RetailPath(relativePath(file))):selected;const total=launchFiles.reduce((sum,file)=>sum+file.size,0);
 try{
  prepare_audio();
  for(const file of launchFiles){
   progress(loaded/total*90,`正在读取 ${file.name}`);
   import_file(relativePath(file),new Uint8Array(await file.arrayBuffer()));loaded+=file.size;
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  progress(95,'正在准备战场…');feedback('游戏即将启动。');
  // Engine readiness and resource caching are independent of user data. Never
  // start from retail defaults while the durable settings database is opening.
  progress(95,'正在恢复设置与存档…');
  await store.open();storageAvailable=true;
  await store.preserveUsers(enginePin);
  $('export-before-upgrade').disabled=false;
  const restored=planUserRestore(await store.users(),ra2);
  for(const row of restored.imports)import_file(row.name,row.bytes);
  for(const row of restored.files)restore_user_file(row.path,row.bytes,row.modified_ms);
  if(restored.retained.length)storageStatus(`${restored.retained.length} 条旧版记录仍保留在浏览器和备份中，本引擎未应用：${restored.retained.slice(0,3).join('、')}`);
  $('import-data').disabled=true;
  const canvas=document.createElement('canvas');canvas.tabIndex=0;
  $('game').append(canvas);
  (ra2?start_ra2:start_game)(canvas,engineStatus);
  enterGame();
 }catch(error){fail('读取或启动失败，请重新加载后再试。',String(error));}
}

async function engineBytes(){
 const controller=new AbortController();
 let timer;
 const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>controller.abort(),30000);};
 arm();
 try{
  const response=await fetch(new URL('./pkg/vera20k_bg.wasm',import.meta.url),{signal:controller.signal});
  if(!response.ok)throw Error(`下载引擎失败（HTTP ${response.status}）`);
  const encoding=response.headers.get('Content-Encoding');
  const total=encoding&&encoding!=='identity'?0:Number(response.headers.get('Content-Length'));
  const reader=response.body.getReader(),chunks=[];let loaded=0;
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   chunks.push(value);loaded+=value.length;arm();
   const detail=`正在下载游戏引擎… ${(loaded/1024**2).toFixed(1)} MB${total?' / '+(total/1024**2).toFixed(1)+' MB':''}`;
   if(!selecting){feedback(detail);if(total)progress(loaded/total*100,detail);}
  }
  const bytes=new Uint8Array(loaded);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return bytes;
 }catch(error){if(error.name==='AbortError')throw Error('下载引擎连续 30 秒没有响应，请检查网络并重试');throw error;}
 finally{clearTimeout(timer);}
}
async function prepareEngine(){
 if(engineLoading)return;engineLoading=true;syncButton();
 const started=Date.now();let compiling=false;
 const timer=setInterval(()=>{if(compiling&&!selecting)feedback(`正在准备游戏引擎… 已等待 ${Math.floor((Date.now()-started)/1000)} 秒，较慢的设备可能需要更长时间。`);},8000);
 try{
  if(!navigator.gpu)throw Error('当前浏览器不支持 WebGPU，请使用支持 WebGPU 的新版桌面浏览器。');
  feedback('正在下载游戏引擎… 可以先选择游戏目录。');
  const bytes=await engineBytes();
  compiling=true;feedback('正在准备游戏引擎…');$('progress-area').hidden=true;
  await init({module_or_path:bytes});
  await fonts_ready();
  set_persistence_callbacks(globalThis.vera20kPersistWrite,globalThis.vera20kPersistRemove);
  set_lifecycle_callback(engineLifecycle);
  ready=true;failed=false;
  $('environment').className='environment ready';$('environment-label').textContent='浏览器已就绪';
  if(!selecting)feedback(selected.length?(ra2Entry?'资源已就绪，点击「开始游戏」。':'资源已就绪，点击「开始游戏」。'):'请选择游戏目录；如果正在恢复缓存，也可以稍候。');
 }catch(error){
  $('environment').className='environment error';$('environment-label').textContent='引擎准备失败';
  fail('游戏引擎未能准备好，请查看详情并重试。',String(error));
  $('retry').textContent='重试准备引擎';
 }finally{clearInterval(timer);engineLoading=false;syncButton();}
}
async function restoreStorage(){
 const revision=++restoreRevision,selection=selectionRevision,started=Date.now();
 storageStatus('正在打开本机存储…');
 try{
  await store.open();storageAvailable=true;syncButton();
  $('export-before-upgrade').disabled=(await store.preservedUsers(enginePin))===null;
  $('export-prior-upgrade').hidden=(await store.preservedUsers(priorBackupPin))===null;
  storageStatus('正在恢复上次的游戏资源…');
  const library=await store.library();
  if(revision!==restoreRevision)return;
  if(selection===selectionRevision&&!busy&&library?.files?.length){
   const checked=libraryFromEntries(library.files.map(entry=>({path:entry.path,blob:entry.file})),library.folder,undefined,ra2Entry?"ra2":"yr");
   selectResources(resourceFiles(checked),checked.label);
   cachedSelection=selected.length>0;
  }
  storageStatus(cachedSelection?'已恢复上次资源 · 本机数据就绪':'本机数据就绪 · 设置将自动保存');
  $('retry-storage').hidden=true;
 }catch(error){
  if(revision!==restoreRevision)return;
  storageStatus(`本机数据读取失败（${Math.round((Date.now()-started)/1000)} 秒）：${error.message}。可重新选择目录继续。`,true);
  $('retry-storage').hidden=false;
 }finally{$('export-data').disabled=false;syncButton();}
}
$('retry-storage').onclick=async()=>{await restoreStorage();await flushUserData();};
$('clear-cache').onclick=async()=>{
 try{++restoreRevision;await store.clearLibrary();cachedSelection=false;storageStatus('资源缓存已清除，设置与存档已保留');}
 catch(error){storageStatus(`清除缓存失败：${error.message}`,true);}
};
void restoreStorage();void prepareEngine();
