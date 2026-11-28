var assert = require('assert');
var McpService = require('../services/mcpservice');
var NamedObject = require('../namedobject');
function makeNode(name, value) {
   var node = Object.create(NamedObject.prototype);
   node.uName = name; node.myNamedObjects = {};
   node.export = function(out) { out.uName = this.uName; out.value = value; };
   return node;
}
var root = makeNode(':', 'root');
var child = makeNode(':room', 'quotes " and \\ and newline\n and Unicode 🌲');
child.myNamedObjects.lamp = makeNode(':room:lamp', { power: true, valid: true });
root.myNamedObjects.room = child;
root.myNamedObjects.large = makeNode(':large', '"\\\n🌲'.repeat(60000));
var service = Object.create(McpService.prototype);
service.gang = { findNamedObject: function(name) { return name === ':' ? root : name === ':room' ? child : null; } };
var catalogue;
service.handleJsonRpc({ id: 1, method: 'tools/list' }, { headers: { 'mcp-protocol-version': '2025-06-18' } }, {
   status: function() { return this; }, set: function() {}, json: function(body) { catalogue = body.result.tools; }
});
assert.deepStrictEqual(catalogue.find(function(tool) { return tool.name === 'casa.get_named_object_tree'; }).inputSchema,
   { type: 'object', properties: { uName: { type: 'string' }, view: { type: 'string', enum: ['full', 'compact'], default: 'full' } } });
function call(args) {
   var response;
   service.handleToolCall(7, { name: 'casa.get_named_object_tree', arguments: args }, {
      status: function() { return this; }, json: function(value) { response = value; }
   });
   return JSON.parse(JSON.stringify(response));
}
function size(value) { return Buffer.byteLength(JSON.stringify(value), 'utf8'); }
[undefined, {}, {view: 'full'}, {uName: ':'}, {uName: ':room'}].forEach(function(args) {
   var expected = {};
   (args && args.uName === ':room' ? child : root).exportTree(expected);
   var response = call(args);
   assert.deepStrictEqual(response.result.structuredContent, expected);
   assert.strictEqual(response.result.isError, false);
   assert(response.result.content[0].text.includes('structuredContent'));
   assert(response.result.content[0].text.length < 150);
   assert(size(response) < size(expected) + 250, 'only one full tree plus small envelope');

});
assert.strictEqual(call({uName: ':missing'}).error.code, -32000);
var result = call({}).result;
var previous = {jsonrpc:'2.0',id:7,result:{content:[{type:'text',text:JSON.stringify(result.structuredContent)}],structuredContent:result.structuredContent,isError:false}};
assert(size(call({})) < size(previous) * 0.5);
console.log('[PASS] Full/scoped/no-argument trees, nested completeness, Unicode, single-copy response, errors and byte bounds');
console.log(JSON.stringify({fixturePreviousBytes:size(previous),fixtureNewBytes:size(call({}))}));
