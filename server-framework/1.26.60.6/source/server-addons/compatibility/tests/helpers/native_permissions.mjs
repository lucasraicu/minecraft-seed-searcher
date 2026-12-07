import {register} from 'node:module';
register('./advancement_identity_loader.mjs', import.meta.url);
// VM fixtures strip native imports. Supply the actual permission enum to those
// sandboxes while preserving any fixture-provided implementation.
import vm from 'node:vm';
const createContext=vm.createContext;
vm.createContext=function(sandbox={},...options){
  if(!Object.hasOwn(sandbox,'PlayerPermissionLevel'))sandbox.PlayerPermissionLevel=Object.freeze({Visitor:0,Member:1,Operator:2});
  return createContext.call(this,sandbox,...options);
};
