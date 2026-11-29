var assert = require('assert');
var util = require('../util');
var NamedObject = require('../namedobject');
var State = require('../state');
var StateProperty = require('../properties/stateproperty');
var originalSetTimeout = util.setTimeout;
var timers = [];
util.setTimeout = function(callback, duration, data) {
   var timer = { callback: callback, duration: duration, data: data };
   timers.push(timer);
   return timer;
};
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
try {
   for (var buffering of [false, true]) {
      for (var permitted of [false, true]) {
         for (var kind of ['source', 'counter', 'entry-counter', 'timeout', 'zero-timeout']) {
            var actions = [{ handler: 'actionHandler' }, { property: 'power', value: true }, { event: 'done' }];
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
            var f = fixture(config, buffering, permitted);
            if (kind === 'source' || kind === 'counter') f.event(true);
            else if (kind === 'entry-counter') assert.strictEqual(f.state.initialiseCounter(null), 'done');
            else {
               timers = [];
               var next = f.machine.setStateTimer(null, f.state);
               if (kind === 'timeout') {
                  assert.strictEqual(timers.length, 1);
                  timers[0].callback(timers[0].data);
               } else assert.strictEqual(next, 'done');
            }
            f.flush();
            assert.strictEqual(f.calls.filter(function(c) { return c === 'handler:waiting'; }).length, permitted ? 1 : 0, kind);
            assert.strictEqual(f.calls.filter(function(c) { return c === 'property:power'; }).length, permitted ? 1 : 0, kind);
            assert.strictEqual(f.calls.filter(function(c) { return c === 'event:done'; }).length, permitted ? 1 : 0, kind);
            if (permitted && f.calls.indexOf('next:done') !== -1) assert(f.calls.indexOf('handler:waiting') < f.calls.indexOf('next:done'));
            assert(f.priorities.every(function(priority) { return priority === 50; }));
            assert.strictEqual(JSON.stringify(actions), original, 'configuration preserved');
         }
      }
   }
   // Singular action syntax and separate source-level transition handler.
   var f = fixture({ source: { event: 'go', action: { handler: 'actionHandler' }, handler: 'transitionHandler' } }, false, true);
   f.event(42);
   assert.deepStrictEqual(f.calls, ['handler:waiting', 'transition-handler:42']);
   f = fixture({ source: { event: 'go', guard: { property: 'enabled' }, action: { handler: 'actionHandler' } } }, false, true);
   f.event(true); assert.deepStrictEqual(f.calls, [], 'source guard still gates nested actions');
   f = fixture({ actions: [{ handler: 'actionHandler' }, { handler: 'actionHandler' }] }, true, true);
   f.state.alignActions(); f.flush();
   assert.deepStrictEqual(f.calls, ['handler:waiting', 'handler:waiting'], 'entry handlers remain once per occurrence, not buffered/deduplicated');
   console.log('state_action_handlers_test passed');
} finally { util.setTimeout = originalSetTimeout; }
