var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var childProcess = require('child_process');
var Datastore = require('nedb');
var Db = require('../db');
var storage = require('nedb/lib/storage');
var DbService = require('../services/dbservice');
var CasaConsoleApi = require('../consoleapis/casaconsoleapi');
var GangConsoleApi = require('../consoleapis/gangconsoleapi');
var ConsoleCmd = require('../consolecmd');
function call(object, method, args) {
   return new Promise(function(resolve, reject) {
      object[method].apply(object, (args || []).concat(function(error, result) { error ? reject(error) : resolve(result); }));
   });
}
async function open(dir, name) {
   var db = new Db(name || 'test', dir, false);
   db.db = new Datastore({ filename: db.dbFullName });
   await call(db.db, 'loadDatabase');
   return db;
}
function docs(value) { return [{ _id: 'item', name: 'item', _collection: 'things', value: value }]; }
async function interrupted(dir, phase) {
   var child = childProcess.fork(__filename, ['child', dir, phase], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
   await new Promise(function(resolve, reject) {
      var timer = setTimeout(function() { child.kill('SIGKILL'); reject(new Error('child timeout')); }, 10000);
      child.once('error', reject);
      child.once('message', function(message) {
         assert.strictEqual(message, phase);
         child.kill('SIGKILL');
      });
      child.once('exit', function(code, signal) { clearTimeout(timer); signal === 'SIGKILL' ? resolve() : reject(new Error('unexpected child exit ' + code)); });
   });
}
(async function() {
   if (process.argv[2] === 'child') {
      var childDb = await open(process.argv[3]);
      var rename = fs.rename;
      fs.rename = function(from, to, cb) {
         if (to !== childDb.dbFullName) return rename(from, to, cb);
         if (process.argv[4] === 'before') return process.send('before');
         rename(from, to, function(error) { if (error) throw error; process.send('after'); });
      };
      await call(childDb, 'replaceFromDocs', [docs('new'), {}]);
      throw new Error('interruption hook missed');
   }
   var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'casa-db-replace-'));
   try {
      var db = await open(dir);
      await call(db, 'append', [docs('old')]);
      var revision = db.configurationRevision(await call(db, 'readAll'));
      var originalWrite = db.writeReplacementFile;
      var resume, entered;
      var paused = new Promise(function(resolve) { entered = resolve; });
      db.writeReplacementFile = function(file, content, cb) { this.writeReplacementFile = originalWrite; resume = () => originalWrite.call(this, file, content, cb); entered(); };
      var requested = docs('new');
      var replacing = call(db, 'replaceFromDocs', [requested, { expectedRevision: revision }]);
      await paused;
      for (var operation of [['replaceFromDocs', [docs('racer'), {}]], ['append', [docs('racer')]], ['update', [docs('racer')[0]]], ['remove', ['item']], ['readAll', []]]) {
         await assert.rejects(call(db, operation[0], operation[1]), /replacement in progress/);
      }
      var other = await open(dir, 'other');
      await call(other, 'append', [docs('parallel')]);
      resume();
      var result = await replacing;
      assert.deepStrictEqual(requested, docs("new"));
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(result.backup)).docs, docs('old'));
      assert.strictEqual(fs.statSync(result.backup).mode & 0o777, 0o600);
      assert.strictEqual(fs.statSync(db.dbFullName).mode & 0o777, 0o600);
      assert.deepStrictEqual(await call(db, 'readAll'), docs('new'));
      await assert.rejects(call(db, 'replaceFromDocs', [docs('stale'), { expectedRevision: revision }]), /Configuration changed/);
      // A write queued before replacement must complete before its revision check.
      var earlier = call(db, 'update', [docs('earlier')[0]]);
      var stale = call(db, 'replaceFromDocs', [docs('stale'), { expectedRevision: result.revision }]);
      await earlier;
      await assert.rejects(stale, /Configuration changed/);
      assert.deepStrictEqual(await call(db, 'readAll'), docs('earlier'));
      // Validation and pre-commit failures must retain the old file and model.
      await assert.rejects(call(db, 'replaceFromDocs', [[docs('a')[0], docs('b')[0]], {}]), /not committed/);
      for (var failAt of ['replacement-', 'backup-']) {
         db.writeReplacementFile = function(file, content, cb) {
            if (file.includes(failAt)) return cb(new Error('injected write failure'));
            originalWrite.call(this, file, content, cb);
         };
         await assert.rejects(call(db, 'replaceFromDocs', [docs('failed'), {}]), /not committed/);
         assert.deepStrictEqual(await call(db, 'readAll'), docs('earlier'));
      }
      db.writeReplacementFile = originalWrite;
      var rename = fs.rename;
      fs.rename = function(from, to, cb) { to === db.dbFullName ? cb(new Error('injected rename failure')) : rename(from, to, cb); };
      try { await assert.rejects(call(db, 'replaceFromDocs', [docs('failed'), {}]), /not committed/); }
      finally { fs.rename = rename; }
      var flush = storage.flushToStorage;
      // Identify publication through the live in-memory store.
      storage.flushToStorage = function(file, cb) {
         if (file.isDir && db.db.getAllData()[0].value === 'committed') return cb(new Error('injected post-rename flush failure'));
         flush(file, cb);
      };
      try { await assert.rejects(call(db, 'replaceFromDocs', [docs('committed'), {}]), function(error) { return error.committed === true; }); }
      finally { storage.flushToStorage = flush; }
      assert.deepStrictEqual(await call(db, 'readAll'), docs('committed'));
      await call(db, 'update', [docs('subsequent')[0]]);
      assert.deepStrictEqual(await call(await open(dir), 'readAll'), docs('subsequent'));
      await interrupted(dir, 'before');
      assert.deepStrictEqual(await call(await open(dir), 'readAll'), docs('subsequent'));
      await interrupted(dir, 'after');
      db = await open(dir);
      assert.deepStrictEqual(await call(db, 'readAll'), docs('new'));
      // Real service/Console API paths share the same wrapper and protection.
      var gang = { name: 'gang', dbs: { test: db }, configPath: () => dir, getDb: function(name) { return this.dbs[name]; } };
      var service = Object.create(DbService.prototype); service.gang = gang;
      for (var Api of [CasaConsoleApi, GangConsoleApi]) {
         var api = Object.create(Api.prototype); api.dbService = service; api.gang = gang;
         api.ensureDbServiceAvailable = () => true;
         await call(api, 'replaceDb', [{}, [{ dbName: 'test', docs: docs('console') }]]);
         assert.strictEqual(gang.getDb('test'), db);
         await assert.rejects(call(api, 'replaceDb', [{}, [{ dbName: 'test', docs: docs('stale'), expectedRevision: 'stale' }]]), /Configuration changed/);
         gang.dbs.other = other;
         await assert.rejects(call(api, 'replaceDbs', [{}, [[
            { dbName: 'test', docs: docs('first-committed') },
            { dbName: 'other', docs: docs('second'), expectedRevision: 'stale' }
         ]]]), /Configuration changed/);
         assert.deepStrictEqual(await call(db, 'readAll'), docs('first-committed'));
         assert.deepStrictEqual(await call(other, 'readAll'), docs('parallel'));
         var order = [];
         api.replaceDb = function(session, payload, cb) { order.push(payload[0]); setImmediate(function() { cb(payload[0] === 2 ? new Error('second failed') : null, true); }); };
         await assert.rejects(call(api, 'replaceDbs', [{}, [[1, 2]]]), /second failed/);
         assert.deepStrictEqual(order, [1, 2]);
      }
      var cmd = Object.create(ConsoleCmd.prototype); cmd.gang = gang; cmd.dbService = service;
      assert.strictEqual(await call(cmd, 'writeSyncedDb', ['test', docs('sync')]), db);
      assert.deepStrictEqual(await call(db, 'readAll'), docs('sync'));
      // Peer downloads reuse the authoritative wrapper rather than unlinking it.
      service.getPeerDb = function(name, address, port, cb) { cb(null, docs('peer')); };
      var downloadDir = fs.mkdtempSync(path.join(dir, 'download-'));
      await new Promise(function(resolve, reject) {
         service.getAndWritePeerDb('download', 'unused', 0, downloadDir, function(error, result) {
            if (error) return reject(error);
            assert.strictEqual(result, true); resolve();
         });
      });
      assert.deepStrictEqual(await call(await open(downloadDir, 'download'), 'readAll'), docs('peer'));
      await call(db.db, 'ensureIndex', [{ fieldName: 'value', unique: true }]);
      await call(db, 'replaceFromDocs', [docs('indexed'), {}]);
      assert.strictEqual(db.db.indexes.value.unique, true);
      await assert.rejects(call(db, 'append', [{ _id: 'duplicate', _collection: 'things', value: 'indexed' }]), /unique/);
      assert.strictEqual((await open(dir)).db.indexes.value.unique, true);
      await call(db, 'replaceFromDocs', [[], {}]);
      assert.deepStrictEqual(await call(await open(dir), 'readAll'), []);
      process.stdout.write('[PASS] atomic replacement, process interruption, concurrent writes, revision conflicts, backup, failure boundaries, console paths and sequential pairs\n');
   } finally { fs.rmSync(dir, { recursive: true, force: true }); }
})().catch(function(error) { console.error(error); process.exitCode = 1; });
