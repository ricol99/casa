var assert = require('assert');
var http = require('http');
var PeerCasa = require('../peercasa');
var ConsoleApiService = require('../services/consoleapiservice');
var SourceBaseConsoleApi = require('../consoleapis/sourcebaseconsoleapi');
var McpService = require('../services/mcpservice');

(async function() {
   var server = http.createServer(), io = require('socket.io')(server), client;
   var peer = Object.create(PeerCasa.prototype);
   peer.uName = ':host'; peer.name = 'host'; peer.casa = { uName: ':gateway' };
   peer.incompleteRequests = {}; peer.reqId = 0; peer.sources = {};
   var resets = 0, writes = [], applyWrites = true;
   var target = { uName: ':room:private', name: 'private', local: true, properties: {
      MODE: { value: 'auto', valid: true }, 'MODE-EXPIRES-AT': { value: -1, valid: true },
      'MODE-RESTING-STATE': { value: 'auto', valid: true },
      'MANUAL-MODE-DURATION': { value: -1, valid: true }, 'MANUAL-MODE-ACTIVE': { value: false, valid: true },
      'HOLIDAY-MODE-ACTIVE': { value: true, valid: true }
   } };
   target.getProperty = function(name) { return this.properties[name] && this.properties[name].value; };
   target.on = function() { throw new Error('Manual management must not subscribe'); };
   target.setProperty = function(name, value, data) {
      writes.push([name, value, data]);
      if (!applyWrites) return true;
      var changed = this.properties[name].value !== value;
      this.properties[name].value = value;
      if (!changed && !data.forceUpdate) return true;
      setTimeout(function() {
         if (name === 'MANUAL-MODE-DURATION' && value > 0 || name === 'MANUAL-MODE-ACTIVE' && value === true) {
            target.properties.MODE.value = 'manual';
            target.properties['MANUAL-MODE-ACTIVE'].value = true;
            var duration = target.getProperty('MANUAL-MODE-DURATION');
            target.properties['MODE-EXPIRES-AT'].value = duration > 0 ? Date.now() + duration * 1000 : -1;
            resets++;
         }
         else {
            target.properties.MODE.value = 'auto';
            target.properties['MANUAL-MODE-ACTIVE'].value = false;
            target.properties['MODE-EXPIRES-AT'].value = -1;
         }
      }, 30);
      return true;
   };
   var api = Object.create(SourceBaseConsoleApi.prototype);
   api.myObj = function() { return target; }; api.sessions = {};
   var service = Object.create(ConsoleApiService.prototype);
   service.uName = ':console'; service.sessions = {};
   service.gang = { findNamedObject: function(name) { return name === target.uName ? target : null; } };
   service.findOrCreateConsoleApiObject = function() { return api; };
   var interactive = service.getSession('interactive', null);
   var receiver = Object.create(PeerCasa.prototype);
   receiver.uName = ':gateway'; receiver.casa = { findService: function() { return service; } };
   io.on('connection', function(socket) {
      receiver.socket = socket;
      socket.on('console-command-req', receiver.socketConsoleCommandReqCb.bind(receiver));
   });
   var mcp = Object.create(McpService.prototype);
   function call(name, args) {
      return new Promise(function(resolve) {
         mcp.handleToolCall(1, { name: 'casa.' + name, arguments: args }, { status: function() { return this; }, json: resolve });
      });
   }
   try {
      await new Promise(function(resolve, reject) { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
      client = require('socket.io-client')('http://127.0.0.1:' + server.address().port, { transports: ['websocket'], reconnection: false });
      await new Promise(function(resolve, reject) { client.on('connect', resolve); client.on('connect_error', reject); });
      peer.socket = client; peer.connected = true;
      client.on('console-command-resp', peer.socketConsoleCommandRespCb.bind(peer));
      for (var placement of ['local', 'mirrored', 'unmirrored-inferred', 'unmirrored-explicit']) {
         var local = placement === 'local';
         var localCasa = { name: 'gateway', findService: function() { return service; } };
         // Stale mirror deliberately disagrees with the owner; it must never be read.
         var mirror = { uName: target.uName, casa: peer, type: 'peersource', properties: {},
            getProperty: function() { throw new Error('Status must come from owner'); } };
         target.casa = local ? localCasa : receiver.casa;
         mcp.gang = { casa: localCasa, findPeerCasa: function(name) { return name === 'host' ? peer : null; },
            findNamedObject: function(name) {
               if (name === target.uName) return local ? target : placement === 'mirrored' ? mirror : null;
               if (name === ':room' && placement === 'unmirrored-inferred') return { casa: peer };
               return null;
            } };
         var args = { uName: target.uName };
         if (placement === 'unmirrored-explicit') args.casa = 'host';
         var result = await call('get_control_status', args);
         assert(!result.error, JSON.stringify(result));
         assert.strictEqual(result.result.structuredContent.mode, 'auto');
         assert.strictEqual(result.result.structuredContent.timingAuthority, 'local', 'owner observation');
         result = await call('set_mode_manual', Object.assign({}, args, { duration: 30 }));
         assert.strictEqual(result.result.structuredContent.completed, true, placement);
         assert.strictEqual(result.result.structuredContent.controlStatus.manualOverride.status, 'timed');
         var before = resets;
         result = await call('renew_manual_override', Object.assign({}, args, { duration: 30 }));
         assert.strictEqual(result.result.structuredContent.completed, true);
         assert.strictEqual(resets, before + 1);
         assert.deepStrictEqual(writes[writes.length - 1], ['MANUAL-MODE-DURATION', 30, { forceUpdate: true }]);
         assert.strictEqual(result.result.structuredContent.controlStatus.manualOverride.remainingSeconds, 30);
         before = writes.length;
         await call('set_mode_manual', Object.assign({}, args, { duration: 60 }));
         assert.strictEqual(writes.length, before, 'existing manual override unchanged');
         result = await call('release_manual_override', args);
         assert.strictEqual(result.result.structuredContent.completed, true);
         assert.strictEqual(result.result.structuredContent.controlStatus.mode, 'auto');
         assert.strictEqual(target.getProperty('HOLIDAY-MODE-ACTIVE'), true);
         result = await call('set_mode_manual', args);
         assert.strictEqual(result.result.structuredContent.completed, true, 'omitted duration survives JSON transport');
         assert.strictEqual(result.result.structuredContent.controlStatus.manualOverride.status, 'indefinite');
         await call('release_manual_override', args);
         assert.deepStrictEqual(Object.keys(peer.sources), []);
         assert.deepStrictEqual(Object.keys(peer.incompleteRequests), []);
         assert.deepStrictEqual(Object.keys(service.sessions), ['interactive']);
         console.log('[PASS] manual status/set/renew/release: ' + placement);
      }
      var args = { uName: target.uName, casa: 'host' };
      target.properties.MODE.valid = false;
      var result = await call('get_control_status', args);
      assert.strictEqual(result.result.structuredContent.modeValid, false);
      result = await call('set_mode_manual', args);
      assert(result.error);
      target.properties.MODE.valid = true;
      var mode = target.properties.MODE;
      delete target.properties.MODE;
      result = await call('get_control_status', args);
      assert.strictEqual(result.error.message, 'Target does not expose MODE');
      target.properties.MODE = mode;
      target.properties['MODE-EXPIRES-AT'].valid = false;
      await call('set_mode_manual', Object.assign({}, args, { duration: 30 }));
      result = await call('renew_manual_override', Object.assign({}, args, { duration: 30 }));
      assert.strictEqual(result.result.structuredContent.completed, false, 'unknown expiry cannot confirm renewal');
      assert.strictEqual(result.result.structuredContent.controlStatus.manualOverride.status, 'unknown');
      target.properties['MODE-EXPIRES-AT'].valid = true;
      await call('release_manual_override', args);
      applyWrites = false;
      result = await call('set_mode_manual', Object.assign({}, args, { duration: 30 }));
      assert.strictEqual(result.result.structuredContent.ok, true);
      assert.strictEqual(result.result.structuredContent.completed, false, 'accepted does not mean observed');
      applyWrites = true;
      result = await call('get_control_status', { uName: ':missing', casa: 'host' });
      assert(result.error);
      result = await call('get_control_status', { uName: target.uName, casa: 'unknown' });
      assert(result.error.message.includes('Hosting Casa not found'));
      peer.connected = false;
      result = await call('get_control_status', args);
      assert.strictEqual(result.error.message, 'Hosting Casa is disconnected');
      var before = writes.length;
      result = await call('set_mode_manual', args);
      assert.strictEqual(result.error.message, 'Hosting Casa is disconnected');
      assert.strictEqual(writes.length, before);
      assert.deepStrictEqual(Object.keys(peer.sources), []);
      assert.deepStrictEqual(Object.keys(service.sessions), ['interactive']);
      assert.strictEqual(service.sessions.interactive, interactive);
      console.log('[PASS] invalid/missing timing, bounded observation, errors, and no new mirrors/subscriptions');
   } finally {
      if (client) client.disconnect();
      io.close();
      server.close();
   }
})().catch(function(error) { console.error(error); process.exitCode = 1; });
