var assert = require('assert');
var HueService = require('../services/hueservice');

function fixture(wait) {
   var service = Object.create(HueService.prototype);
   Object.assign(service, { uName: ':hue', things: {}, queue: [], transactions: {}, queueTimer: null,
      queueQuant: 2, queueRetryLimit: 5, waitForCompletion: wait, processingTransaction: null,
      lastTransactionDispatch: null, auditRevision: 0, auditRun: null, auditReadTimeout: 200, ready: true });
   service.properties = { "AUDIT-ENABLED": {value:true, getValue:function(){return this.value;}}, "AUDIT-CORRECTION-ENABLED": {value:false, getValue:function(){return this.value;}} };
   var group = { name: 'group', uName: ':hue:group', type: 'hueservicelightgroup', id: '4',
      subscribers: { ':room': { properties: { power: 'power', brightness: 'brightness' } } },
      properties: { power: {value: true, valid: true, cold: false}, brightness: {value: 50, valid: true, cold: false} },
      getProperty: function(name) { return this.properties[name].value; } };
   service.things.group = group;
   var members = ['1','2'], states = {
      '1': {reachable: true, on: true, bri: 127},
      '2': {reachable: true, on: true, bri: 127}
   };
   var calls = [], writes = 0;
   function write() { ++writes; throw new Error('No audit writes allowed'); }
   service.hue = {
      getGroup: function(id, cb) { calls.push({kind:'group', id:id, time:Date.now()}); cb(null, {lights:members, lastAction:{on:false,bri:0}}); },
      lightStatus: function(id, cb) { calls.push({kind:'light', id:id, time:Date.now()}); cb(null, {state:states[id]}); },
      setLightState: write, setGroupLightState: write
   };
   service.setProperty = service.alignPropertyValue = group.setProperty = group.alignPropertyValue = write;
   return { service:service, group:group, states:states, members:members, calls:calls,
      assertReadOnly:function() { assert.strictEqual(writes,0); assert.strictEqual(group.properties.power.value,true); } };
}
function audit(service) {
   return new Promise(function(resolve,reject) { service.audit(function(err,result) { if(err) reject(err); else resolve(result.results); }); });
}
function pause(ms) { return new Promise(function(resolve) { setTimeout(resolve,ms); }); }
async function run() {
   for (var wait of [false,true]) {
      var f = fixture(wait), s = f.service;
      var result = await audit(s);
      assert.strictEqual(result.length,4);
      assert(result.every(function(r) { return r.status === 'matched'; }), 'ignore group lastAction and use member readings');
      assert.deepStrictEqual(result.map(function(r) { return r.member; }), ['1','1','2','2']);
      assert.deepStrictEqual(f.calls.map(function(c) { return c.kind; }), ['group','light','light']);
      assert(f.calls[2].time - f.calls[1].time >= 1, 'member requests are paced');

      f.states['2'].on = false;
      result = await audit(s);
      assert.strictEqual(result[2].status,'different');
      assert.strictEqual(result[3].status,'unverified', 'off-light brightness is not displayed output');
      f.states['2'].on = true;
      f.states['2'].bri = 100;
      result = await audit(s);
      assert.strictEqual(result[3].status,'different');
      assert.strictEqual(result[3].comparisonValue,127);
      f.states['2'].reachable = false;
      result = await audit(s);
      assert.strictEqual(result[0].status,'matched');
      assert.strictEqual(result[2].reason,'Hue light is unreachable');
      assert.strictEqual(result[2].member,'2');
      f.states['2'].reachable = true;
      delete f.states['2'].bri;
      result = await audit(s);
      assert.strictEqual(result[3].reason,'No fresh comparable device value');

      var read = s.hue.lightStatus;
      s.hue.lightStatus = function(id,cb) { if(id === '1') cb(new Error('member read failed')); else read(id,cb); };
      result = await audit(s);
      assert.strictEqual(result[0].reason,'member read failed');
      assert.strictEqual(result[2].status,'matched', 'other members still read');
      s.hue.lightStatus = function(id,cb) { if(id === '2') ++s.auditRevision; read(id,cb); };
      result = await audit(s);
      assert(result.every(function(r) { return r.reason === 'Model or device changed during read'; }));
      s.hue.lightStatus = read;

      f.members.length = 0;
      result = await audit(s);
      assert(result.every(function(r) { return r.reason === 'Hue group has no member lights'; }));
      s.hue.getGroup = function(id,cb) { cb(new Error('group unavailable')); };
      assert.strictEqual((await audit(s))[0].reason,'group unavailable');
      f.assertReadOnly();
   }

   // A timed-out/cancelled group must not continue reading its remaining members.
   for (var cancel of [false,true]) {
      var f = fixture(true), s = f.service, pendingRead;
      s.auditReadTimeout = 25;
      s.hue.lightStatus = function(id,cb) { f.calls.push({kind:'light',id:id}); pendingRead = cb; };
      var published = false;
      s.audit(function() { published = true; });
      await pause(12);
      assert(pendingRead);
      if(cancel) s.stopAudit();
      await pause(25);
      assert.strictEqual(published,!cancel);
      var previous = JSON.stringify(s.lastAudit);
      pendingRead(null,{state:{reachable:true,on:true,bri:127}});
      await pause(10);
      assert.strictEqual(f.calls.filter(function(c) { return c.kind === 'light'; }).length,1);
      assert.strictEqual(JSON.stringify(s.lastAudit),previous);
      assert.strictEqual(s.processingTransaction,null,'eventual callback releases completion gate');
      f.assertReadOnly();
   }

   // Overlapping groups compare their own model values; no member cache hides drift.
   var f = fixture(false), s = f.service;
   var other = Object.assign({},f.group,{name:'other',uName:':hue:other',id:'5',properties:{
      power:{value:false,valid:true,cold:false},brightness:{value:50,valid:true,cold:false}}});
   s.things.other = other;
   var result = await audit(s);
   assert.strictEqual(result.filter(function(r) { return r.device === ':hue:other' && r.property === 'power' && r.status === 'different'; }).length,2);
   assert.strictEqual(f.calls.filter(function(c) { return c.kind === 'light'; }).length,4);
   f.assertReadOnly();
   console.log('hue_group_audit_test passed');
}
run().catch(function(error) { console.error(error); process.exitCode = 1; });
