// Edition declarations are an operator provenance contract, not a heuristic
// based on MIX filenames. All selected object bytes still use the existing SHA
// verification and deferred-loader protocol.
import {RA2_REQUIRED, isRa2RetailPath} from './ra2-retail.764656b2dd54e3a5.js';
import {readRemoteManifest,loadRemoteProfile} from './ra2-resources.598bbb431ef8aa5f.js';
import {createRuntimeLoader} from './ra2-runtime.e686dc794d1aa70c.js';

const forbiddenMd=value=>/(?:md[0-9]*|mapsmo[0-9]+)\.[a-z0-9]+$/i.test(value);
const leaf=value=>value.split('/').at(-1);
export function projectRa2Manifest(data){
    if(data?.format!=='vera20k-resources'||data.version!==1||!Array.isArray(data.files)||data.files.length>12000)
        throw Error('不支持的资源清单');
    const ra2=data.editions?.ra2;
    if(!ra2) {
        const missing=RA2_REQUIRED.filter(path=>!data.files.some(row=>typeof row?.path==='string'&&row.path.toLowerCase()===path));
        throw Error(missing.length?'该资源清单缺少原版档案：'+missing.join('、')+'。':'该资源清单没有标记可用的原版 RA2 资源分组。');
    }
    if(!Array.isArray(ra2.bootstrap)||ra2.bootstrap.length>12000||ra2.bootstrap.some(path=>typeof path!=='string'||!(isRa2RetailPath(path)||/^subtitle\.txt$/i.test(path)||/^A00_F00E\.BIK$/i.test(path))))
        throw Error('无效的原版 RA2 启动分组');
    const bootstrap = new Set(ra2.bootstrap.map(path=>path.toLowerCase()));
    const missing=RA2_REQUIRED.filter(path=>!bootstrap.has(path));
    if(missing.length) throw Error('该资源清单缺少原版档案：'+missing.join('、')+'。');
    const runtime={}, selected=new Set(bootstrap);
    if(ra2.runtime!==undefined&&(!ra2.runtime||typeof ra2.runtime!=='object'||Array.isArray(ra2.runtime)))
        throw Error('无效的原版 RA2 动态资源目录');
    for (const [group, entries] of Object.entries(ra2.runtime??{})) {
        if(!['maps','movies','music','audio','archives'].includes(group)||!entries||typeof entries!=='object'||Array.isArray(entries))
            throw Error('无效的原版 RA2 动态资源分组');
        const verified=[];
        for(const [logical,stored] of Object.entries(entries)) {
            if(typeof stored!=='string'||forbiddenMd(logical)||forbiddenMd(leaf(stored))||
               (group==='audio'&&(!/^audio\.mix$/i.test(logical)||!/^audio\.mix$/i.test(leaf(stored))))||
               (group==='archives'&&(!isRa2RetailPath(logical)||!isRa2RetailPath(leaf(stored))||logical.toLowerCase()!==leaf(stored).toLowerCase())))
                throw Error('原版分组含资料片或非原版资源：'+logical);
            selected.add(stored.toLowerCase()); verified.push([logical,stored]);
        }
        runtime[group]=Object.fromEntries(verified);
    }
    return {format:data.format,version:data.version,label:data.label,profiles:{ra2:ra2.bootstrap},runtime,
        files:data.files.filter(row=>typeof row?.path==='string'&&selected.has(row.path.toLowerCase()))};
}
export function readRa2Manifest(url, options) {
    return readRemoteManifest(url,{...options,projectManifest:projectRa2Manifest,requiredPaths:RA2_REQUIRED});
}
export async function primeRa2Remote(manifest, engine, {onProgress,onRuntime,signal,fetchImpl,cacheStorage}={}) {
    const entries=await loadRemoteProfile(manifest,'ra2',{onProgress,signal,fetchImpl:fetchImpl??globalThis.fetch});
    if(!manifest.runtime.size) return {entries};
    if(typeof engine.configure_remote_assets!=='function'||typeof engine.finish_remote_asset!=='function') throw Error('原版引擎不支持此清单的动态加载');
    const loader=createRuntimeLoader({catalog:manifest.runtime,complete:engine.finish_remote_asset,onState:onRuntime,cacheStorage,fetchImpl:fetchImpl??globalThis.fetch,cacheName:'vera20k-toy-ra2-runtime-v1'});
    const catalog=Object.fromEntries([...manifest.runtime].map(([key,row])=>[key,{size:row.size,sha256:row.sha256,duration_seconds:row.duration_seconds,bank:row.bank}]));
    return {entries,loader,activate:()=>engine.configure_remote_assets(JSON.stringify(catalog),loader.request)};
}
