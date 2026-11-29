var assert = require('assert');
var Hue = require('../services/hueservice');
var Light = require('../services/nodes/hueservicelight');
var Group = require('../services/nodes/hueservicelightgroup');
function pause(ms) { return new Promise(function(r) {setTimeout(r,ms);}); }
async function until(check) { for(var i=0;i<200;i++) {if(check()) return; await pause(2);} throw Error('Checkpoint timeout'); }
function fixture(group, enabled) {
   var s=Object.create(Hue.prototype);
   Object.assign(s,{uName:':hue',things:{},queue:[],transactions:{},queueTimer:null,queueQuant:3,queueRetryLimit:5,
      optimiseTransactions:true,waitForCompletion:false,processingTransaction:null,lastTransactionDispatch:null,
      auditRevision:0,auditRun:null,auditReadTimeout:200,ready:true});
   s.supportsAuditPowerCorrection = true;
   s.properties = { "AUDIT-ENABLED": {value:true, getValue:function(){return this.value;}}, "AUDIT-CORRECTION-ENABLED": {value:enabled === true, getValue:function(){return this.value;}} };
   var n=Object.create(group?Group.prototype:Light.prototype);
   Object.assign(n,{owner:s,name:'target',uName:':hue:target',id:'1',type:group?'hueservicelightgroup':'hueservicelight',
      subscribers:{':room':{sync:'write',properties:{power:'power'}}},serviceProps:['power'],
      properties:{power:{value:true,valid:true,cold:false,writable:true}}});
   n.getProperty=function(p){return this.properties[p].value;};
   n.alignPropertyValue=n.setProperty=function(){throw Error('Model write forbidden');};
   s.things.target=n;
   var states={'1':false,'2':false}, writes=[], callbacks=[], members=['1','2'];
   function write(kind,id,config,cb) {writes.push({kind:kind,on:config.on,config:config});callbacks.push(cb);}
   s.hue={getGroup:function(id,cb){cb(null,{lights:members});},lightStatus:function(id,cb){cb(null,{state:{reachable:true,on:states[id]}});},
      setLightState:write.bind(null,'light'),setGroupLightState:write.bind(null,'group')};
   return {s:s,n:n,states:states,writes:writes,callbacks:callbacks,members:members,
      model:function(value){n.properties.power.value=value;s.notifyChange(n,'power',value,{sourceName:':room'},{});}};
}
function audit(f){return new Promise(function(resolve,reject){f.s.audit(function(e,r){if(e)reject(e);else resolve(r.results);});});}
async function run(){
 for(var group of [false,true]) {
   for(var enabled of [undefined,false]) {var f=fixture(group,enabled);await audit(f);assert.strictEqual(f.writes.length,0);}
   f=fixture(group,true);var pending=audit(f);
   await until(function(){return f.writes.length===1;});
   assert.deepStrictEqual(f.writes[0],{kind:group?'group':'light',on:true,config:{on:true}});
   f.states['1']=f.states['2']=true;f.callbacks[0](null,true);
   var results=await pending;assert(results.every(function(r){return r.correction==='verified';}));
   assert.strictEqual(f.n.getProperty('power'),true);

   f=fixture(group,true);f.s.queueQuant=20;pending=audit(f);
   await until(function(){return f.s.queue.some(function(t){return t.action==='auditCorrect';});});
   f.model(false);results=await pending;assert(results.every(function(r){return r.correction==='superseded';}));
   await until(function(){return f.writes.length===1;});assert.strictEqual(f.writes[0].on,false);f.callbacks[0](null,true);

   f=fixture(group,true);pending=audit(f);await until(function(){return f.writes.length===1;});
   f.model(false);await until(function(){return f.writes.length===2;});
   assert.deepStrictEqual(f.writes.map(function(w){return w.on;}),[true,false]);
   f.callbacks[1](null,true);f.callbacks[0](null,true);
   assert((await pending).every(function(r){return r.correction==='superseded';}));
   assert.strictEqual(f.n.getProperty('power'),false);

   // Model changes during verification also leave normal control asynchronous.
   f=fixture(group,true);pending=audit(f);await until(function(){return f.writes.length===1;});
   var reply;f.s.hue.lightStatus=function(id,cb){reply=cb;};f.callbacks[0](null,true);
   await until(function(){return reply;});f.model(false);
   await until(function(){return f.writes.length===2;});f.callbacks[1](null,true);
   f.s.hue.lightStatus=function(id,cb){cb(null,{state:{reachable:true,on:true}});};
   reply(null,{state:{reachable:true,on:true}});
   assert((await pending).every(function(r){return r.correction==='superseded';}));

   for(var outcome of ['error','unreachable','mismatch','timeout']) {
      f=fixture(group,true);f.s.auditReadTimeout=40;pending=audit(f);
      await until(function(){return f.writes.length===1;});
      if(outcome==='error') f.callbacks[0](Error('bridge rejected'));
      if(outcome==='unreachable') {f.s.hue.lightStatus=function(id,cb){cb(null,{state:{reachable:false}});};f.callbacks[0](null,true);}
      if(outcome==='mismatch') f.callbacks[0](null,true);
      if(outcome==='timeout') await pause(55);
      results=await pending;
      assert(results.every(function(r){return r.correction===(outcome==='mismatch'?'different':'unverified');}));
      if(outcome==='timeout') {var saved=JSON.stringify(f.s.lastAudit);f.callbacks[0](null,true);assert.strictEqual(JSON.stringify(f.s.lastAudit),saved);}
   }
 }
 // Fresh membership is required for group verification; no overlap arbitration.
 f=fixture(true,true);pending=audit(f);await until(function(){return f.writes.length===1;});
 f.members.pop();f.states['1']=true;f.callbacks[0](null,true);
 assert((await pending).every(function(r){return r.correction==='unverified';}));
 console.log('hue_power_correction_test passed');
}
run().catch(function(e){console.error(e);process.exitCode=1;});
