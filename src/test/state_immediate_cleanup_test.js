var assert = require('assert');
var util = require('../util');
var NamedObject = require('../namedobject');
var State = require('../state');
var StateProperty = require('../properties/stateproperty');
var originalSetTimeout = util.setTimeout, originalClearTimeout = util.clearTimeout;
var timers;
util.setTimeout = function(callback, duration, data) {
   var timer = { callback: callback, duration: duration, data: data, cancelled: false,
      left: function() { return this.remaining === undefined ? this.duration : this.remaining; } };
   timers.push(timer);
   return timer;
};
util.clearTimeout = function(timer) { timer.cancelled = true; };
function fixture(states, cold, buffering) {
   timers = [];
   var values = { ready: true, duration: 7 }, effects = [];
   var thing = new NamedObject({ name: 'room', type: 'thing' }, ':room');
   thing.properties = { ready: {} };
   thing.getProperty = function(name) { return values[name]; };
   var machine = new StateProperty({ name: 'machine', type: 'stateproperty', states: [], removeDuplicates: buffering }, thing);
   machine.fetchOrCreateSourceListener = function(config) {
      var name = require('../sourcelistener').getSourceEventName(config.uName, config);
      var listener = { sourceEventName: name, getSource: function() { return thing; },
         getPropertyValue: function() { return values[config.property]; } };
      machine.sourceListeners[name] = listener;
      return listener;
   };
   states.forEach(function(config) { machine.states[config.name] = new State(config, machine); });
   machine.cold = cold;
   machine.takeControl = function() { return true; };
   machine.alignPropertiesInternal = function(actions) {
      actions.forEach(function(action) { effects.push([action.property, action.value]); });
   };
   machine.alignEventsInternal = function(actions) {
      actions.forEach(function(action) { effects.push([action.event, action.value]); });
   };
   return { machine: machine, effects: effects, values: values };
}
function fire(timer) { timer.callback(timer.data); }
try {
   for (var cold of [false, true]) for (var buffering of [false, true]) {
      for (var kind of ['zero-timeout', 'guard', 'source', 'counter']) for (var delay of [0, 2]) {
         var waiting = { name: 'waiting', sources: [], actions: [
            { property: 'late', value: 1, delay: delay },
            { property: 'guarded-late', value: 1, delay: delay, guard: { property: 'ready' } },
            { property: 'entry', value: 1 }
         ] };
         if (kind === 'zero-timeout') waiting.timeout = { duration: 0, nextState: 'done', action: { property: 'timeout', value: 1 } };
         if (kind === 'guard') waiting.guard = { property: 'ready', value: true, nextState: 'done' };
         if (kind === 'source') waiting.source = { property: 'ready', value: true, nextState: 'done' };
         if (kind === 'counter') waiting.counter = { limit: 0, nextState: 'done' };
         var f = fixture([waiting, { name: 'done', action: { property: 'destination', value: 1 } }], cold, buffering);
         f.machine.setState(null, 'waiting', false);
         assert.strictEqual(f.machine.currentState.name, 'done', kind);
         assert.strictEqual(timers.length, 2);
         assert(timers.every(function(t) { return t.cancelled; }), 'all entry delays cancelled: ' + kind);
         assert.deepStrictEqual(f.machine.states.waiting.actionTimeouts, []);
         assert.deepStrictEqual(f.machine.states.waiting.delayedActionGuards, {});
         assert.deepStrictEqual(f.machine.states.waiting.activeGuardedActions, []);
         assert.deepStrictEqual(f.machine.states.waiting.activeGuardedSources, []);
         var expected = [['entry', 1]];
         if (kind === 'zero-timeout') expected.push(['timeout', 1]);
         expected.push(['destination', 1]);
         assert.deepStrictEqual(f.effects, expected);
         timers.forEach(fire);
         assert.deepStrictEqual(f.effects, expected, 'late callbacks cannot write');
         // Re-enter and stay this time: old callbacks cannot affect newly armed delays.
         f.values.ready = false;
         delete f.machine.states.waiting.timeout;
         delete f.machine.states.waiting.counter;
         f.machine.cold = false;
         var oldTimers = timers.slice();
         f.machine.setState('done', 'waiting', false);
         oldTimers.forEach(fire);
         assert.strictEqual(f.effects.length, expected.length + 1);
         fire(timers[2]);
         assert.deepStrictEqual(f.effects[f.effects.length - 1], ['late', 1]);
         f.values.ready = true;
         f.machine.states.waiting.processDelayedActionGuards('ready');
         fire(timers[3]);
         assert.deepStrictEqual(f.effects[f.effects.length - 1], ['guarded-late', 1]);
      }
      // Multi-step chain keeps output ordering/deduplication and final state's delay.
      var f = fixture([
         { name: 'a', actions: [{ property: 'shared', value: 'a' }, { property: 'late-a', value: 1, delay: 2 }], timeout: { duration: 0, nextState: 'b' } },
         { name: 'b', actions: [{ property: 'shared', value: 'b' }, { property: 'late-b', value: 1, delay: 2 }], timeout: { duration: 0, nextState: 'c' } },
         { name: 'c', actions: [{ property: 'shared', value: 'c' }, { property: 'late-c', value: 1, delay: 2 }] }
      ], cold, buffering);
      f.machine.setState(null, 'a', false);
      assert.deepStrictEqual(f.effects, buffering ? [['shared', 'c']] : [['shared', 'a'], ['shared', 'b'], ['shared', 'c']]);
      assert.deepStrictEqual(timers.map(function(t) { return t.cancelled; }), [true, true, false]);
      timers.forEach(fire);
      assert.deepStrictEqual(f.effects[f.effects.length - 1], ['late-c', 1]);
   }
   // Warm immediate transfers retain duration/property/source timeout inheritance.
   for (var kind of ['duration', 'property', 'source', 'remaining']) {
      var timeout = { nextState: 'done' };
      if (kind === 'duration') timeout.duration = 7;
      if (kind === 'property') timeout.property = 'duration';
      if (kind === 'source') timeout.source = { property: 'duration' };
      if (kind === 'remaining') timeout.from = ['start'];
      var f = fixture([
         { name: 'start', timeout: { duration: 20, nextState: 'done' } },
         { name: 'bridge', timeout: timeout, guard: { property: 'ready', value: true, nextState: 'end' }, action: { property: 'late', value: 1, delay: 1 } },
         { name: 'end', timeout: { from: ['bridge'], nextState: 'done' } }, { name: 'done' }
      ], false, true);
      f.machine.setState(null, 'start', false);
      var originalTimer = f.machine.stateTimer;
      originalTimer.remaining = 4500;
      f.machine.setState('start', 'bridge', false);
      assert(originalTimer.cancelled);
      assert.strictEqual(f.machine.currentState.name, 'end');
      assert.strictEqual(f.machine.stateTimer.duration, kind === 'remaining' ? 4500 : 7000);
      assert.strictEqual(timers[1].cancelled, true);
      assert.strictEqual(f.machine.stateTimer.cancelled, false);
   }
   // Cold-start inheritance keeps the existing fallback, not warm-transfer duration.
   var f = fixture([
      { name: 'bridge', timeout: { duration: 7 }, guard: { property: 'ready', value: true, nextState: 'end' }, action: { property: 'late', value: 1, delay: 1 } },
      { name: 'end', timeout: { from: ['bridge'], duration: 10, nextState: 'done' } }, { name: 'done' }
   ], true, true);
   f.machine.setState(null, 'bridge', false);
   assert.strictEqual(f.machine.stateTimer.duration, 10000);
   assert(timers[0].cancelled);
   // Same-state timer renewal must not cancel/restart an entry delay.
   f = fixture([{ name: 'stay', timeout: { duration: 10 }, action: { property: 'late', value: 1, delay: 2 } }], false, true);
   f.machine.setState(null, 'stay', false);
   var entryTimer = timers[0], stateTimer = f.machine.stateTimer;
   f.machine.moveToNextState('stay');
   assert(stateTimer.cancelled);
   assert.strictEqual(entryTimer.cancelled, false);
   assert.strictEqual(f.machine.states.stay.actionTimeouts.length, 1);
   fire(entryTimer);
   assert.deepStrictEqual(f.effects, [['late', 1]]);
   console.log('Immediate state cleanup tests passed');
} finally {
   util.setTimeout = originalSetTimeout;
   util.clearTimeout = originalClearTimeout;
}
