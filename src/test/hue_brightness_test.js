var assert = require('assert');
var Hue = require('../services/hueservice');
var Light = require('../services/nodes/hueservicelight');
var Group = require('../services/nodes/hueservicelightgroup');

async function run() {
   for (var group of [false, true]) {
      var service = Object.create(Hue.prototype);
      Object.assign(service, { uName: ':hue', things: {}, queue: [], transactions: {}, queueTimer: null,
         queueQuant: 2, queueRetryLimit: 5, waitForCompletion: false, processingTransaction: null,
         lastTransactionDispatch: null, auditRevision: 0, auditRun: null, auditReadTimeout: 200, ready: true });
      service.properties = {
         'AUDIT-ENABLED': { getValue: function() { return true; } },
         'AUDIT-CORRECTION-ENABLED': { getValue: function() { return false; } }
      };
      var node = Object.create(group ? Group.prototype : Light.prototype);
      Object.assign(node, { owner: service, uName: ':hue:target', name: 'target', id: '1',
         type: group ? 'hueservicelightgroup' : 'hueservicelight',
         subscribers: { ':lamp': { properties: { brightness: 'brightness', saturation: 'saturation' } } },
         properties: { brightness: { value: 100, valid: true, cold: false },
            saturation: { value: 100, valid: true, cold: false } } });
      node.getProperty = function(name) { return this.properties[name].value; };
      service.things.target = node;
      var writes = [];
      service.hue = {
         getGroup: function(id, callback) { callback(null, { lights: ['1', '2'] }); },
         lightStatus: function(id, callback) { callback(null, { state: { reachable: true, on: true, bri: 254, sat: 255 } }); }
      };
      service.hue[group ? 'setGroupLightState' : 'setLightState'] = function(id, config, callback) {
         assert.strictEqual(id, '1');
         writes.push(config);
         callback(null, true);
      };
      for (var sample of [{ percent: 0, bri: 0, sat: 0 }, { percent: 50, bri: 127, sat: 127 },
         { percent: 75, bri: 190, sat: 191 }, { percent: 100, bri: 254, sat: 255 }]) {
         await new Promise(function(resolve, reject) {
            node.setState({ brightness: sample.percent, saturation: sample.percent }, function(error) {
               if (error) reject(error); else resolve();
            });
         });
         assert.deepStrictEqual(writes[writes.length - 1], { bri: sample.bri, sat: sample.sat });
      }
      var results = await new Promise(function(resolve, reject) {
         service.audit(function(error, report) {
            if (error) reject(error); else resolve(report.results);
         });
      });
      assert.strictEqual(results.length, group ? 4 : 2);
      assert(results.every(function(result) { return result.status === 'matched'; }),
         'full brightness and saturation should match fresh light readings');
      assert.strictEqual(writes.length, 4, 'audit must not write');
   }
   console.log('hue_brightness_test passed');
}
run().catch(function(error) { console.error(error); process.exitCode = 1; });
