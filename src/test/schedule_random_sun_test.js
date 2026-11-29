var assert = require('assert');
var fs = require('fs');
var vm = require('vm');
var util = require('util');

function fixture(samples) {
   var jobs = [], draws = 0;
   var math = Object.create(Math);
   math.random = function() { assert(draws < samples.length, 'unexpected random redraw'); return samples[draws++]; };
   function Base(config, owner) { this.name = config.name; this.uName = ':test'; this.owner = owner; }
   var module = { exports: {} };
   vm.runInNewContext(fs.readFileSync(require.resolve('../services/scheduleservice'), 'utf8'), {
      module: module, exports: module.exports, Math: math, Date: Date,
      console: { log: function() {}, error: function() {} },
      require: function(name) {
         if (name === 'util') return util;
         if (name === 'node-schedule') return { scheduleJob: function(date, callback) {
            var job = { date: date, callback: callback, cancel: function() { this.cancelled = true; } };
            jobs.push(job); return job;
         } };
         if (name === 'suncalc' || name === 'cron-parser') return {};
         return Base;
      }
   });
   var service = Object.create(module.exports.prototype);
   service.schedules = {};
   service.sunTimes = { sunset: new Date('2099-06-01T18:00:00Z') };
   var fired = [];
   var requester = { name: 'test', uName: ':test', scheduledEventTriggered: function(event) { fired.push(event.name); } };
   return { service: service, requester: requester, jobs: jobs, fired: fired, draws: function() { return draws; } };
}

for (var sign of [1, -1]) {
   for (var sample of [0, 0.5, 0.999999]) {
      var f = fixture([sample, 0.25]);
      f.service.registerEvents(f.requester, [{ name: 'sun', rule: 'sunset:' + sign * 600 + ':random', value: true }]);
      var schedule = f.service.schedules[':test'], rule = schedule.scheduledEvents[0].rules[0];
      var delta = Math.floor(sample * 601) * sign * 1000;
      assert.strictEqual(rule.rule.getTime(), f.service.sunTimes.sunset.getTime() + delta);
      assert.strictEqual(f.jobs[0].date.getTime(), rule.rule.getTime());
      f.jobs[0].callback.call(f.jobs[0]);
      assert.deepStrictEqual(f.fired, ['sun']);
      var first = f.jobs[0];
      schedule.refreshSunEvents(f.service.sunTimes);
      assert.strictEqual(f.draws(), 1);
      assert.strictEqual(f.jobs[1].date.getTime(), first.date.getTime());
      assert(first.cancelled);
      assert.strictEqual(schedule.determineClosestRule(new Date(rule.rule.getTime() + 1), null, rule).getTime(), rule.rule.getTime());
      schedule.refreshSunEvents({ sunset: new Date('2099-06-02T18:01:00Z') });
      assert.strictEqual(f.draws(), 2);
      assert.strictEqual(rule.rule.getTime(), new Date('2099-06-02T18:01:00Z').getTime() + sign * 150000);
   }
}
var f = fixture([0.75]);
f.service.registerEvents(f.requester, [{ name: 'zero', rule: 'sunset:0:random' }]);
assert.strictEqual(f.jobs[0].date.getTime(), f.service.sunTimes.sunset.getTime());
for (var offset of [600, -600, 0]) {
   var f = fixture([]);
   f.service.registerEvents(f.requester, [{ name: 'fixed', rule: 'sunset:' + offset }]);
   assert.strictEqual(f.jobs[0].date.getTime(), f.service.sunTimes.sunset.getTime() + offset * 1000);
   f.service.schedules[':test'].refreshSunEvents({ sunset: new Date('2099-06-02T18:01:00Z') });
   assert.strictEqual(f.jobs[1].date.getTime(), new Date('2099-06-02T18:01:00Z').getTime() + offset * 1000);
   assert.strictEqual(f.draws(), 0);
}
var f = fixture([0.5]);
f.service.registerEvents(f.requester, [{ name: 'cron', rule: '0 18 * * *' }]);
assert.strictEqual(f.jobs[0].date, '0 18 * * *');
f.service.addEvent(f.requester, { name: 'added', rule: 'sunset:600:random' });
assert.strictEqual(f.jobs[1].date.getTime(), f.service.sunTimes.sunset.getTime() + 300000);
for (var input of ['sunset:bad:random', 'sunset:1.5:random', '0 18 * * *:600:random']) {
   var f = fixture([]);
   assert.throws(function() { f.service.registerEvents(f.requester, [{ name: 'invalid', rule: input }]); }, /Random/);
}
console.log('schedule_random_sun_test passed');
