var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var util = require('../util');
var Service = require('../service');
var Kasa = require('../services/kasaservice');
var Property = require('../property');
var Source = require('../source');
var SourceApi = require('../consoleapis/sourcebaseconsoleapi');
function pause(ms) {return new Promise(function(r){setTimeout(r,ms);});}
async function until(check) {for(var i=0;i<200;i++){if(check())return;await pause(2);}throw Error('Checkpoint timeout');}
// Check the actual Service constructor's property declarations and defaults.
function Thing() {this.properties={};}
Thing.prototype.ensurePropertyExists=function(name,type,config){this.properties[name]=config;};
var sandbox={module:{exports:{}},exports:{},require:function(name){return name==='./util'?util:Thing;}};
vm.runInNewContext(fs.readFileSync(require.resolve('../service'),'utf8'),sandbox);
var Ctor=sandbox.module.exports;
var defaults=new Ctor({});
assert.strictEqual(defaults.supportsAuditPowerCorrection,false);
assert(defaults.hasOwnProperty('supportsAuditPowerCorrection'));
assert.strictEqual(defaults.properties['AUDIT-ENABLED'].initialValue,true);
assert.strictEqual(defaults.properties['AUDIT-CORRECTION-ENABLED'].initialValue,false);
var configured=new Ctor({auditEnabled:false,auditCorrectPower:true});
assert.strictEqual(configured.properties['AUDIT-ENABLED'].initialValue,false);
assert.strictEqual(configured.properties['AUDIT-CORRECTION-ENABLED'].initialValue,true);

function fixture(supported) {
 var s=Object.create(supported?Kasa.prototype:Service.prototype);
 s.supportsAuditPowerCorrection = supported;
 Object.assign(s,{uName:':service',things:{},properties:{},queue:[],transactions:{},queueTimer:null,queueQuant:15,
   queueRetryLimit:5,waitForCompletion:false,lastTransactionDispatch:null,auditRevision:0,auditRun:null,
   auditInterval:10000,auditReadTimeout:300,auditStarted:true});
 s.updateProperty=Source.prototype.updateProperty;
 s.checkTransaction=function(){return 1;};s.asyncEmit=function(){};
 s.casa={eventLogger:{logRaisedEvent:function(){}}};
 for(var name of ['AUDIT-ENABLED','AUDIT-CORRECTION-ENABLED']){
   var p=Object.create(Property.prototype);
   Object.assign(p,{owner:s,name:name,value:name==='AUDIT-ENABLED',cold:false,valid:true,writable:true,valueType:'boolean'});
   s.properties[name]=p;
 }
 var reads=[],writes=[];
 var n={name:'device',uName:':service:device',subscribers:{':lamp':{sync:'write',properties:{power:'power'}}},
   properties:{power:{value:true,valid:true,cold:false,writable:true}},
   getProperty:function(p){return this.properties[p].value;},
   processSetState:function(t,cb){writes.push(cb);}};
 s.things.device=n;s.getAuditDevices=function(){return[n];};
 s.readAuditDevice=function(n,cb){reads.push(cb);};
 return {s:s,reads:reads,writes:writes,set:function(p,v){var accepted; SourceApi.prototype.setProperty.call({myObj:function(){return s;},checkParams:SourceApi.prototype.checkParams}, null, [p,v,{}], function(error,result){assert.ifError(error);accepted=result;});assert.strictEqual(accepted,true);assert.strictEqual(s.getProperty(p),v);}};
}
async function run(){
 var f=fixture(true),s=f.s,published=0;
 s.audit(function(){published++;});await until(function(){return f.reads.length===1;});
 f.set('AUDIT-ENABLED',false);
 assert.strictEqual(s.auditRun,null);assert.strictEqual(s.auditTimer,null);
 f.reads[0](null,[{values:{power:false}}]);assert.strictEqual(published,0);assert.strictEqual(f.writes.length,0);
 var disabled;assert.strictEqual(s.audit(function(e){disabled=e;}),false);assert(disabled);
 f.set('AUDIT-ENABLED',true);await until(function(){return f.reads.length===2;});
 f.reads[1](null,[{values:{power:false}}]);assert.strictEqual(s.lastAudit.results[0].status,'different');
 assert.strictEqual(f.writes.length,0);s.stopAudit();

 // Enabling correction during a read invalidates that comparison; next run can correct.
 s.audit();await until(function(){return f.reads.length===3;});
 f.set('AUDIT-CORRECTION-ENABLED',true);f.reads[2](null,[{values:{power:false}}]);
 assert.strictEqual(s.lastAudit.results[0].status,'unverified');assert.strictEqual(f.writes.length,0);
 s.audit();await until(function(){return f.reads.length===4;});f.reads[3](null,[{values:{power:false}}]);
 f.set('AUDIT-CORRECTION-ENABLED',false);f.set('AUDIT-CORRECTION-ENABLED',true);
 await until(function(){return !s.auditRun;});assert.strictEqual(f.writes.length,0);
 assert.strictEqual(s.lastAudit.results[0].correction,'superseded');

 s.audit();await until(function(){return f.reads.length===5;});f.reads[4](null,[{values:{power:false}}]);
 await until(function(){return f.writes.length===1;});f.set('AUDIT-CORRECTION-ENABLED',false);
 f.writes[0](null,true);assert.strictEqual(s.lastAudit.results[0].correction,'superseded');
 assert.strictEqual(f.reads.length,5,'no verification after disabling correction');

 // Disabling audit during verification rejects late evidence; re-enable starts fresh.
 f.set('AUDIT-CORRECTION-ENABLED',true);s.audit();await until(function(){return f.reads.length===6;});
 f.reads[5](null,[{values:{power:false}}]);await until(function(){return f.writes.length===2;});
 f.writes[1](null,true);await until(function(){return f.reads.length===7;});
 var saved=JSON.stringify(s.lastAudit);f.set('AUDIT-ENABLED',false);
 f.reads[6](null,[{values:{power:true}}]);assert.strictEqual(JSON.stringify(s.lastAudit),saved);
 f.set('AUDIT-ENABLED',true);await until(function(){return f.reads.length===8;});
 f.reads[7](null,[{values:{power:false}}]);await until(function(){return f.writes.length===3;});
 f.writes[2](null,true);await until(function(){return f.reads.length===9;});f.reads[8](null,[{values:{power:true}}]);
 assert.strictEqual(s.lastAudit.results[0].correction,'verified');f.set('AUDIT-ENABLED',false);

 f=fixture(false);f.set('AUDIT-CORRECTION-ENABLED',true);f.s.audit();await until(function(){return f.reads.length===1;});
 f.reads[0](null,[{values:{power:false}}]);assert.strictEqual(f.writes.length,0,'unsupported service remains read-only');f.s.stopAudit();
 console.log('service_audit_properties_test passed');
}
run().catch(function(e){console.error(e);process.exitCode=1;});
