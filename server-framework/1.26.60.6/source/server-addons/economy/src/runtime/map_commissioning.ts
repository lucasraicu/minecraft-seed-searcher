import {world,type Player,PlayerPermissionLevel} from '@minecraft/server';
import {civicZones,type CivicPoint} from './civic_zones.js';
import {CIVIC_CATALOG} from './civic_catalog.js';
import {civicTransform,verifyCivicPlacement,type CivicPlacement} from './civic_structures.js';
/** Operator observations are recorded separately from native world verification.
 * This version never certifies map pixels, metadata/locks or restart persistence
 * from typed UUIDs or waypoint visits. A later native reader must supply proof. */
export interface MapCellReport{row:number;column:number;mapId:string;filled:boolean;locked:boolean;mounted:boolean;restartObserved:boolean;operator:string;at:number;}
export interface MapCommissionRecord{version:1;zoneSignature:string;rotation:0|90|180|270;revision:number;townFinalReported:boolean;townFinalAt?:number;reports:MapCellReport[];}
const KEY='bedrock_econ:map_commission_v1';
const idPattern=/^-?[0-9]{1,20}$/;
const validMapId=(value:string)=>idPattern.test(value)&&BigInt(value)>=-9223372036854775808n&&BigInt(value)<=9223372036854775807n;
const zone=()=>{const value=civicZones().find(row=>row.kind==='map');if(!value)throw Error('Place and register the World Map Monument first');return value;};
const signature=()=>{const value=zone();return JSON.stringify([value.dimension,value.min,value.max,value.fixtures]);};
export function mapCommission():MapCommissionRecord|undefined{
 const raw=world.getDynamicProperty(KEY);if(raw===undefined)return;
 const value=JSON.parse(String(raw)) as MapCommissionRecord;
 if(value.version!==1||value.zoneSignature!==signature()||![0,90,180,270].includes(value.rotation)||!Number.isSafeInteger(value.revision)||value.revision<1||typeof value.townFinalReported!=='boolean'||!Array.isArray(value.reports)||value.reports.length>64||new Set(value.reports.map(row=>`${row.row}:${row.column}`)).size!==value.reports.length||new Set(value.reports.map(row=>row.mapId)).size!==value.reports.length||value.reports.some(row=>!Number.isSafeInteger(row.row)||row.row<1||row.row>8||!Number.isSafeInteger(row.column)||row.column<1||row.column>8||typeof row.mapId!=='string'||!validMapId(row.mapId)||row.mapId!==BigInt(row.mapId).toString()||[row.filled,row.locked,row.mounted,row.restartObserved].some(flag=>typeof flag!=='boolean')||row.locked&&!row.filled||row.mounted&&!row.locked||row.restartObserved&&!row.mounted||typeof row.operator!=='string'||!row.operator||!Number.isSafeInteger(row.at)||row.at<1))throw Error('Map commissioning record needs operator review');
 return value;
}
function save(value:MapCommissionRecord):void{const encoded=JSON.stringify(value);if(encoded.length>24000)throw Error('Map report exceeds its bound');world.setDynamicProperty(KEY,encoded);if(world.getDynamicProperty(KEY)!==encoded)throw Error('Map report save could not be verified');}
function op(player:Player):void{if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator||player.dimension.id!==zone().dimension)throw Error('Use an Operator at the registered World Map Monument');}
export function initializeMapCommission(player:Player,rotation:MapCommissionRecord['rotation'],expectedRevision:number,townFinalReported:boolean):void{
 op(player);const previous=mapCommission();if((previous?.revision??0)!==expectedRevision)throw Error('Map setup changed; reopen the guide');
 if(previous&&previous.rotation!==rotation&&previous.reports.length)throw Error('Map rotation cannot change while mounted-map reports exist');
 const p:CivicPlacement={kind:'map',origin:zone().min,rotation};verifyCivicPlacement(p);
 save({version:1,zoneSignature:signature(),rotation,revision:(previous?.revision??0)+1,townFinalReported,...(townFinalReported?{townFinalAt:previous?.townFinalAt??Date.now()}:{}),reports:previous?.reports??[]});
}
export function mapFramePoint(record:MapCommissionRecord,row:number,column:number):CivicPoint{
 const frame=CIVIC_CATALOG.map.frames.find(frame=>frame.row===row&&frame.column===column);if(!frame)throw Error('Choose a map row and column from 1 to 8');
 return civicTransform(frame,zone().min,record.rotation,CIVIC_CATALOG.map.dimensions[0],CIVIC_CATALOG.map.dimensions[2]);
}
export function recordMapObservation(player:Player,expectedRevision:number,report:Omit<MapCellReport,'operator'|'at'>):void{
 op(player);const record=mapCommission();if(!record||record.revision!==expectedRevision)throw Error('Map report changed; reopen its cell');
 if(!record.townFinalReported)throw Error('Finish town placement before recording the final Day0 map grid');
 const point=mapFramePoint(record,report.row,report.column),block=world.getDimension(zone().dimension).getBlock(point);
 if(block?.typeId!=='minecraft:frame'&&block?.typeId!=='minecraft:glow_frame')throw Error('Load the reviewed item frame before recording its map');
 if(block.permutation.getState('facing_direction')!==[3,4,2,5][record.rotation/90])throw Error('The frame faces away from the reviewed map wall; restore its orientation before recording');
 const mapId=String(report.mapId).trim();if(!validMapId(mapId))throw Error('Enter the actual numeric map identity from the world inspection record');const canonical=BigInt(mapId).toString();
 if(record.reports.some(row=>row.mapId===canonical&&(row.row!==report.row||row.column!==report.column)))throw Error('This map identity is already assigned to another cell');
 if([report.filled,report.locked,report.mounted,report.restartObserved].some(value=>typeof value!=='boolean'))throw Error('Record explicit map preparation observations');
 if(report.locked&&!report.filled||report.mounted&&!report.locked||report.restartObserved&&!report.mounted)throw Error('Fill, align and lock before mounting; observe the mounted map after restart last');
 save({...record,revision:record.revision+1,reports:[...record.reports.filter(row=>row.row!==report.row||row.column!==report.column),{...report,mapId:canonical,operator:player.id,at:Date.now()}]});
}
