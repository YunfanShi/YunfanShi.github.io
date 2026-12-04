'use client';
import { workspaceStorage } from '@/lib/sync/repository';


import { sitePrompt, siteConfirm } from '@/lib/site-dialog';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LOCAL_SYNC_STATUS_EVENT } from '@/lib/local-workspace';
import { fetchSyncWithTimeout } from '@/lib/request-timeout';
import { isServerUnavailable } from '@/lib/sync/service-error';
import { getLatestSyncStatus } from '@/lib/sync/status';
import { useAuthMode } from '@/components/auth/auth-mode-provider';
import { getConflicts, getOrCreateDeviceId, getOutbox,getSetting,getV5Conflicts,getV5Outbox,type V5ResourceConflict,type V5ResourceOperation } from '@/lib/sync/outbox';
import {BACKUP_PAGES,legacyBackupPage} from '@/lib/backup/pages';
import SyncConflictReview from './sync-conflict-review';
import {createConflictBatch} from '@/lib/sync/conflict-batch';
import {listOfflineMutations} from '@/lib/offline/workspace';
import {getLatestLaneStates,type LaneState} from '@/lib/sync/scheduler';
import {useLocalSaveState,downloadLocalRecovery} from '@/components/layout/local-durability';
import {getSyncPauseUntil,pauseSync,resumeSync,SYNC_PAUSE_CHANGED_EVENT,SYNC_SYSTEM_PAUSED} from '@/lib/sync/pause';
import type { SyncConflict, SyncDevice, SyncStatusDetail,SyncOperation,SyncResolutionRequest } from '@/types/sync';

function v5ConflictText(value:unknown,deleted:boolean){
  if(deleted)return '（删除）';
  const text=JSON.stringify(value,null,2)??String(value);
  return text.length>12_000?`${text.slice(0,12_000)}\n…内容已截断，请下载完整数据核对`:text;
}
function downloadV5ConflictValue(conflict:V5ResourceConflict,side:'local'|'remote'){
  const local=side==='local',value=local?conflict.localValue:conflict.remoteValue,deleted=local?conflict.localDeleted:conflict.remoteDeleted;
  const blob=new Blob([JSON.stringify({scope:conflict.scope,recordId:conflict.recordId,side,deleted,value:deleted?null:value},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`${conflict.scope}-${conflict.recordId.replace(/[^\p{L}\p{N}._-]+/gu,'_')}-${side}.json`;link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function SyncCenterPanel() {
  const { signedIn } = useAuthMode();
  const [devices, setDevices] = useState<SyncDevice[]>([]);
  const [currentDeviceId, setCurrentDeviceId] = useState('');
  const [pauseUserId,setPauseUserId]=useState<string|null>(null);
  const [pauseUntil,setPauseUntil]=useState<number|null>(null);
  const [pauseNow,setPauseNow]=useState(()=>Date.now());
  const [detail, setDetail] = useState<SyncStatusDetail>({ state: 'guest', pending: 0, conflicts: 0, lastSyncedAt: null });
  const [error, setError] = useState('');
  const [lanes,setLanes]=useState<LaneState[]>([]);
  const [businessPending,setBusinessPending]=useState(0);
  const [blockedCount,setBlockedCount]=useState(0);
  const [reviews,setReviews]=useState<Array<{conflict:SyncConflict;raw:string|null;generation:number}>>([]);
  const [pending,setPending]=useState<SyncOperation[]>([]);
  const [v5Pending,setV5Pending]=useState<V5ResourceOperation[]>([]);
  const [v5Conflicts,setV5Conflicts]=useState<V5ResourceConflict[]>([]);
  const refreshReview=useCallback(async()=>{
    let stage='conflicts';
    try {
      const conflicts=await getConflicts();
      stage='legacy-outbox';
      const operations=await getOutbox();
      stage='v5-outbox';
      const resourceOperations=await getV5Outbox();
      stage='v5-conflicts';
      const resourceConflicts=await getV5Conflicts();
      const snapshots=conflicts.map(conflict=>({conflict,raw:workspaceStorage.getItem(conflict.key)}));
      setReviews(previous=>snapshots.map(snapshot=>{
        const old=previous.find(row=>row.conflict.operationId===snapshot.conflict.operationId);
        return old&&old.raw===snapshot.raw&&old.conflict.remoteRevision===snapshot.conflict.remoteRevision&&old.conflict.remoteHash===snapshot.conflict.remoteHash
          ?old:{...snapshot,generation:(old?.generation??0)+1};
      }));
      setPending(operations);
      setV5Pending(resourceOperations);
      setV5Conflicts(resourceConflicts);
      stage='active-user';
      const owner=await getSetting<string>('activeUserId');
      stage='offline-outbox';
      const queued=owner?await listOfflineMutations(owner):[];
      stage='rejected-operations';
      const rejected=await getSetting<unknown[]>('rejectedOperations')??[];
      setBusinessPending(queued.length);setBlockedCount(queued.filter(op=>op.blocked).length+rejected.length);
      setError('');
    } catch (cause) {
      const names:Record<string,string>={conflicts:'v4 冲突','legacy-outbox':'v4 待办','v5-outbox':'v5 待办','v5-conflicts':'v5 冲突','active-user':'账号上下文','offline-outbox':'离线业务队列','rejected-operations':'拒绝操作列表'};
      const errorName=cause instanceof Error&&cause.name?cause.name:'UnknownError';
      setError(`本机同步队列读取失败：${names[stage]??stage}（${errorName}）。队列未修改；请勿清理浏览器数据。`);
    }
  },[]);
  async function refreshAllV5(){
    if(SYNC_SYSTEM_PAUSED)return;
    if(!signedIn||detail.state==='syncing')return;
    if(!(await siteConfirm('先下载包含待上传修改和冲突的本机恢复副本，再校验 V5 全部资源并重建同步游标。失败时本机数据会保留；确认与 V5 云端内容完全相同的旧冲突会归档。继续吗？')))return;
    try{if(await downloadLocalRecovery())window.dispatchEvent(new Event('jackyun-sync-v5-refresh'));}
    catch(cause){setError(cause instanceof Error?cause.message:'恢复副本未完整生成，重新获取已取消。');}
  }

  const load = useCallback(async () => {
    if(SYNC_SYSTEM_PAUSED)return;
    setError('');
    try {
      const deviceId = await getOrCreateDeviceId();
      const deviceResponse = await fetchSyncWithTimeout('/api/sync/devices');
      if (!deviceResponse.ok) {
        const failed = deviceResponse;
        const payload = await failed.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
        throw Object.assign(new Error(payload?.error?.code ? `同步中心加载失败：${payload.error.code}` : `同步中心加载失败 (${failed.status})`),{status:failed.status});
      }
      const devicePayload = await deviceResponse.json() as { devices: SyncDevice[] };
      setCurrentDeviceId(deviceId);
      setDevices(devicePayload.devices);
    } catch (cause) { setError(isServerUnavailable(cause,navigator.onLine)?'':cause instanceof Error ? cause.message : '同步中心加载失败'); }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(), 0);
    const listener = (event: Event) => {
      const next = (event as CustomEvent<SyncStatusDetail>).detail;
      setDetail(next);
      if(next.state!=='syncing')void refreshReview();
    };
    queueMicrotask(() => { const current = getLatestSyncStatus(); if (current) setDetail(current);void refreshReview(); });
    const onLane=()=>{void getSetting<string>('activeUserId').then(owner=>setLanes(getLatestLaneStates().filter(row=>row.userId===owner)));};
    queueMicrotask(onLane);window.addEventListener('jackyun-sync-lane',onLane);
    window.addEventListener(LOCAL_SYNC_STATUS_EVENT, listener);
    const onLocal=()=>void refreshReview();
    for(const name of ['storage','jackyun-sync-edit','focus'])window.addEventListener(name,onLocal);
    return () => { window.removeEventListener('jackyun-sync-lane',onLane);window.clearTimeout(initialLoad); window.removeEventListener(LOCAL_SYNC_STATUS_EVENT, listener);for(const name of ['storage','jackyun-sync-edit','focus'])window.removeEventListener(name,onLocal); };
  }, [load,refreshReview]);

  useEffect(()=>{
    let active=true;
    let owner:string|null=null;
    const refreshPause=async()=>{
      const nextOwner=signedIn?await getSetting<string>('activeUserId'):null;
      if(!active)return;
      owner=nextOwner??null;setPauseUserId(owner);
      setPauseUntil(owner?getSyncPauseUntil(owner):null);setPauseNow(Date.now());
    };
    void refreshPause();
    const onPauseChange=(event:Event)=>{
      const changed=(event as CustomEvent<{userId?:string}>).detail?.userId;
      if(!changed||changed===owner)void refreshPause();
    };
    const onStorage=(event:StorageEvent)=>{if(event.key?.startsWith('jackyun_sync_pause_until_v1:'))void refreshPause();};
    const timer=window.setInterval(()=>{if(owner){setPauseUntil(getSyncPauseUntil(owner));setPauseNow(Date.now());}},1000);
    window.addEventListener(SYNC_PAUSE_CHANGED_EVENT,onPauseChange);
    window.addEventListener('storage',onStorage);
    return()=>{active=false;window.clearInterval(timer);window.removeEventListener(SYNC_PAUSE_CHANGED_EVENT,onPauseChange);window.removeEventListener('storage',onStorage);};
  },[signedIn]);

  function changeSyncPause(minutes:15|30|null){
    if(!pauseUserId)return;
    try{
      if(minutes===null)resumeSync(pauseUserId);
      else pauseSync(pauseUserId,minutes);
      setPauseUntil(getSyncPauseUntil(pauseUserId));setPauseNow(Date.now());
    }catch{
      setError('无法保存本机暂停状态，请检查浏览器是否允许本站保存数据。');
    }
  }

  function submitResolution(request:SyncResolutionRequest) {
    if(SYNC_SYSTEM_PAUSED)return;
    setDetail(current=>({...current,state:'syncing',error:undefined,progress:'正在核对版本并上传合并结果…'}));
    window.dispatchEvent(new CustomEvent('jackyun-sync-resolve',{detail:request}));
  }

  async function resolveAll(choice:'local'|'remote'){
    if(SYNC_SYSTEM_PAUSED)return;
    const count=reviews.length+v5Conflicts.length;
    if(!count)return;
    const batch=createConflictBatch(crypto.randomUUID(),choice,reviews,v5Conflicts);
    if(!await siteConfirm(`对当前 ${count} 项冲突全部使用${choice==='remote'?'云端':'本机'}内容？另一侧的冲突内容将被替换，包括删除状态。确认后有新变化的项目会保留，需重新选择。`))return;
    setDetail(current=>({...current,state:'syncing',error:undefined,progress:`正在处理 ${count} 项冲突选择…`}));
    window.dispatchEvent(new CustomEvent('jackyun-sync-resolve-batch',{detail:batch}));
  }

  const openDevices = useMemo(() => devices.filter((device) => !device.revokedAt), [devices]);

  async function rename(device: SyncDevice) {
    if(SYNC_SYSTEM_PAUSED)return;
    const name = (await sitePrompt('设备名称', device.name))?.trim();
    if (!name) return;
    const response = await fetchSyncWithTimeout('/api/sync/devices', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: device.id, name }) });
    if (response.ok) await load(); else setError('设备改名失败');
  }

  async function revoke(device: SyncDevice) {
    if(SYNC_SYSTEM_PAUSED)return;
    if (device.id === currentDeviceId || !(await siteConfirm(`撤销设备“${device.name}”？`))) return;
    const response = await fetchSyncWithTimeout('/api/sync/devices', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: device.id }) });
    if (response.ok) await load(); else setError('撤销设备失败');
  }

  const local=useLocalSaveState();
  const pauseSeconds=pauseUntil?Math.max(0,Math.ceil((pauseUntil-pauseNow)/1000)):0;
  const pauseCountdown=`${Math.floor(pauseSeconds/60)}:${String(pauseSeconds%60).padStart(2,'0')}`;
  const status = SYNC_SYSTEM_PAUSED?'云端同步已暂停；数据和最多十个本地增量版本仅保存在此设备':local==='storage_error'?'本机保存未完成，请下载恢复副本':local==='saving'?'正在保存到本机':detail.state === 'guest'
    ? '当前为本机模式，登录后才能同步'
    : detail.state === 'auth_required'?'等待重新登录，本机内容和队列保留'
    : detail.state === 'access_denied'?'账号或设备权限需要处理，已暂停上传'
    : detail.state === 'synced'
    ? detail.progress?.startsWith('当前页面所需资源已核对')?'当前页面资源已核对；其他页面在打开时分别检查':'同步检查已完成'
    : detail.state === 'conflict' ? '有修改需要你选择；两份内容已保留'
    : detail.state === 'server_unavailable'
      ? '服务器或数据库暂时无法连接；修改仍保存在本机'
    : detail.state === 'offline_pending'
      ? '修改已保存在本机，联网后自动同步'
      : detail.state === 'error'
        ? '自动同步暂时失败'
        : '正在自动同步';

  return <div className="space-y-5">
    <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={downloadLocalRecovery}>下载本机恢复副本</button>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--card-border)] bg-[var(--background)] p-4">
      <div><p className="font-semibold">{status}</p><p className="mt-1 text-xs text-[var(--muted-foreground)]">待上传 {detail.pending} 项 · 待处理冲突 {detail.conflicts} 项{detail.lastSyncedAt ? ` · 最近成功 ${new Date(detail.lastSyncedAt).toLocaleString()}` : ''}</p></div>
      <div className="flex flex-wrap items-center gap-2">
        {SYNC_SYSTEM_PAUSED?<span role="status" className="text-xs text-amber-700">同步系统已暂停，待上传队列原样保留</span>:pauseUntil&&pauseSeconds>0?<><span role="status" className="text-xs text-amber-700">同步已暂停 · {pauseCountdown} 后恢复</span><button type="button" onClick={()=>changeSyncPause(null)} className="rounded-lg border px-3 py-2 text-sm">恢复同步</button></>:signedIn&&<><button type="button" onClick={()=>changeSyncPause(15)} className="rounded-lg border px-3 py-2 text-sm">暂停 15 分钟</button><button type="button" onClick={()=>changeSyncPause(30)} className="rounded-lg border px-3 py-2 text-sm">暂停 30 分钟</button></>}
        <button type="button" disabled={!signedIn || detail.state === 'syncing' || SYNC_SYSTEM_PAUSED} onClick={() => { setDetail((current) => ({ ...current, state: 'syncing', error: undefined, progress: '已收到立即同步请求…' })); window.dispatchEvent(new Event('jackyun-sync-retry')); }} className="rounded-lg bg-[#1a73e8] px-3 py-2 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-60">{SYNC_SYSTEM_PAUSED?'同步已暂停':detail.state === 'syncing' ? '同步中…' : '立即同步'}</button>
        <button type="button" disabled={!signedIn||detail.state==='syncing'} onClick={()=>void refreshAllV5()} className="rounded-lg border border-[var(--card-border)] px-3 py-2 text-sm disabled:opacity-50">设为新设备并重新获取 V5 数据</button>
      </div>
    </div>
    {detail.progress && <p role="status" aria-live="polite" className="text-sm text-[var(--muted-foreground)]">{detail.progress}</p>}
    {error ? <p className="rounded-lg bg-[#fce8e6] px-3 py-2 text-sm text-[#c5221f]">{error}</p> : null}
    <div className="grid gap-2 text-sm sm:grid-cols-3">{(['workspace','business','backup'] as const).map(lane=>{
      const current=lanes.filter(row=>row.lane===lane).at(-1);const name=lane==='workspace'?'工作区同步':lane==='business'?'任务与复习':'自动备份';
      return <div key={lane} className="rounded-lg border border-[var(--card-border)] p-3"><p className="font-medium">{name}</p><p className="mt-1 text-xs text-[var(--muted-foreground)]">{current?.state==='syncing'?'正在处理':current?.state==='auth_required'?'等待登录或权限处理':current?.state==='waiting'?'保留队列，等待重试':current?.lastSuccessAt?'最近一轮已完成':'尚无完成记录'}{lane==='business'?` · ${businessPending} 项待确认`:''}</p>{current?.lastSuccessAt&&<p className="mt-1 text-xs text-[var(--muted-foreground)]">{new Date(current.lastSuccessAt).toLocaleString()}</p>}</div>;
    })}</div>
    {blockedCount>0&&<p role="status" className="text-sm text-amber-700">{blockedCount} 项操作需要检查，原内容已保留，其他项目继续同步。请下载恢复副本后检查账号权限或操作内容。</p>}
    {detail.error ? <p className="rounded-lg bg-[#fce8e6] px-3 py-2 text-sm text-[#c5221f]">{detail.error}</p> : null}
    {reviews.length+v5Conflicts.length>0&&<section aria-label="批量处理同步冲突" className="flex flex-wrap items-center gap-3 border-y border-amber-500/40 py-3"><h2 className="mr-auto text-sm font-semibold">{reviews.length+v5Conflicts.length} 项冲突</h2><button type="button" disabled={!signedIn||detail.state==='syncing'} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50" onClick={()=>void resolveAll('remote')}><span aria-hidden="true" className="material-icons-round text-base">cloud_download</span>全部使用云端</button><button type="button" disabled={!signedIn||detail.state==='syncing'} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50" onClick={()=>void resolveAll('local')}><span aria-hidden="true" className="material-icons-round text-base">computer</span>全部使用本地</button></section>}
    {reviews.length>0&&<div className="flex items-center justify-between gap-3"><h2 className="font-semibold">检查差异并决定合并结果</h2><button type="button" disabled={SYNC_SYSTEM_PAUSED||detail.state==='syncing'} className="rounded-lg border border-[var(--card-border)] px-3 py-2 text-sm disabled:opacity-50" onClick={()=>{void refreshReview();window.dispatchEvent(new Event('jackyun-sync-retry'));}}>刷新对比</button></div>}
    {reviews.map(({conflict,raw,generation})=><SyncConflictReview key={`${conflict.operationId}:${generation}`} conflict={conflict} localRaw={raw} disabled={SYNC_SYSTEM_PAUSED||!signedIn||detail.state==='syncing'} onSubmit={submitResolution}/>)}
    {v5Conflicts.length>0&&<section aria-label="v5 资源冲突" className="space-y-3"><h2 className="font-semibold">资源修改需要确认</h2>{v5Conflicts.map(conflict=><article key={conflict.operationId} className="rounded-lg border border-amber-500/50 p-3"><p className="font-medium">{conflict.scope} · {conflict.recordId}</p><p className="mt-1 text-xs leading-5 text-[var(--muted-foreground)]">共同基线：版本 {conflict.baseRevision} · 哈希 {conflict.baseHash?.slice(0,12)??'无'}；云端当前：版本 {conflict.remoteRevision} · 哈希 {conflict.remoteHash?.slice(0,12)??'无'} · {conflict.remoteDeleted?'已删除':'存在'}。本机操作：{conflict.localDeleted?'删除':'修改'} · 检测时间 {new Date(conflict.createdAt).toLocaleString()}。</p><p className="mt-1 text-xs text-[var(--muted-foreground)]">系统确认本机与云端目标内容不同，因此保留两份供你选择；选择前可下载完整副本。</p><div className="mt-2 grid gap-2 sm:grid-cols-2"><div><p className="mb-1 text-xs font-semibold">本机内容</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-[var(--background)] p-2 text-xs">{v5ConflictText(conflict.localValue,conflict.localDeleted)}</pre></div><div><p className="mb-1 text-xs font-semibold">云端内容</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-[var(--background)] p-2 text-xs">{v5ConflictText(conflict.remoteValue,conflict.remoteDeleted)}</pre></div></div><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={!signedIn||detail.state==='syncing'} className="rounded border px-3 py-1.5 text-sm" onClick={()=>window.dispatchEvent(new CustomEvent('jackyun-sync-v5-resolve',{detail:{operationId:conflict.operationId,choice:'local'}}))}>保留本机并重试</button><button type="button" disabled={!signedIn||detail.state==='syncing'} className="rounded border px-3 py-1.5 text-sm" onClick={()=>window.dispatchEvent(new CustomEvent('jackyun-sync-v5-resolve',{detail:{operationId:conflict.operationId,choice:'remote'}}))}>使用云端版本</button><button type="button" className="text-sm underline" onClick={()=>downloadV5ConflictValue(conflict,'local')}>下载本机副本</button><button type="button" className="text-sm underline" onClick={()=>downloadV5ConflictValue(conflict,'remote')}>下载云端副本</button></div></article>)}</section>}
    {(pending.length>0||v5Pending.length>0)&&<details className="rounded-xl border border-[var(--card-border)] p-4 text-sm"><summary className="cursor-pointer font-semibold">查看待上传项目（V5 {v5Pending.length} · 旧队列 {pending.length}）</summary><div className="mt-3 space-y-2">{v5Pending.slice(0,100).map(operation=>{const field=operation.recordId.slice(0,operation.recordId.indexOf(':'));const resumable=operation.scope==='cue'&&field==='cueStudyDrafts'&&!operation.recordId.endsWith(':$keys');return <div key={`v5:${operation.id}`} className="flex flex-wrap justify-between gap-2 rounded-lg bg-[var(--background)] p-3"><div className="min-w-0"><p>{resumable?'未完成的 CUE 学习草稿':`V5 ${operation.scope} 资源`}</p><p className="break-all text-xs text-[var(--muted-foreground)]">{operation.recordId}</p></div><p className="text-xs text-[var(--muted-foreground)]">{operation.deleted?'删除待云端确认':'修改待云端确认'} · 基线版本 {operation.baseRevision}</p></div>;})}{v5Pending.length>100&&<p className="text-xs text-[var(--muted-foreground)]">另有 {v5Pending.length-100} 项 V5 操作仍保留在本机队列中。</p>}{pending.map(operation=><div key={operation.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-[var(--background)] p-3"><div className="min-w-0"><p>{BACKUP_PAGES.find(item=>item.id===legacyBackupPage(operation.key))?.label}</p><p className="break-all text-xs text-[var(--muted-foreground)]">{operation.key}</p></div><p className="text-xs text-[var(--muted-foreground)]">{reviews.some(row=>row.conflict.key===operation.key)?'等待选择合并结果':operation.resolvesOperationId?'合并结果待云端确认':operation.deleted?'删除待确认':'修改待上传'} · 基线版本 {operation.baseRevision}</p></div>)}</div></details>}
    <div className="rounded-xl border border-[var(--card-border)] p-4 text-sm leading-6">
      <h3 className="font-semibold">同步范围</h3>
      <p className="mt-1 text-[var(--muted-foreground)]">CUE、学习记录、课表、答题草稿、页面数据和配置文件保存在本机，不进行工作区云同步。少量界面与学习偏好可单独随账号同步。</p>
      <p className="mt-2 text-xs text-[var(--muted-foreground)]">{SYNC_SYSTEM_PAUSED?'当前版本已全局暂停云端同步。待上传操作和冲突仍保存在本机；有实际数据的页面自动保留最多十个本地增量恢复版本。':'可见页面每30秒检查其他设备的新修改；隐藏页面暂停普通轮询。暂停期间，本机编辑和待上传队列仍会保存，到期自动恢复。暂停只作用于当前浏览器和账号；“立即同步”可提前执行，正在进行的请求会先完成。'}</p>
      <p className="mt-2 text-xs text-[var(--muted-foreground)]">安全例外：密码、登录令牌、个人 API Key、诊断日志不会上传；本地导入的小说正文和音频文件属于设备文件，需在目标设备重新导入。</p>
    </div>
    <div><h3 className="font-semibold">网页与 PWA 设备</h3><div className="mt-2 divide-y divide-[var(--card-border)] rounded-xl border border-[var(--card-border)]">{openDevices.map((device) => <div key={device.id} className="flex items-center gap-3 p-3"><span className="material-icons-round text-[var(--muted-foreground)]">{device.platform === 'pwa' ? 'install_mobile' : 'devices'}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{device.name}{device.id === currentDeviceId ? '（当前）' : ''}</p><p className="text-xs text-[var(--muted-foreground)]">最后活动 {new Date(device.lastSeenAt).toLocaleString()}</p></div><button onClick={() => rename(device)} className="text-xs text-[#1a73e8]">改名</button>{device.id !== currentDeviceId ? <button onClick={() => revoke(device)} className="text-xs text-[#d93025]">撤销</button> : null}</div>)}</div></div>
  </div>;
}
