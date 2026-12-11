import {world} from '@minecraft/server';
import type {SurveyStore,SurveyRecord} from '../core/map_survey.js';

const key='economy:map_survey_schedule_v1';
export const surveyStore:SurveyStore={
  read(){
    const raw=world.getDynamicProperty(key);
    if(raw===undefined)return {};
    if(typeof raw!=='string')throw Error('Invalid saved map schedule');
    const value:SurveyRecord=JSON.parse(raw);
    // Legacy daily records may carry scheduledDay (ignored) and tile indexes (validated, then migrated).
    if(!value||typeof value!=='object'||Array.isArray(value)||
      (value.scheduledDay!==undefined&&typeof value.scheduledDay!=='string')||
      (value.checkpoint!==undefined&&(!value.checkpoint||typeof value.checkpoint.wall!=='string'||!value.checkpoint.wall||
        !Number.isInteger(value.checkpoint.nextTile)||value.checkpoint.nextTile<0||value.checkpoint.nextTile>=64))||
      (value.active!==undefined&&(!value.active||typeof value.active.id!=='string'||!value.active.id||
        (value.active.nextTile!==undefined&&(!Number.isInteger(value.active.nextTile)||value.active.nextTile<0||value.active.nextTile>=64)))))
      throw Error('Invalid saved map schedule');
    return value;
  },
  save(value){
    const encoded=JSON.stringify(value);
    world.setDynamicProperty(key,encoded);
    if(world.getDynamicProperty(key)!==encoded)throw Error('Map survey claim did not save');
  }
};
