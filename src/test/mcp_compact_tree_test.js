var assert = require('assert');
var NamedObject = require('../namedobject');
var McpService = require('../services/mcpservice');
var objects = {};
function node(address, kind, parent, fields) {
   var object = Object.create(NamedObject.prototype);
   Object.assign(object, { uName: address, name: address.split(':').pop(), type: kind, myNamedObjects: {}, eventQueue: [], owner: parent }, fields);
   object.superType = function() { return kind; };
   object.export = function(out) {
      NamedObject.prototype.export.call(this, out);
      Object.assign(out, { config: { privateFixture: 'x'.repeat(500) }, priority: 5, rawPropertyValue: 'raw', controller: ':internal' });
      if (kind === 'property') Object.assign(out, { value: { nested: ['🌲', 50] }, valueType: 'object', valid: false, cold: true, writable: false });
   };
   objects[address] = object;
   if (parent) parent.myNamedObjects[object.name] = object;
   return object;
}
var root = node(':', 'gang');
var room = node(':room', 'thing', root, { local: true, displayName: 'Room' });
var lamp = node(':room:lamp', 'thing', room, { local: true });
var prop = node(':room:lamp:MODE', 'property', lamp);
node(':room:lamp:MODE:manual', 'state', prop);
node(':room:lamp:MODE:listener', 'sourcelistener', prop);
node(':room:lamp:changed', 'event', lamp);
var peer = node(':remote', 'peersource', root, { fromPeer: true });
node(':remote:power', 'property', peer);
node(':db', 'db', root);
var service = node(':service', 'service', root);
node(':service:internal', 'thing', service);
node(':user', 'user', root);
var grouping = node(':group', 'namedobject', root);
node(':group:child', 'thing', grouping);
var mcp = Object.create(McpService.prototype);
mcp.gang = { findNamedObject: function(address) { return objects[address]; } };
function call(args) {
   var body;
   mcp.handleToolCall(1, { name: 'casa.get_named_object_tree', arguments: args }, {
      status: function() { return this; }, json: function(value) { body = JSON.parse(JSON.stringify(value)); }
   });
   return body;
}
var full = call({}).result.structuredContent;
var expected = {}; root.exportTree(expected);
assert.deepStrictEqual(full, expected);
var compact = call({view:'compact'}).result.structuredContent;
assert.deepStrictEqual(Object.keys(compact.myNamedObjects), ['room','remote','group']);
var projectedLamp = compact.myNamedObjects.room.myNamedObjects.lamp;
assert.deepStrictEqual(Object.keys(projectedLamp.myNamedObjects), ['MODE','changed']);
assert.deepStrictEqual(projectedLamp.myNamedObjects.MODE.myNamedObjects, {});
assert.deepStrictEqual(projectedLamp.myNamedObjects.MODE.value, {nested:['🌲',50]});
assert.strictEqual(projectedLamp.myNamedObjects.MODE.valid, false);
assert.strictEqual(projectedLamp.myNamedObjects.MODE.cold, true);
assert.strictEqual(projectedLamp.myNamedObjects.MODE.writable, false);
assert.strictEqual(compact.myNamedObjects.room.displayName, 'Room');
assert(compact.myNamedObjects.remote.myNamedObjects.power);
assert.deepStrictEqual(call({uName:':room:lamp',view:'compact'}).result.structuredContent, projectedLamp);
assert.strictEqual(call({uName:':service',view:'compact'}).error.code, -32602);
assert.strictEqual(call({view:'invalid'}).error.code, -32602);
assert.strictEqual(call({uName:':missing',view:'compact'}).error.code, -32000);
assert(!JSON.stringify(compact).includes('privateFixture'));
assert(!JSON.stringify(compact).includes('rawPropertyValue'));
assert(!JSON.stringify(compact).includes('controller'));
assert.deepStrictEqual(call({view:'full'}).result.structuredContent, full, 'compact processing does not mutate runtime or future full exports');
var bytes = function(value) { return Buffer.byteLength(JSON.stringify(value), 'utf8'); };
assert(bytes(compact) < bytes(full) / 2);
console.log('[PASS] Compact filter/projection, local and peer members, nested values/validity, root/scoped queries, errors, and unchanged full export');
console.log(JSON.stringify({fullBytes:bytes(full),compactBytes:bytes(compact)}));

for (var args of [{view:'compact'}, {uName:':room:lamp',view:'compact'}]) {
   var response = call(args), limit = bytes(response);
   assert.deepStrictEqual(call(Object.assign({}, args, {maxBytes:limit})), response);
   var rejected = call(Object.assign({}, args, {maxBytes:limit-1}));
   assert.strictEqual(rejected.error.code, -32000);
   assert.strictEqual(rejected.result, undefined);
   assert.deepStrictEqual(call(args), response);
}
console.log('[PASS] Compact maxBytes preserves complete root/scoped output or returns an explicit error');
