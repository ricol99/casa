var assert = require('assert');
var Service = require('../service');
var HueService = require('../services/hueservice');
var KasaService = require('../services/kasaservice');

function fixture(prototype, wait) {
   var service = Object.create(prototype || Service.prototype);
   Object.assign(service, { uName: ':test-service', things: {}, queue: [], transactions: {}, queueTimer: null,
      queueQuant: 1, queueRetryLimit: 5, waitForCompletion: !!wait, processingTransaction: null,
      lastTransactionDispatch: null, auditRevision: 0, auditRun: null, auditReadTimeout: 30, auditInterval: 30 });
   service.properties = { "AUDIT-ENABLED": {value:true, getValue:function(){return this.value;}}, "AUDIT-CORRECTION-ENABLED": {value:false, getValue:function(){return this.value;}} };
   var device = { name: 'plug', uName: ':test-service:plug', type: 'hueservicelight', id: '1',
      host: 'test-host', port: 9999, alias: 'test-plug',
      subscribers: { ':lamp': { properties: { power: 'power' } } },
      properties: { power: { value: true, valid: true, cold: false } },
      getProperty: function(name) { return this.properties[name].value; } };
   service.things.plug = device;
   service.getAuditDevices = function() { return [device]; };
   service.alignPropertyValue = device.alignPropertyValue = function() { throw new Error('Audit must not align model'); };
   service.setProperty = device.setProperty = function() { throw new Error('Audit must not write'); };
   return { service: service, device: device };
}
function audit(service) {
   return new Promise(function(resolve, reject) {
      service.audit(function(error, result) { if (error) reject(error); else resolve(result); });
   });
}
function pause(ms) { return new Promise(function(resolve) { setTimeout(resolve, ms); }); }
async function run() {
   for (var wait of [false, true]) {
      var f = fixture(null, wait), s = f.service;
      s.readAuditDevice = function(device, cb) { cb(null, [{values: {power: false}}]); };
      var result = await audit(s);
      assert.strictEqual(result.results[0].status, 'different');
      assert.strictEqual(f.device.getProperty('power'), true);
      s.readAuditDevice = function(device, cb) { cb(null, [{values: {power: true}}]); };
      assert.strictEqual((await audit(s)).results[0].status, 'matched');
      f.device.properties.power.valid = false;
      assert.strictEqual((await audit(s)).results[0].reason, 'Model value is not ready');
      f.device.properties.power.valid = true;
      f.device.properties.power.cold = true;
      assert.strictEqual((await audit(s)).results[0].status, 'unverified');
      f.device.properties.power.cold = false;
      s.readAuditDevice = function(device, cb) { cb(null, [{values: {}}]); };
      assert.strictEqual((await audit(s)).results[0].reason, 'No fresh comparable device value');
      s.readAuditDevice = function(device, cb) { cb(new Error('offline')); };
      assert.strictEqual((await audit(s)).results[0].reason, 'offline');

      var reply;
      s.readAuditDevice = function(device, cb) { reply = cb; };
      var pending = audit(s);
      await pause(10);
      var rejected = false;
      assert.strictEqual(s.audit(function(error) { rejected = !!error; }), false);
      assert(rejected);
      // A model update away and back still invalidates the observation.
      s.notifyChange(f.device, 'power', false, {transaction: 'same'});
      s.notifyChange(f.device, 'power', true, {transaction: 'same'});
      reply(null, [{values: {power: true}}]);
      assert.strictEqual((await pending).results[0].reason, 'Model or device changed during read');
      // Remove synthetic normal writes; this test never dispatches them to hardware.
      s.queue = [];
      await pause(5);
      s.queueTimer = null;
      pending = audit(s);
      await pause(10);
      f.device.properties.power.value = false;
      reply(null, [{values: {power: true}}]);
      assert.strictEqual((await pending).results[0].status, 'unverified');
      pending = audit(s);
      // Keep process alive while the audit's unref'ed deadline expires.
      await pause(45);
      assert.strictEqual((await pending).results[0].reason, 'Device read timed out');
      var saved = JSON.stringify(s.lastAudit);
      reply(null, [{values: {power: false}}]);
      assert.strictEqual(JSON.stringify(s.lastAudit), saved, 'late result ignored');
      s.readAuditDevice = function(device, cb) { cb(null, [{values: {power: false}}]); };
      assert.strictEqual((await audit(s)).results[0].status, 'matched', 'timeout does not stall completion-gated queue');
      s.stopAudit();
   }
   // Cancelling a run rejects its late observation; another service is independent.
   var cancelled = fixture(), independent = fixture(), oldReply;
   cancelled.service.readAuditDevice = function(device, cb) { oldReply = cb; };
   cancelled.service.audit(function() { throw new Error('Cancelled run must not publish'); });
   await pause(10);
   cancelled.service.stopAudit();
   oldReply(null, [{values: {power: true}}]);
   assert.strictEqual(cancelled.service.lastAudit, undefined);
   independent.service.readAuditDevice = function(device, cb) { cb(null, [{values: {power: true}}]); };
   assert.strictEqual((await audit(independent.service)).results[0].status, 'matched');

   var f = fixture(KasaService.prototype);
   var reads = 0;
   f.service.devicesAvailable = { 'test-host:9999': {device: {getPowerState: function() { ++reads; return Promise.resolve(false); }}} };
   assert.strictEqual((await audit(f.service)).results[0].status, 'different');
   assert.strictEqual(reads, 1);
   f.service.devicesAvailable['test-plug'] = f.service.devicesAvailable['test-host:9999'];
   delete f.service.devicesAvailable['test-host:9999'];
   assert.strictEqual((await audit(f.service)).results[0].status, 'different', 'alias lookup');
   f.service.devicesAvailable = {};
   assert.strictEqual((await audit(f.service)).results[0].reason, 'Device is unavailable');

   f = fixture(HueService.prototype);
   f.service.ready = true;
   f.device.subscribers[':lamp'].properties.brightness = 'brightness';
   f.device.properties.brightness = { value: 50, valid: true, cold: false };
   f.service.hue = { lightStatus: function(id, cb) { cb(null, {state: {reachable: true, on: true, bri: 127}}); } };
   assert.deepStrictEqual((await audit(f.service)).results.map(function(r) { return r.status; }), ['matched','matched']);
   f.service.hue.lightStatus = function(id, cb) { cb(null, {state: {reachable: false}}); };
   assert.strictEqual((await audit(f.service)).results[0].reason, 'Hue light is unreachable');
   f.device.type = 'hueservicelightgroup';
   f.service.hue.getGroup = function(id, cb) { cb(null, {lights: []}); };
   assert.strictEqual((await audit(f.service)).results[0].reason, 'Hue group has no member lights');

   f = fixture();
   f.service.getAuditDevices = Service.prototype.getAuditDevices;
   assert.strictEqual((await audit(f.service)).results[0].status, 'unverified');
   var count = 0;
   f.service.audit = function(cb) { ++count; cb(); };
   f.service.startAudit();
   await pause(75);
   assert(count >= 2, 'startup and periodic audits');
   f.service.stopAudit();
   var stopped = count; await pause(45); assert.strictEqual(count, stopped);
   console.log('service_audit_test passed');
}
run().catch(function(error) { console.error(error); process.exitCode = 1; });
