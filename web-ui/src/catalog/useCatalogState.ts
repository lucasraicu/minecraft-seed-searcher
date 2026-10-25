import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import type {CatalogCapabilitiesResponse,CatalogSnapshotInfo,CatalogCandidate,CatalogDetailResponse,CatalogFavorite,CatalogPreset,FilterRow,BorderSide,AnchorMode,CatalogQueryPayload} from './types';
import {FAVORITES_STORAGE_KEY,MAX_COMPARE_SEEDS,DEFAULT_PAGE_SIZE} from './constants';
import {fetchCatalogCapabilities,fetchCatalogSnapshots,postCatalogQuery,fetchCatalogDetail} from './api';
import {validFavorites, serializeRows, filterLimitsError} from './validation';

export function useCatalogState() {
  const [capabilities,setCapabilities]=useState<CatalogCapabilitiesResponse|null>(null);
  const [snapshots,setSnapshots]=useState<CatalogSnapshotInfo[]>([]);
  const [isInitializing,setIsInitializing]=useState(true),[initError,setInitError]=useState<string|null>(null);
  const [selectedSnapshotId,setSelectedSnapshotId]=useState('');
  const [borderSide,setBorderSide]=useState<BorderSide>(2048),[requestedAnchorMode,setAnchorMode]=useState<AnchorMode>('recommended');
  const [profile,setProfile]=useState('balanced_survival'),[activePresetId,setActivePresetId]=useState<string|null>(null);
  const [filterRows,setFilterRows]=useState<FilterRow[]>([]);
  const [results,setResults]=useState<CatalogCandidate[]>([]),[nextCursor,setNextCursor]=useState<string|null>(null);
  const [isTruncated,setIsTruncated]=useState(false);
  const [unresolvedWorlds,setUnresolvedWorlds]=useState(0);
  const [unresolvedCandidates,setUnresolvedCandidates]=useState<Array<{world_id:string;seed:string;layout_id:string;anchor:number[];border_side:number;status:string;reason:string}>>([]);
  const [totalMatched,setTotalMatched]=useState(0),[hasQueried,setHasQueried]=useState(false);
  const [isQueryLoading,setIsQueryLoading]=useState(false),[isFetchingMore,setIsFetchingMore]=useState(false);
  const [queryError,setQueryError]=useState<string|null>(null),[evidenceLabel,setEvidenceLabel]=useState('Research predictions; structure starts and sampled biome witnesses, not generated-world certification.');
  const [comparedCandidates,setComparedCandidates]=useState<CatalogCandidate[]>([]),[isCompareOpen,setIsCompareOpen]=useState(false);
  const [storageError,setStorageError]=useState<string|null>(null);
  const [favorites,setFavorites]=useState<CatalogFavorite[]>(()=>{
    try {return validFavorites(JSON.parse(localStorage.getItem(FAVORITES_STORAGE_KEY)||'[]'));} catch {return [];}
  });
  useEffect(()=>{try {validFavorites(JSON.parse(localStorage.getItem(FAVORITES_STORAGE_KEY)||'[]'));}
    catch {setStorageError('Saved favorites could not be read. Original storage was preserved; import a valid backup or clear favorites.');}},[]);
  const [isFavoritesOpen,setIsFavoritesOpen]=useState(false),[isExportOpen,setIsExportOpen]=useState(false);
  const [inspectedCandidate,setInspectedCandidate]=useState<{seedString:string;snapshotId:string;worldId:string;layoutId:string}|null>(null);
  const [detailData,setDetailData]=useState<CatalogDetailResponse|null>(null),[isDetailLoading,setIsDetailLoading]=useState(false),[detailError,setDetailError]=useState<string|null>(null);
  const requestEpoch=useRef(0),queryAbort=useRef<AbortController|null>(null),detailAbort=useRef<AbortController|null>(null);
  const detailEpoch=useRef(0),queryAllPending=useRef(false);

  const snapshotsRef=useRef(snapshots);

  const selectedSnapshot=snapshots.find(s=>s.snapshot_id===selectedSnapshotId);
  const pinnedHeader=selectedSnapshot?.header;
  const snapshotRevision=selectedSnapshot?.revision;
  const isV3Snapshot=snapshotRevision==='catalog-snapshot-v3';
  const limitsError=filterLimitsError(filterRows);
  const snapshotCapabilities=(capabilities?.snapshot_id===selectedSnapshotId||capabilities?.current_snapshot_id===selectedSnapshotId)?capabilities:null;

  useEffect(()=>{
    if(!selectedSnapshotId)return;
    const controller=new AbortController();
    void fetchCatalogCapabilities(controller.signal,selectedSnapshotId).then(value=>{
      if(controller.signal.aborted)return;
      if(!value.ok||value.snapshot_id!==selectedSnapshotId)throw Error('Selected snapshot capabilities unavailable.');
      setCapabilities(value);if(value.evidence_label)setEvidenceLabel(value.evidence_label);
    }).catch(error=>{if(!controller.signal.aborted)setQueryError(String(error));});
    return ()=>controller.abort();
  },[selectedSnapshotId]);

  const currentQueryPayload=useMemo<CatalogQueryPayload>(()=>({
    request_revision:'catalog-query-v3',
    edition:'bedrock',
    dimension:'overworld',
    game_build_id:String(pinnedHeader?.game_build_id||''),
    world_settings_id:String(pinnedHeader?.world_settings_id||''),
    catalog_snapshot_id:selectedSnapshotId,
    evidence_policy:'predicted_observations_v3',
    fallback_profile:profile,
    border_side:borderSide,
    anchor_mode:requestedAnchorMode,
    rows:limitsError?[]:serializeRows(filterRows)
  }),[pinnedHeader,selectedSnapshotId,profile,borderSide,requestedAnchorMode,filterRows,limitsError]);
  const payloadKey=JSON.stringify(currentQueryPayload);

  const persistFavorites=useCallback((next:CatalogFavorite[])=>{
    try {const valid=validFavorites(next);localStorage.setItem(FAVORITES_STORAGE_KEY,JSON.stringify(valid));setFavorites(valid);setStorageError(null);return {success:true,message:'Saved on this device.'};}
    catch (error) {const message=`Could not save favorites: ${error instanceof Error?error.message:String(error)}`;setStorageError(message);return {success:false,message};}
  },[]);
  const toggleFavorite=useCallback((c:CatalogCandidate)=>{
    const snapshotId=String(c.snapshot_id||selectedSnapshotId),id=`${snapshotId}:${c.world_id}:${c.layout_id}`;
    const existing=favorites.some(f=>f.id===id);
    return persistFavorites(existing?favorites.filter(f=>f.id!==id):[...favorites,{id,seed:c.seed,world_id:c.world_id,snapshot_id:snapshotId,layout_id:c.layout_id,border_side:c.border_side,anchor_mode:requestedAnchorMode,score:c.score,saved_at:Date.now(),bounds:c.bounds}]);
  },[favorites,persistFavorites,selectedSnapshotId,requestedAnchorMode]);
  const removeFavorite=useCallback((id:string)=>persistFavorites(favorites.filter(f=>f.id!==id)),[favorites,persistFavorites]);
  const clearFavorites=useCallback(()=>persistFavorites([]),[persistFavorites]);
  const importFavorites=useCallback((items:CatalogFavorite[])=>{
    try {const next=new Map(favorites.map(f=>[f.id,f]));for(const f of validFavorites(items))next.set(f.id,f);return persistFavorites([...next.values()]);}
    catch(error) {return {success:false,message:error instanceof Error?error.message:String(error)};}
  },[favorites,persistFavorites]);
  const toggleCompare=useCallback((c:CatalogCandidate)=>setComparedCandidates(prev=>{
    const enriched={...c,snapshot_id:c.snapshot_id||selectedSnapshotId};
    const exists=prev.some(x=>x.world_id===c.world_id&&x.layout_id===c.layout_id&&x.snapshot_id===enriched.snapshot_id);
    return exists?prev.filter(x=>!(x.world_id===c.world_id&&x.layout_id===c.layout_id&&x.snapshot_id===enriched.snapshot_id)):prev.length<MAX_COMPARE_SEEDS?[...prev,enriched]:prev;
  }),[selectedSnapshotId]);
  const removeCompared=useCallback((c:CatalogCandidate)=>setComparedCandidates(prev=>prev.filter(x=>!(x.world_id===c.world_id&&x.layout_id===c.layout_id&&x.snapshot_id===c.snapshot_id))),[]);
  const clearCompared=useCallback(()=>setComparedCandidates([]),[]);

  const inspectCandidate=useCallback(async(seedString:string,snapshotId:string,worldId:string,layoutId:string)=>{
    detailAbort.current?.abort();const controller=new AbortController();detailAbort.current=controller;const epoch=++detailEpoch.current;
    setInspectedCandidate({seedString,snapshotId,worldId,layoutId});setDetailData(null);setDetailError(null);setIsDetailLoading(true);
    const hash=`#catalog?snapshot=${encodeURIComponent(snapshotId)}&world=${encodeURIComponent(worldId)}&layout=${encodeURIComponent(layoutId)}`;
    if(window.location.hash!==hash)window.history.pushState(null,'',hash);
    try {const data=await fetchCatalogDetail(snapshotId,worldId,layoutId,controller.signal);
      if(epoch!==detailEpoch.current||controller.signal.aborted)return;
      if(!data.ok)throw Error(data.error||'Saved layout unavailable');
      if(data.snapshot_id!==snapshotId||data.world_id!==worldId||(data.layout?.layout_id!==layoutId && layoutId!==worldId))throw Error('Detail identity mismatch');
      const canonicalLid = typeof data.layout?.layout_id === 'string' ? data.layout.layout_id : '';
      if(canonicalLid && canonicalLid!==layoutId){
        setInspectedCandidate({seedString,snapshotId,worldId,layoutId:canonicalLid});
        const canonicalHash=`#catalog?snapshot=${encodeURIComponent(snapshotId)}&world=${encodeURIComponent(worldId)}&layout=${encodeURIComponent(canonicalLid)}`;
        window.history.replaceState(null,'',canonicalHash);
      }
      setDetailData(data);
    } catch(error) {if(!controller.signal.aborted&&epoch===detailEpoch.current)setDetailError(error instanceof Error?error.message:String(error));}
    finally {if(epoch===detailEpoch.current)setIsDetailLoading(false);}
  },[]);
  const closeDetail=useCallback(()=>{
    detailEpoch.current++;detailAbort.current?.abort();setInspectedCandidate(null);setDetailData(null);setDetailError(null);setIsDetailLoading(false);
    const hash=selectedSnapshotId?`#catalog?snapshot=${encodeURIComponent(selectedSnapshotId)}`:'#catalog';
    if(window.location.hash!==hash)window.history.pushState(null,'',hash);
  },[selectedSnapshotId]);

  useEffect(()=>{
    const controller=new AbortController();let active=true;

    const inspectFromHash=()=>{
      if(window.location.hash!=='#catalog'&&!window.location.hash.startsWith('#catalog?'))return;
      const params=new URLSearchParams(window.location.hash.split('?')[1]||'');
      const sid=params.get('snapshot'),wid=params.get('world'),lid=params.get('layout');
      if(sid&&wid&&lid){void inspectCandidate('Loading seed…',sid,wid,lid);}
      else {detailEpoch.current++;detailAbort.current?.abort();setInspectedCandidate(null);setDetailData(null);setDetailError(null);setIsDetailLoading(false);}
    };

    let navigationEpoch=0,currentSid='';
    const selectSavedSnapshot=async(sid:string)=>{
      const epoch=++navigationEpoch;
      try{
        const response=await fetchCatalogSnapshots(controller.signal,sid);
        if(!active||epoch!==navigationEpoch)return false;
        if(!response.ok||!Array.isArray(response.snapshots))throw Error(response.error||'Catalog snapshots unavailable');
        const snap=response.snapshots.find(s=>s.snapshot_id===sid);
        if(!snap)throw Error(`Snapshot "${sid}" not found in saved snapshots metadata.`);
        if(snap.revision!=='catalog-snapshot-v3')throw Error(`Snapshot "${sid}" has unsupported format. Only catalog-snapshot-v3 is supported.`);
        snapshotsRef.current=[snap];setSnapshots([snap]);setSelectedSnapshotId(sid);setInitError(null);
        return true;
      }catch(error){
        if(active&&epoch===navigationEpoch)setInitError(error instanceof Error?error.message:String(error));
        return false;
      }finally{if(active&&epoch===navigationEpoch)setIsInitializing(false);}
    };
    void (async()=>{
      try{
        const caps=await fetchCatalogCapabilities(controller.signal);
        if(!active)return;
        if(!caps.ok)throw Error(caps.error||'Catalog capabilities unavailable');
        currentSid=caps.current_snapshot_id ?? '';
        if(!currentSid||typeof currentSid!=='string')throw Error('Capabilities response missing required current_snapshot_id.');
        const params=new URLSearchParams(window.location.hash.split('?')[1]||'');
        const sid=params.get('snapshot')||currentSid;
        setCapabilities(caps);if(caps.evidence_label)setEvidenceLabel(caps.evidence_label);
        if(await selectSavedSnapshot(sid))inspectFromHash();
      }catch(error){if(active)setInitError(error instanceof Error?error.message:String(error));}
      finally{if(active)setIsInitializing(false);}
    })();

    const onHashChange=()=>{
      if(window.location.hash!=='#catalog'&&!window.location.hash.startsWith('#catalog?'))return;
      const params=new URLSearchParams(window.location.hash.split('?')[1]||'');
      const sid=params.get('snapshot')||currentSid;
      if(!sid)return;
      if(snapshotsRef.current.some(s=>s.snapshot_id===sid)){inspectFromHash();return;}
      snapshotsRef.current=[];setSnapshots([]);setSelectedSnapshotId('');setIsInitializing(true);
      detailEpoch.current++;detailAbort.current?.abort();setInspectedCandidate(null);setDetailData(null);
      void selectSavedSnapshot(sid).then(selected=>{if(selected)inspectFromHash();});
    };

    window.addEventListener('hashchange',onHashChange);
    window.addEventListener('popstate',onHashChange);
    return ()=>{
      active=false;controller.abort();queryAbort.current?.abort();detailAbort.current?.abort();
      requestEpoch.current++;detailEpoch.current++;
      window.removeEventListener('hashchange',onHashChange);window.removeEventListener('popstate',onHashChange);
    };
  },[inspectCandidate]);

  useEffect(()=>{
    requestEpoch.current++;queryAbort.current?.abort();setResults([]);setNextCursor(null);setTotalMatched(0);setUnresolvedWorlds(0);setUnresolvedCandidates([]);setIsTruncated(false);setHasQueried(false);setQueryError(null);setIsQueryLoading(false);setIsFetchingMore(false);
  },[payloadKey]);

  const selectPreset=useCallback((preset:CatalogPreset)=>{setActivePresetId(preset.id);setProfile(preset.fallback_profile);setFilterRows(preset.rows.map((r,i)=>({...r,id:`preset-${i}-${Date.now()}`} as FilterRow)));},[]);

  const execute=useCallback(async(more:boolean)=>{
    if(limitsError){setQueryError(limitsError);return;}
    if(!selectedSnapshotId||!pinnedHeader){setQueryError('Selected snapshot metadata is unavailable.');return;}
    if(!isV3Snapshot){
      setQueryError(`Snapshot "${selectedSnapshotId}" has unsupported format "${selectedSnapshot?.revision||'unknown'}". Only catalog-snapshot-v3 is supported.`);
      return;
    }
    if(!pinnedHeader.game_build_id||!pinnedHeader.world_settings_id){
      setQueryError('Selected snapshot metadata is incomplete (missing game_build_id or world_settings_id).');
      return;
    }
    if(!snapshotCapabilities){
      setQueryError('Selected snapshot capabilities are loading. Please retry shortly.');
      return;
    }
    const supportedAnchorModes=selectedSnapshot.anchor_modes;
    if(!supportedAnchorModes?.length){setQueryError('Selected snapshot anchor metadata is unavailable.');return;}
    if(!supportedAnchorModes.includes(requestedAnchorMode)){
      setQueryError(`Anchor mode "${requestedAnchorMode}" is not supported by snapshot "${selectedSnapshotId}". Supported modes: ${supportedAnchorModes.join(', ')}.`);
      return;
    }
    const features=snapshotCapabilities.registry_v3?.features;
    if(!Array.isArray(features)||!features.length){setQueryError('Selected snapshot feature metadata is unavailable.');return;}
    const unavailableFeature=filterRows.flatMap(r=>r.kind==='structure_count'?[r.feature]:r.any_of)
      .find(id=>{const meta=features.find(f=>f.id===id);return !meta||meta.available!==true;});
    if(unavailableFeature){
      const meta=features.find(f=>f.id===unavailableFeature);
      setQueryError(`Feature "${meta?.label ?? unavailableFeature}" is unavailable: ${meta?.unavailable_reason ?? 'Missing snapshot feature metadata.'}`);
      return;
    }
    if(more&&!nextCursor)return;
    queryAbort.current?.abort();const controller=new AbortController();queryAbort.current=controller;const epoch=++requestEpoch.current;
    setQueryError(null);setHasQueried(true);if(more)setIsFetchingMore(true);else {setIsQueryLoading(true);setResults([]);setNextCursor(null);}
    try {
      const body={request:currentQueryPayload,page_size:DEFAULT_PAGE_SIZE,...(more?{cursor:nextCursor}: {})};
      const data=await postCatalogQuery(body,controller.signal);
      if(controller.signal.aborted||epoch!==requestEpoch.current)return;
      if(!data.ok)throw Error(data.error||'Catalog query failed');
      if(data.snapshot_id!==selectedSnapshotId)throw Error('Query snapshot identity mismatch');
      const incoming=data.results.map(c=>({...c,snapshot_id:data.snapshot_id}));
      setResults(prev=>more?[...prev,...incoming.filter(c=>!prev.some(p=>p.world_id===c.world_id))]:incoming);
      setNextCursor(data.next_cursor);setUnresolvedWorlds(data.unresolved_worlds||0);setUnresolvedCandidates(data.unresolved_candidates||[]);setTotalMatched(data.matched_worlds);setIsTruncated(data.truncated);setEvidenceLabel(data.evidence_label);
    } catch(error) {
      if(!controller.signal.aborted&&epoch===requestEpoch.current)setQueryError(error instanceof Error?error.message:String(error));
    } finally {
      if(epoch===requestEpoch.current){setIsQueryLoading(false);setIsFetchingMore(false);}
    }
  },[selectedSnapshotId,pinnedHeader,nextCursor,currentQueryPayload,filterRows,snapshotCapabilities,limitsError,isV3Snapshot,requestedAnchorMode,selectedSnapshot]);

  const runQuery=useCallback(()=>execute(false),[execute]),loadMore=useCallback(()=>execute(true),[execute]);
  const clearFiltersAndQuery=useCallback(()=>{
    setActivePresetId(null);
    if(filterRows.length===0){void execute(false);return;}
    queryAllPending.current=true;setFilterRows([]);
  },[filterRows.length,execute]);
  useEffect(()=>{
    if(!queryAllPending.current)return;
    queryAllPending.current=false;
    let cancelled=false;
    if(filterRows.length===0)queueMicrotask(()=>{if(!cancelled)void execute(false);});
    return()=>{cancelled=true;};
  },[execute,filterRows.length]);

  return {isV3Snapshot,capabilities:snapshotCapabilities,snapshots,selectedSnapshotId,setSelectedSnapshotId,borderSide,setBorderSide,anchorMode:requestedAnchorMode,setAnchorMode,profile,setProfile,
    activePresetId,setActivePresetId,filterRows,setFilterRows,selectPreset,results,nextCursor,totalMatched,unresolvedWorlds,unresolvedCandidates,isTruncated,isQueryLoading,isFetchingMore,queryError,storageError,
    evidenceLabel,hasQueried,runQuery,loadMore,clearFiltersAndQuery,comparedCandidates,isCompareOpen,setIsCompareOpen,toggleCompare,removeCompared,clearCompared,
    favorites,isFavoritesOpen,setIsFavoritesOpen,toggleFavorite,removeFavorite,clearFavorites,importFavorites,inspectedCandidate,detailData,isDetailLoading,detailError,
    inspectCandidate,closeDetail,isExportOpen,setIsExportOpen,currentQueryPayload,isInitializing,initError};
}
