var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var util = require('util');

// Execute the real Service constructor and queue with a deterministic clock.
// Thing construction is unrelated to queue ordering and needs no live runtime.
function fixture(option) {
   var now = 0, nextId = 0, timers = [];
   function schedule(fn, delay) {
      var args = Array.prototype.slice.call(arguments, 2);
      timers.push({ id: ++nextId, at: now + delay, run: function() { fn.apply(null, args); } });
      return nextId;
   }
   var module = { exports: {} };
   vm.runInNewContext(fs.readFileSync(require.resolve('../service'), 'utf8'), {
      module: module, exports: module.exports,
      require: function(name) {
         if (name === './thing') {
            function Thing() { this.uName = ':test'; }
            Thing.prototype.ensurePropertyExists = function() {};
            return Thing;
         }
         assert.strictEqual(name, './util');
         return { inherits: util.inherits, copy: function(x) { return x; }, inspect: util.inspect, setTimeout: schedule };
      },
      Date: { now: function() { return now; } }, setTimeout: schedule,
      console: { log: function() {}, error: function() {} }
   });
   var config = { queueQuant: 100 };
   if (option !== undefined) config.waitForCompletion = option;
   var service = new module.exports(config);
   var starts = [], completions = [], callbacks = [], ready = true;
   var node = Object.create({
      transactionReadyForProcessing: function() { return ready; },
      processSetState: function(transaction, callback) {
         starts.push(now);
         callbacks.push(callback);
         if (transaction.synchronous) callback(null, 'sync');
      }
   });
   function add(synchronous) {
      service.queueTransaction(node, { action: 'setState', synchronous: synchronous,
         callback: function(err, result) { completions.push([err, result]); } });
   }
   function advance(to) {
      while (true) {
         timers.sort(function(a,b) { return a.at - b.at || a.id - b.id; });
         if (!timers.length || timers[0].at > to) break;
         var timer = timers.shift(); now = timer.at; timer.run();
      }
      now = to;
   }
   return { service: service, starts: starts, callbacks: callbacks, completions: completions,
      add: add, advance: advance, ready: function(value) { ready = value; } };
}

[undefined, false].forEach(function(option) {
   var f = fixture(option);
   assert.strictEqual(f.service.waitForCompletion, false);
   f.add(); f.add(); f.advance(200);
   assert.deepStrictEqual(f.starts, [100, 200], 'default allows concurrent unfinished calls at the configured interval');
   f.callbacks[1](null, 'second'); f.callbacks[0](null, 'first');
   assert.deepStrictEqual(f.completions, [[null, 'second'], [null, 'first']]);
});
var f = fixture(true);
f.add(); f.add(); f.advance(350);
assert.deepStrictEqual(f.starts, [100]);
f.add(); f.advance(400);
assert.deepStrictEqual(f.starts, [100], 'new arrivals cannot bypass the active call');
f.callbacks[0](null, 'first'); f.advance(400);
assert.deepStrictEqual(f.starts, [100,400], 'elapsed interval does not add another full delay');
f.callbacks[0](null, 'duplicate'); f.advance(600);
assert.deepStrictEqual(f.starts, [100,400], 'duplicate completion cannot release the next call');
f.callbacks[1]('failed', false); f.advance(600);
assert.deepStrictEqual(f.starts, [100,400,600], 'error callback also releases the queue');
assert.deepStrictEqual(f.completions, [[null,'first'],['failed',false]]);
f.callbacks[2](null, 'third');

f = fixture(true);
f.add(); f.add(); f.advance(100); f.callbacks[0](null, true);
f.advance(199); assert.deepStrictEqual(f.starts, [100]);
f.advance(200); assert.deepStrictEqual(f.starts, [100,200], 'fast completion still respects pacing');
f.callbacks[1](null, true);
f.add(true); f.add(true); f.advance(400);
assert.deepStrictEqual(f.starts, [100,200,300,400], 'synchronous completion and an empty queue recover correctly');
f.ready(false); f.add(); f.advance(600);
assert.deepStrictEqual(f.starts, [100,200,300,400]);
f.ready(true); f.advance(700);
assert.deepStrictEqual(f.starts, [100,200,300,400,700], 'not-ready retries remain paced');
console.log('service_queue_completion_test passed');
