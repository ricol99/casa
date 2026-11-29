var assert = require('assert');
var util = require('../util');
var NamedObject = require('../namedobject');
var State = require('../state');
var setTimeoutOriginal = util.setTimeout, clearTimeoutOriginal = util.clearTimeout;
var timers, now;
util.setTimeout = function(callback, duration, data) {
   var timer = { callback: callback, duration: duration, data: data, at: now + duration,
      cancelled: false, fired: false, left: function() { return this.at - now; } };
   timers.push(timer);
   return timer;
};
util.clearTimeout = function(timer) { timer.cancelled = true; };
function advance(ms) {
   now += ms;
   timers.slice().forEach(function(timer) {
      if (!timer.cancelled && !timer.fired && timer.at <= now) {
         timer.fired = true;
         timer.callback(timer.data);
      }
   });
}
function fixture(actions) {
   now = 0; timers = [];
   var values = { ready: false, blocked: false }, applied = [], handlers = [];
   var thing = new NamedObject({ name: 'room', type: 'thing' }, ':room');
   thing.getProperty = function(name) { return values[name]; };
   var owner = new NamedObject({ name: 'machine', type: 'stateproperty' }, thing);
   owner.priority = 50;
   owner.fetchOrCreateSourceListener = function(config) { return { sourceEventName: config.property }; };
   owner.alignActions = function(list) { if (list) applied.push.apply(applied, list); };
   owner.launchActionFunction = function(name) { handlers.push(name); };
   var config = { name: 'waiting', actions: actions };
   var state = new State(config, owner);
   return { state: state, owner: owner, config: config, values: values, applied: applied, handlers: handlers,
      update: function(name, value) { values[name] = value; state.processSourceEvent(name, name, value); } };
}
try {
   var f = fixture([{ property: 'power', value: true, delay: 2, guard: { property: 'ready' } }]);
   f.state.alignActions();
   assert.strictEqual(timers.length, 0, 'false entry guard must not start a delay');
   f.update('ready', true);
   assert.strictEqual(timers.length, 1);
   advance(1000);
   f.update('ready', true);
   f.state.alignActions();
   assert.strictEqual(timers.length, 1, 'repeated truth and action realignment must not restart the timer');
   f.update('ready', false);
   assert(timers[0].cancelled);
   timers[0].callback(timers[0].data);
   assert.strictEqual(f.applied.length, 0, 'late cancelled callbacks are harmless');
   f.update('ready', true);
   assert.strictEqual(timers.length, 2);
   assert.strictEqual(timers[1].duration, 2000);
   advance(1999); assert.strictEqual(f.applied.length, 0);
   advance(1); assert.strictEqual(f.applied.length, 1);
   f.update('ready', true); assert.strictEqual(timers.length, 2, 'no repeat while continuously true after firing');
   f.update('ready', false); f.update('ready', true);
   assert.strictEqual(timers.length, 3, 'new false/true period rearms');
   var old = timers[2];
   f.state.exiting();
   f.state.alignActions();
   old.callback(old.data);
   assert.strictEqual(f.applied.length, 1, 'old callback cannot execute a new entry timer');
   advance(2000); assert.strictEqual(f.applied.length, 2);

   f = fixture([{ handler: 'readyLater', delay: 1, guards: [
      { property: 'ready' }, { property: 'blocked', invert: true } ] }]);
   f.values.ready = true;
   f.state.alignActions();
   assert.strictEqual(timers.length, 1, 'true entry guards start the delay');
   // Same property also used as a normal state source: must still cancel the action.
   f.state.sourceMap.blocked = [{ guards: [], nextState: 'other' }];
   f.update('blocked', true); assert(timers[0].cancelled);
   f.update('blocked', false); assert.strictEqual(timers.length, 2);
   advance(1000);
   assert.deepStrictEqual(f.handlers, ['readyLater']);
   assert.strictEqual(f.applied.length, 0, 'handler must not fall through as an unnamed event');

   f = fixture([{ property: 'power', value: true, delay: 1, guard: { property: 'ready', active: false } }]);
   f.values.ready = true; f.state.alignActions();
   f.update('ready', false);
   advance(1000); assert.strictEqual(f.applied.length, 0, 'expiry rechecks even a non-active guard');
   f.update('ready', true); assert.strictEqual(timers.length, 1, 'inactive guards do not acquire live triggering');

   f = fixture([
      { property: 'power', value: true, guard: { property: 'ready' } },
      { event: 'notify', value: 'done', delay: 0, guard: { property: 'ready' } },
      { property: 'level', value: 50, delay: 2, guards: [
         { property: 'ready' }, { property: 'ready' }, { property: 'blocked', invert: true } ] }
   ]);
   f.state.alignActions();
   f.update('ready', true);
   assert.strictEqual(f.applied.length, 1, 'ordinary guarded action remains immediate');
   assert.strictEqual(timers.length, 2, 'duplicate guard declarations create only one timer per action');
   advance(0);
   assert.strictEqual(f.applied[1].event, 'notify', 'zero delay still dispatches through the timer');
   f.update('ready', true);
   assert.strictEqual(timers.length, 2);
   assert.strictEqual(f.applied.length, 3, 'ordinary active guard keeps its existing repeat behaviour');
   f.update('blocked', true);
   assert(timers[1].cancelled, 'any false guard cancels the pending action');
   advance(2000);
   assert.strictEqual(f.applied.length, 3);

   // Export/import must retain remaining duration, action identity and the satisfied latch.
   f = fixture([{ property: 'power', value: true, delay: 2, guard: { property: 'ready' } }]);
   f.values.ready = true; f.state.alignActions(); advance(500);
   var saved = {}; f.state.export(saved); f.state.exiting();
   var restored = new State(f.config, f.owner);
   restored.import(saved); restored.hotStart();
   assert.strictEqual(timers[1].duration, 1500);
   assert.strictEqual(restored.actionTimeouts[0].action, restored.actions[0]);
   restored.processSourceEvent('ready', 'ready', true);
   assert.strictEqual(timers.length, 2);
   f.values.ready = false; restored.processSourceEvent('ready', 'ready', false);
   assert(timers[1].cancelled);
   f.values.ready = true; restored.processSourceEvent('ready', 'ready', true);
   assert.strictEqual(timers[2].duration, 2000);
   advance(2000); assert.strictEqual(f.applied.length, 1);
   var completed = {}; restored.export(completed);
   var resumed = new State(f.config, f.owner); resumed.import(completed); resumed.hotStart();
   resumed.processSourceEvent('ready', 'ready', true);
   assert.strictEqual(timers.length, 3, 'completed true period stays completed after hot start');
   console.log('state_guarded_delay_test passed');
} finally {
   util.setTimeout = setTimeoutOriginal; util.clearTimeout = clearTimeoutOriginal;
}
