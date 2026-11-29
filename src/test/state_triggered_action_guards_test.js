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
   var values = { enabled: false, blocked: false };
   owner.getProperty = function(name) { return values[name]; };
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
   return { machine: machine, state: state, calls: calls, priorities: priorities, values: values,
      event: function(value) { machine.newEventReceivedFromSource({ sourceEventName: 'go' }, { name: 'go', value: value }); },
      flush: function() { if (buffering) machine.flushBufferedActionsInternal(); } };
}
try {
   for (var buffering of [false, true]) {
      for (var kind of ['source', 'counter', 'entry-counter', 'timeout', 'zero-timeout']) {
         var actions = [
            { property: 'allowed', value: true, guard: { property: 'enabled' } },
            { event: 'allowed', guards: [{ property: 'enabled' }, { property: 'blocked', invert: true }] },
            { handler: 'actionHandler', guards: [{ property: 'enabled', active: true }] },
            { property: 'unconditional', value: true },
            { event: 'inverted', guard: { property: 'enabled', invert: true } },
            { event: 'previous', guard: { previousState: 'start' } }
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
         f.machine.previousState = { name: 'start' };
         function trigger() {
            if (kind === 'source' || kind === 'counter') f.event(true);
            else if (kind === 'entry-counter') assert.strictEqual(f.state.initialiseCounter(null), 'done');
            else {
               timers = [];
               var next = f.machine.setStateTimer(null, f.state);
               if (kind === 'timeout') timers[0].callback(timers[0].data);
               else assert.strictEqual(next, 'done');
            }
         }
         trigger();
         // Changing a guard before the buffer flush must not revive skipped actions.
         f.values.enabled = true;
         f.state.processSourceEvent('enabled', 'enabled', true);
         f.flush();
         assert.deepStrictEqual(f.calls.filter(function(c) { return c.indexOf('next:') !== 0; }),
            ['property:unconditional', 'event:inverted', 'event:previous'], kind);
         assert.strictEqual(f.state.activeGuardedActions.length, 0, 'no deferred active actions');
         assert.strictEqual(f.machine.sourceListeners.enabled, undefined, 'no new guard subscriptions');
         f.calls.length = 0;
         if (buffering) f.machine.startBufferingActionsInternal();
         trigger(); f.flush();
         assert.deepStrictEqual(f.calls.filter(function(c) { return c.indexOf('next:') !== 0; }),
            ['handler:waiting', 'property:allowed', 'property:unconditional', 'event:allowed', 'event:previous'], kind);
         assert.strictEqual(JSON.stringify(actions), original, 'caller configuration unchanged');
         f.calls.length = 0;
         f.values.blocked = true;
         trigger(); f.flush();
         assert(!f.calls.includes('event:allowed'), 'all plural guards must pass');
      }
   }
   // Source-level guard remains separate, including active source guard reevaluation.
   var f = fixture({ source: { event: 'go', guard: { property: 'enabled' },
      action: { handler: 'actionHandler', guard: { property: 'blocked' } } } }, false, true);
   f.event(true); assert.deepStrictEqual(f.calls, []);
   f.values.enabled = true;
   f.state.processSourceEvent('enabled', 'enabled', true);
   assert.deepStrictEqual(f.calls, [], 'source guard passing does not bypass a false action guard');
   f.values.blocked = true;
   f.state.processSourceEvent('blocked', 'blocked', true);
   assert.deepStrictEqual(f.calls, [], 'nested active guard does not defer action');
   f.event(true); assert.deepStrictEqual(f.calls, ['handler:waiting']);
   // Immediate source-property matching on state entry uses the same checks.
   f = fixture({ source: { property: 'enabled', value: false, nextState: 'done',
      action: { handler: 'actionHandler', guard: { property: 'blocked' } } } }, false, true);
   var sourceKey = require('../sourcelistener').getSourceEventName(f.machine.owner.uName, f.state.sources[0]);
   f.machine.sourceListeners[sourceKey] = { getSource: function() { return { properties: { enabled: {} }, getProperty: function() { return false; } }; } };
   assert.strictEqual(f.state.checkSourceProperties(), 'done');
   assert.deepStrictEqual(f.calls, []);
   console.log('state_triggered_action_guards_test passed');
} finally { util.setTimeout = originalSetTimeout; }
