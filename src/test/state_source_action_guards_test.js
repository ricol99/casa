var assert = require('assert');
var util = require('../util');
var NamedObject = require('../namedobject');
var State = require('../state');
var StateProperty = require('../properties/stateproperty');
var originalSetTimeout = util.setTimeout;
var originalError = console.error;
var timers = [], errors = [];
util.setTimeout = function(callback, duration, data) {
   var timer = { callback: callback, duration: duration, data: data };
   timers.push(timer);
   return timer;
};
console.error = function(message) { errors.push(message); };

function fixture(actions, buffering, permitted) {
   var thing = new NamedObject({ name: 'room', type: 'thing' }, ':room');
   var values = { input: 10, enabled: false, blocked: false }, calls = [];
   thing.getProperty = function(name) { return values[name]; };
   var machine = new StateProperty({ name: 'machine', type: 'stateproperty', states: [] }, thing);
   machine.fetchOrCreateSourceListener = function(config) {
      var key = config.uName + ':' + config.property;
      if (!machine.sourceListeners[key]) {
         machine.sourceListeners[key] = { sourceEventName: key, stateOwned: true,
            getPropertyValue: function() { return values[config.property]; } };
      }
      return machine.sourceListeners[key];
   };
   var state = new State({ name: 'waiting', priority: 50, actions: actions }, machine);
   machine.currentState = state;
   machine.takeControl = function(priority) { assert.strictEqual(priority, 50); return permitted; };
   machine.alignPropertiesInternal = function(list) {
      list.forEach(function(action) { calls.push({ property: action.property, value: action.value }); });
   };
   machine.alignEventsInternal = function(list) { assert.strictEqual(list.length, 0); };
   function run(fn) {
      if (buffering) machine.startBufferingActionsInternal();
      fn();
      if (buffering) machine.flushBufferedActionsInternal();
   }
   return { state: state, machine: machine, values: values, calls: calls,
      enter: function() { run(function() { state.alignActions(); }); },
      update: function(name, value) {
         values[name] = value;
         var listener = machine.sourceListeners[thing.uName + ':' + name];
         if (listener) run(function() {
            machine.newEventReceivedFromSource(listener, { name: name, value: value });
         });
      } };
}

try {
   for (var buffering of [false, true]) {
      for (var plural of [false, true]) {
         var action = { property: 'output', source: { property: 'input' } };
         if (plural) action.guards = [{ property: 'enabled' }, { property: 'blocked', invert: true }];
         else action.guard = { property: 'enabled' };
         var config = [action], before = JSON.stringify(config);
         var f = fixture(config, buffering, true);
         assert(f.state.actions[0].source.sourceListener, 'source registered alongside guards');
         f.enter(); assert.deepStrictEqual(f.calls, []);
         f.update('input', 20); f.update('input', 30);
         assert.deepStrictEqual(f.calls, [], 'false guards block source changes');
         f.update('enabled', true);
         assert.deepStrictEqual(f.calls, [{ property: 'output', value: 30 }], 'active guard applies latest value only');
         f.update('input', 40);
         assert.strictEqual(f.calls.length, 2);
         assert.strictEqual(f.calls[1].value, 40);
         f.update('enabled', false); f.update('input', 50);
         assert.strictEqual(f.calls.length, 2);
         f.update('enabled', true);
         assert.strictEqual(f.calls[2].value, 50);
         if (plural) {
            f.update('blocked', true); f.update('input', 60);
            assert.strictEqual(f.calls.length, 3, 'all guards checked');
            f.update('blocked', false);
            assert.strictEqual(f.calls[3].value, 60);
         }
         assert.strictEqual(f.state.activeGuardedActions.length, 0, 'no second dispatch through active queue');
         // Old hot-start snapshots can contain these actions in the active queue.
         f.state.activeGuardedActions.push(f.state.actions[0]);
         var count = f.calls.length;
         f.update('enabled', true);
         assert.strictEqual(f.calls.length, count + 1, 'restored active queue does not duplicate source actions');
         assert.strictEqual(JSON.stringify(config), before, 'caller action config unchanged');
         var reused = fixture(config, buffering, true);
         reused.enter(); reused.update('enabled', true);
         assert.deepStrictEqual(reused.calls, [{ property: 'output', value: 10 }], 'configuration can be reused');
      }
      var f = fixture([{ property: 'output', source: { property: 'input' }, guard: { property: 'enabled', active: false } }], buffering, true);
      f.enter(); f.update('enabled', true);
      assert.deepStrictEqual(f.calls, [], 'inactive guard does not trigger');
      f.update('input', 20);
      assert.strictEqual(f.calls[0].value, 20);
      f.update('enabled', false); f.update('input', 30);
      assert.strictEqual(f.calls.length, 1, 'inactive guard still checked on input');

      f = fixture([{ property: 'output', source: { property: 'enabled' }, guards: [
         { property: 'enabled' }, { property: 'enabled' }
      ] }], buffering, true);
      f.enter(); f.update('enabled', true);
      assert.deepStrictEqual(f.calls, [{ property: 'output', value: true }], 'shared source/guards dispatch once');
      // A normal state source on this property must not hide the action guard update.
      f.state.sourceMap[':room:enabled'] = [{ guards: [] }];
      f.update('enabled', false); f.update('enabled', true);
      assert.strictEqual(f.calls.length, 2);

      f = fixture([{ property: 'output', source: { uName: ':remote', property: 'enabled' },
         guard: { property: 'enabled' } }], buffering, true);
      f.enter(); f.update('enabled', true);
      assert.strictEqual(f.calls.length, 1, 'local guard applies remote source value');
      f.state.processSourceEvent(':unrelated:enabled', 'enabled', true);
      assert.strictEqual(f.calls.length, 1, 'same property name on another source does not trigger');

      f = fixture([{ property: 'output', source: { property: 'input' } }], buffering, true);
      f.enter(); f.update('input', 25);
      assert.deepStrictEqual(f.calls, [{ property: 'output', value: 10 }, { property: 'output', value: 25 }]);
      f = fixture([{ property: 'output', source: { property: 'input' }, guard: { property: 'enabled' } }], buffering, false);
      f.values.enabled = true; f.enter(); f.update('input', 25);
      assert.deepStrictEqual(f.calls, [], 'priority checks remain in force');

      for (var delay of [0, 2, -1]) {
         for (var guarded of [false, true]) {
            timers = []; errors = [];
            var invalid = { property: 'output', source: { property: 'input' }, delay: delay };
            if (guarded) invalid.guard = { property: 'enabled' };
            f = fixture([invalid, { property: 'ordinary', value: 1 }], buffering, true);
            f.enter();
            assert.strictEqual(errors.length, 1);
            assert(errors[0].includes('source with delay is unsupported'));
            f.update('input', 20); f.update('enabled', true); f.update('input', 30);
            assert.deepStrictEqual(f.calls, [{ property: 'ordinary', value: 1 }], 'invalid action skipped in every path');
            assert.strictEqual(timers.length, 0, 'no delayed timer from source or guard changes');
         }
      }
   }
   // Preserve event payloads: event listeners do not cache a property value.
   var state = Object.create(State.prototype), eventCalls = [];
   state.actions = [{ event: 'output', source: { sourceListener: {
      sourceEventName: 'event-input', getPropertyValue: function() { return undefined; }
   } } }];
   state.owner = { alignActions: function(actions) { eventCalls.push(actions[0].value); } };
   state.processActionsWithSources('event-input', 'input', 42);
   assert.deepStrictEqual(eventCalls, [42]);
   console.log('Source-driven entry action guard tests passed');
}
finally {
   util.setTimeout = originalSetTimeout;
   console.error = originalError;
}
