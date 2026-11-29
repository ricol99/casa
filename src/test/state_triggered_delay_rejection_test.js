var assert = require('assert');
var util = require('../util');
var NamedObject = require('../namedobject');
var State = require('../state');
var StateProperty = require('../properties/stateproperty');
var originalSetTimeout = util.setTimeout;
var originalClearTimeout = util.clearTimeout;
var timers = [];
util.setTimeout = function(callback, duration, data) {
   var timer = { callback: callback, duration: duration, data: data };
   timers.push(timer);
   return timer;
};
util.clearTimeout = function(timer) { timer.cancelled = true; };
function fixture(config, buffering, permitted) {
   var owner = new NamedObject({ name: 'room', type: 'thing' }, ':room');
   var calls = [], priorities = [];
   owner.getProperty = function() { return false; };
   owner.newTimeoutTransaction = function() {};
   owner.actionHandler = function(state) {
      assert.strictEqual(this, owner);
      assert.strictEqual(arguments.length, 1, 'action handler receives current state only');
      calls.push('handler:' + state.name);
   };
   owner.transitionHandler = function(state, data) { calls.push('transition-handler:' + data.value); };
   var machine = new StateProperty({ name: 'machine', type: 'stateproperty', states: [] }, owner);
   machine.fetchOrCreateSourceListener = function(config) {
      var listener = { sourceEventName: config.event || config.property, stateOwned: true };
      machine.sourceListeners[listener.sourceEventName] = listener;
      return listener;
   };
   var state = new State(Object.assign({ name: 'waiting', priority: 50 }, config), machine);
   machine.currentState = state;
   machine.takeControl = function(priority) { priorities.push(priority); return permitted; };
   machine.alignPropertiesInternal = function(actions) { actions.forEach(function(a) { calls.push('property:' + a.property); }); };
   machine.alignEventsInternal = function(actions) { actions.forEach(function(a) { assert(a.event, 'never raise an unnamed event'); calls.push('event:' + a.event); }); };
   machine.moveToNextState = function(name) { calls.push('next:' + name); };
   if (buffering) machine.startBufferingActionsInternal();
   return { machine: machine, state: state, calls: calls, priorities: priorities,
      event: function(value) { machine.newEventReceivedFromSource({ sourceEventName: 'go' }, { name: 'go', value: value }); },
      flush: function() { if (buffering) machine.flushBufferedActionsInternal(); } };
}
var originalError = console.error;
var errors = [];
console.error = function(message) { errors.push(message); };
try {
   for (var buffering of [false, true]) {
      for (var kind of ['source', 'counter', 'entry-counter', 'timeout', 'zero-timeout']) {
         for (var delay of [0, 2, -1]) {
            var actions = [
               { handler: 'actionHandler', delay: delay },
               { property: 'skipped', value: true, delay: delay, guard: { property: 'disabled' } },
               { event: 'skipped', delay: delay },
               { handler: 'actionHandler' },
               { property: 'power', value: true },
               { event: 'done' }
            ];
            var original = JSON.stringify(actions);
            var config = { sources: [] };
            if (kind === 'source') config.source = { event: 'go', actions: actions, nextState: 'done' };
            if (kind === 'counter') {
               config.source = { event: 'go', count: true };
               config.counter = { limit: 1, actions: actions, nextState: 'done' };
            }
            if (kind === 'entry-counter') config.counter = { limit: 0, actions: actions, nextState: 'done' };
            if (kind === 'timeout' || kind === 'zero-timeout') config.timeout = {
               duration: kind === 'timeout' ? 1 : 0, actions: actions, nextState: 'done'
            };
            var f = fixture(config, buffering, true);
            timers = []; errors = [];
            if (kind === 'source' || kind === 'counter') f.event(true);
            else if (kind === 'entry-counter') assert.strictEqual(f.state.initialiseCounter(null), 'done');
            else {
               var next = f.machine.setStateTimer(null, f.state);
               if (kind === 'timeout') timers[0].callback(timers[0].data);
               else assert.strictEqual(next, 'done');
            }
            f.flush();
            assert.deepStrictEqual(f.calls.filter(function(c) { return c.indexOf('next:') !== 0; }),
               ['handler:waiting', 'property:power', 'event:done'], kind);
            if (['source', 'counter', 'timeout'].includes(kind)) assert(f.calls.includes('next:done'));
            assert.strictEqual(errors.length, 3, 'each delayed action is diagnosed, including false-guarded actions');
            assert(errors.every(function(e) { return e.includes(f.state.uName) && e.includes('delay is unsupported') && e.includes('skipping action'); }));
            assert.strictEqual(f.state.actionTimeouts.length, 0);
            assert.strictEqual(timers.length, kind === 'timeout' ? 1 : 0, 'no action timers created');
            assert.strictEqual(JSON.stringify(actions), original);
         }
      }
   }
   // State-entry delays retain their existing timer path.
   var f = fixture({ action: { property: 'entry', value: true, delay: 2 } }, false, true);
   timers = []; errors = [];
   f.state.alignActions();
   assert.deepStrictEqual(f.calls, []);
   assert.strictEqual(timers.length, 1);
   timers[0].callback(timers[0].data);
   assert.deepStrictEqual(f.calls, ['property:entry']);
   assert.deepStrictEqual(errors, []);
   // Immediate transfers cancel pending state-entry delays.
   var owner = new NamedObject({ name: 'room', type: 'thing' }, ':room');
   var machine = new StateProperty({ name: 'immediate', type: 'stateproperty', states: [
      { name: 'waiting', action: { property: 'entry', value: true, delay: 2 }, timeout: { duration: 0, nextState: 'done' } },
      { name: 'done' }
   ] }, owner);
   var effects = [];
   machine.takeControl = function() { return true; };
   machine.alignPropertiesInternal = function(actions) { effects.push.apply(effects, actions); };
   machine.alignEventsInternal = function() {};
   timers = [];
   machine.setState(null, 'waiting', false);
   assert.strictEqual(machine.currentState.name, 'done');
   assert.strictEqual(machine.states.waiting.actionTimeouts.filter(Boolean).length, 0);
   assert.strictEqual(timers[0].cancelled, true);
   timers[0].callback(timers[0].data);
   assert.deepStrictEqual(effects, [], 'late cancelled callback cannot produce an output');
   console.log('state_triggered_delay_rejection_test passed');
} finally { util.setTimeout = originalSetTimeout; util.clearTimeout = originalClearTimeout; console.error = originalError; }
