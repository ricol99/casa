var assert = require('assert');
var KasaService = require('../services/kasaservice');
var KasaPlug = require('../services/nodes/kasaserviceplug');

function deferred() {
   var resolve, reject;
   var promise = new Promise(function(ok, fail) { resolve = ok; reject = fail; });
   return {promise:promise, resolve:resolve, reject:reject};
}
function pause(ms) { return new Promise(function(resolve) { setTimeout(resolve, ms); }); }
async function until(check) {
   for (var i = 0; i < 200; ++i) { if(check()) return; await pause(2); }
   throw new Error('Timed out waiting for test checkpoint');
}
function fixture(enabled, wait) {
   var s = Object.create(KasaService.prototype);
   Object.assign(s, { uName:':kasa', things:{}, devicesAvailable:{}, queue:[], transactions:{},
      queueTimer:null, queueQuant:4, queueRetryLimit:5, optimiseTransactions:true,
      waitForCompletion:wait, processingTransaction:null, lastTransactionDispatch:null,
      auditRevision:0, auditRun:null, auditReadTimeout:200, unusedFixtureFlag:enabled });
   s.supportsAuditPowerCorrection = true;
   s.properties = { "AUDIT-ENABLED": {value:true, getValue:function(){return this.value;}}, "AUDIT-CORRECTION-ENABLED": {value:enabled === true, getValue:function(){return this.value;}} };
   var node = Object.create(KasaPlug.prototype);
   Object.assign(node, {owner:s, name:'plug', uName:':kasa:plug', host:'fixture', port:9999, alias:'alias',
      subscribers:{':lamp':{sync:'write',properties:{power:'power'}}},
      properties:{power:{value:true,valid:true,cold:false,writable:true}}});
   node.getProperty = function(name) { return this.properties[name].value; };
   node.alignPropertyValue = node.setProperty = function() { throw new Error('Must not change model'); };
   s.things.plug = node;
   var state = false, reads = 0, writes = [], pending = [];
   var device = {
      getPowerState:function() { ++reads; return Promise.resolve(state); },
      setPowerState:function(value) {
         writes.push(value);
         var done = deferred(); pending.push(done);
         return done.promise.then(function(result) { state = value; return result; });
      }
   };
   s.devicesAvailable['fixture:9999'] = {device:device};
   return {s:s,node:node,device:device,writes:writes,pending:pending,reads:function() {return reads;},
      state:function() {return state;}, model:function(value) {
         node.properties.power.value = value;
         s.notifyChange(node,'power',value,{sourceName:':lamp'},{});
      }};
}
function audit(f) {
   return new Promise(function(resolve,reject) { f.s.audit(function(err,r) { if(err) reject(err); else resolve(r.results[0]); }); });
}
async function run() {
   for (var enabled of [undefined,false]) {
      var f = fixture(enabled,true);
      assert.strictEqual((await audit(f)).status,'different'); assert.deepStrictEqual(f.writes,[]);
   }

   f = fixture(true,false);
   var report = audit(f);
   await until(function() {return f.writes.length === 1;});
   assert.strictEqual(f.reads(),1,'no readback before write completion');
   assert.strictEqual(f.s.processingTransaction,null,'correction does not enable completion gating');
   f.pending[0].resolve(true);
   assert.strictEqual((await report).correction,'verified');
   assert.strictEqual(f.reads(),2); assert.strictEqual(f.node.getProperty('power'),true);

   // Explicit completion waiting remains optional and is still honoured.
   f = fixture(true,true); report = audit(f);
   await until(function() {return f.writes.length === 1;});
   f.model(false); await pause(15);
   assert.deepStrictEqual(f.writes,[true]);
   f.pending[0].resolve(true);
   assert.strictEqual((await report).correction,'superseded');
   await until(function() {return f.writes.length === 2;});
   f.pending[1].resolve(true); await pause(5);

   // A newer update while the correction is queued invalidates it before dispatch.
   f = fixture(true,false); f.s.queueQuant = 25;
   report = audit(f);
   await until(function() {return f.s.queue.some(function(t) {return t.action === 'auditCorrect';});});
   f.model(false);
   assert.strictEqual((await report).correction,'superseded');
   await until(function() {return f.writes.length === 1;});
   assert.deepStrictEqual(f.writes,[false],'only the newer normal write reaches the plug');
   f.pending[0].resolve(true); await pause(10);

   // Normal control dispatches while the earlier correction remains unresolved.
   f = fixture(true,false); report = audit(f);
   await until(function() {return f.writes.length === 1;});
   f.model(false);
   await until(function() {return f.writes.length === 2;});
   assert.deepStrictEqual(f.writes,[true,false],'new normal write starts before correction completion');
   f.pending[1].resolve(true); await pause(5);
   f.pending[0].resolve(true);
   assert.strictEqual((await report).correction,'superseded');
   assert.strictEqual(f.node.getProperty('power'),false,'late completion cannot change the model');
   assert.strictEqual(f.reads(),1,'superseded correction does not start verification');

   // A delayed readback cannot verify a superseded model value.
   f = fixture(true,false); var verification = deferred(), count = 0;
   f.device.getPowerState = function() { return ++count === 1 ? Promise.resolve(false) : verification.promise; };
   report = audit(f); await until(function() {return f.writes.length === 1;});
   f.pending[0].resolve(true); await until(function() {return count === 2;});
   f.model(false);
   await until(function() {return f.writes.length === 2;});
   f.pending[1].resolve(true); await pause(5);
   verification.resolve(true);
   assert.strictEqual((await report).correction,'superseded');

   // Failure and failed readback never claim verification.
   for (var outcome of ['write-error','read-error','mismatch']) {
      f = fixture(true,false);
      report = audit(f); await until(function() {return f.writes.length === 1;});
      if(outcome === 'write-error') f.pending[0].reject(new Error('write failed'));
      else {
         f.device.getPowerState = outcome === 'read-error' ? function() {return Promise.reject(new Error('read failed'));} : function() {return Promise.resolve(false);};
         f.pending[0].resolve(true);
      }
      assert.strictEqual((await report).correction,outcome === 'mismatch' ? 'different' : 'unverified');
   }

   // Deadline reports uncertainty while normal control continues independently.
   f = fixture(true,false); f.s.auditReadTimeout = 35; report = audit(f);
   await until(function() {return f.writes.length === 1;}); f.model(false);
   await pause(45);
   assert.strictEqual((await report).correction,'unverified');
   assert.deepStrictEqual(f.writes,[true,false]);
   var saved = JSON.stringify(f.s.lastAudit);
   f.pending[0].resolve(true);
   await until(function() {return f.writes.length === 2;});
   assert.strictEqual(JSON.stringify(f.s.lastAudit),saved,'late reply cannot rewrite timeout report');
   f.pending[1].resolve(true); await pause(10);

   for (var change of ['readonly','read-mapping','invalid','cold','replaced','bowed','away-and-back','cancelled']) {
      f = fixture(true,false); f.s.queueQuant = 15; report = audit(f);
      await until(function() {return f.s.queue.some(function(t) {return t.action === 'auditCorrect';});});
      if(change === 'readonly') f.node.properties.power.writable = false;
      if(change === 'read-mapping') f.node.subscribers[':lamp'].sync = 'read';
      if(change === 'invalid') f.node.properties.power.valid = false;
      if(change === 'cold') f.node.properties.power.cold = true;
      if(change === 'replaced') f.s.things.plug = {};
      if(change === 'bowed') f.node.bowing = true;
      if(change === 'away-and-back') { ++f.s.auditRevision; f.node.properties.power.value = false; f.node.properties.power.value = true; }
      if(change === 'cancelled') { f.s.stopAudit(); await pause(35); }
      else assert.strictEqual((await report).correction,'superseded');
      assert.deepStrictEqual(f.writes,[]);
   }

   // Normal node writes use real promise completion, including alias and errors.
   f = fixture(false,false); var calls = [];
   f.s.devicesAvailable.alias = f.s.devicesAvailable['fixture:9999']; delete f.s.devicesAvailable['fixture:9999'];
   f.node.processSetState({properties:{power:false}},function(err,result) {calls.push([err,result]);});
   assert.strictEqual(calls.length,0); f.pending[0].resolve('done'); await pause(1);
   assert.deepStrictEqual(calls,[[null,'done']]);
   f.s.devicesAvailable = {};
   f.node.processSetState({properties:{power:false}},function(err) {assert(err); calls.push(err);});
   assert.strictEqual(calls.length,2);
   f.s.devicesAvailable.alias = {device:{setPowerState:function() {throw new Error('sync write failure');}}};
   f.node.processSetState({properties:{power:false}},function(err) {assert.strictEqual(err.message,'sync write failure');});
   console.log('kasa_audit_correction_test passed');
}
run().catch(function(err) {console.error(err); process.exitCode = 1;});
