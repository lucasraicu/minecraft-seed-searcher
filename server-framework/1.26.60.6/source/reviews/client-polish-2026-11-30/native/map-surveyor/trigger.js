// Both boots load these same bytes. Only the stopped world selects refresh.
import {system,world} from '@minecraft/server';
system.runTimeout(()=>{
 const key='qualification:map_triggered';
 const phase=world.getDynamicProperty(key)===true?'refresh':'baseline';
 world.setDynamicProperty(key,true);
 world.getDimension('minecraft:overworld').runCommand('scriptevent qualification:framed_map_spike '+phase);
},60);
