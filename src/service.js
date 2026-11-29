var util = require('./util');
var Thing = require('./thing');

function Service(_config, _owner) {

   if (!_config.hasOwnProperty("local")) {
      _config.local = true;
   }

   if (!_config.hasOwnProperty("propagateToChildren")) {
      _config.propagateToChildren = false;
   }

   if (!_config.hasOwnProperty("ignoreChildren")) {
      _config.ignoreChildren = true;
   }

   Thing.call(this, _config, _owner);

   this.optimiseTransactions = _config.hasOwnProperty("optimiseTransactions") ? _config.optimiseTransactions : true;
   this.queueQuant = _config.hasOwnProperty("queueQuant") ? _config.queueQuant : 100;
   this.waitForCompletion = _config.hasOwnProperty("waitForCompletion") ? _config.waitForCompletion : false;
   this.processingTransaction = null;
   this.lastTransactionDispatch = null;
   this.queueRetryLimit = _config.hasOwnProperty("queueRetryLimit") ? _config.queueRetryLimit : 5;
   this.localThings = _config.hasOwnProperty("localThings") ? _config.localThings : true;
   this.auditInterval = _config.hasOwnProperty("auditInterval") ? _config.auditInterval : 30 * 60 * 1000;
   this.auditReadTimeout = _config.hasOwnProperty("auditReadTimeout") ? _config.auditReadTimeout : 10000;
   this.auditRevision = 0;
   this.auditRun = null;
   this.transactions = {};
   this.queue = [];
   this.queueTimer = null;
   this.deviceTypes = util.copy(_config.deviceTypes);
   this.supportsAuditPowerCorrection = false;
   this.auditStarted = false;

   this.ensurePropertyExists("AUDIT-ENABLED", "property",
                             { valueType: "boolean", writable: true,
                               initialValue: _config.hasOwnProperty("auditEnabled") ? _config.auditEnabled : true, propagation: "private" }, _config);

   this.ensurePropertyExists("AUDIT-CORRECTION-ENABLED", "property",
                             { valueType: "boolean", writable: true, initialValue: _config.auditCorrectPower === true, propagation: "private" }, _config);
}

util.inherits(Service, Thing);

Service.prototype.propertyAboutToChange = function(_propName, _propValue, _data) {
   Thing.prototype.propertyAboutToChange.call(this, _propName, _propValue, _data);

   if ((_propName === "AUDIT-ENABLED" || _propName === "AUDIT-CORRECTION-ENABLED") && this.getProperty(_propName) !== _propValue) {
      ++this.auditRevision;

      if (_propName === "AUDIT-ENABLED") {
         this.stopAudit();

         // The property is committed after this hook; the timer sees the new value.
         if (_propValue && this.auditStarted) {
            this.scheduleAudit(this.queueQuant);
         }
      }
   }
};

// Used to classify the type and understand where to load the javascript module
Service.prototype.superType = function(_type) {
   return "service";
};

// Called when system state is required
Service.prototype.export = function(_exportObj) {
   Thing.prototype.export.call(this, _exportObj);
};

// Called before hotStart to restore system state
Service.prototype.import = function(_importObj) {
   Thing.prototype.import.call(this, _importObj);
};

Service.prototype.coldStart = function() {
   Thing.prototype.coldStart.call(this);
   this.auditStarted = true;
   this.startAudit();
};

Service.prototype.hotStart = function() {
   Thing.prototype.hotStart.call(this);
   this.auditStarted = true;
   this.startAudit();
};

// Override this to run soemthing just before process shutdown
Service.prototype.goingDown = function(_err) {
   this.auditStarted = false;
   this.stopAudit();
};

// Create a service node, if needed
Service.prototype.interestInNewChild = function(_uName) {
   var splitUName = _uName.split(":");

   if (splitUName.length <= 1) {
      return;
   }

   var objName = splitUName[splitUName.length - 1];
   var splitName = objName.split("-");

   if (splitName.length <= 1) {
      return;
   }

   var type = splitName[0];
   var id = splitName[1];

   if (this.deviceTypes && this.deviceTypes.hasOwnProperty(type)) {

      if (!this.myNamedObjects.hasOwnProperty(objName)) {
         var serviceNode = this.createNode({ id: id, type: this.deviceTypes[type], name: objName });
         serviceNode.coldStart();
      }
   }
};

Service.prototype.createNode = function(_config, _loadPath) {
   var type = _config.type;
   _config.propagateToParent = (_config.hasOwnProperty('propagateToParent')) ? _config.propagateToParent : false;
   _config.local = (_config.hasOwnProperty("local")) ? _config.local : this.localThings;

   var loadPath = _loadPath ? _loadPath : "services/nodes";
   var ServiceOwnedNode = require("./" + loadPath + "/"+type);
   var thing = new ServiceOwnedNode(_config, this);
   return thing;
};

Service.prototype.findOrCreateNode = function(_type, _id) {

   let config = { name: _type + "-" + _id, type: this.deviceTypes[_type]};

   if (this.myNamedObjects.hasOwnProperty(config.name)) {
      return this.myNamedObjects[config.name];
   }
   else {
      return this.createNode(config);
   }
};

Service.prototype.notifyChange = function(_serviceNode, _propName, _propValue, _data, _subscriber) {
   ++this.auditRevision;

   if (this.optimiseTransactions && _data.hasOwnProperty("transaction") && this.transactions.hasOwnProperty(_serviceNode.name + "-" + _data.transaction + "-" + "propertyChanged")) {
      this.transactions[_serviceNode.name + "-" + _data.transaction + "-" + "propertyChanged"].properties[_propName] = _propValue;

      for (var arg in _data) {
         this.transactions[_serviceNode.name + "-" + _data.transaction + "-" + "propertyChanged"].propData[arg] = _data[arg];
      }
   }
   else {
      var transactionObj = { "action": "propertyChanged", events: {}, properties: {}, coldStart: _data.hasOwnProperty("coldStart") && _data.coldStart, subscriber: _subscriber };
      transactionObj.properties[_propName] = _propValue;
      transactionObj.propData = util.copy(_data);

      if (_data.hasOwnProperty("transaction")) {
         transactionObj.transaction = _serviceNode.name + "-" + _data.transaction + "-" + "propertyChanged";
      }

      this.queueTransaction(_serviceNode, transactionObj);
   }
};

Service.prototype.notifyEvent = function(_serviceNode, _eventName, _data, _subscriber) {
   ++this.auditRevision;

   if (this.optimiseTransactions && _data.hasOwnProperty("transaction") && this.transactions.hasOwnProperty(_serviceNode.name + "-" + _data.transaction + "-" + "eventRaised")) {
      this.transactions[_serviceNode.name + "-" + _data.transaction + "-" + "eventRaised"].events[_eventName] = true;

      for (var arg in _data) {
         this.transactions[_serviceNode.name + "-" + _data.transaction + "-" + "eventRaised"].eventData[arg] = _data[arg];
      }
   }
   else {
      var transactionObj = { "action": "eventRaised", events: {}, properties: {}, coldStart: _data.hasOwnProperty("coldStart") && _data.coldStart, subscriber: _subscriber };
      transactionObj.events[_eventName] = (_data.hasOwnProperty("value") && _data.value !== undefined) ? _data.value : true;
      transactionObj.eventData = util.copy(_data);

      if (_data.hasOwnProperty("transaction")) {
         transactionObj.transaction = _serviceNode.name + "-" + _data.transaction + "-" + "eventRaised";
      }

      this.queueTransaction(_serviceNode, transactionObj);
   }

};

Service.prototype.queueTransaction = function(_serviceNode, _transactionObj) {
   if (_transactionObj.action !== "auditRead" && _transactionObj.action !== "auditCorrect") ++this.auditRevision;
   _transactionObj.queued = _transactionObj.hasOwnProperty("queued") ? _transactionObj.queued + 1 : 1;

   if (_transactionObj.queued > this.queueRetryLimit) {
      console.error(this.uName + ": Unable to queue transaction as it has been requeued too many times");
      return false;
   }

   _transactionObj.serviceNode = _serviceNode;

   if (_transactionObj.hasOwnProperty("transaction")) {
      this.transactions[_transactionObj.transaction] = _transactionObj;
   }

   if (!_transactionObj.hasOwnProperty("callback")) {
      _transactionObj.callback = function(_err, _res) {

         if (_err) {
            console.error(this.uName + ": Unable to process transaction. Error=" + _err);
         }
      }.bind(this);
   }

   this.queue.push(_transactionObj);
   this.pokeQueue();
   return true;
};

Service.prototype.pokeQueue = function() {

   if (!this.queueTimer && this.queue.length > 0 && !(this.waitForCompletion && this.processingTransaction)) {

      var delay = this.queueQuant;
      if (this.waitForCompletion && this.lastTransactionDispatch !== null) {
         delay = Math.max(0, this.queueQuant - (Date.now() - this.lastTransactionDispatch));
      }

      this.queueTimer = util.setTimeout( () => {

         if (this.queue.length > 0) {
            var transactionObj = this.queue.shift();
            
            if (transactionObj.hasOwnProperty("transaction")) {
               delete this.transactions[transactionObj.transaction];
            }

            if (transactionObj.serviceNode.transactionReadyForProcessing(transactionObj)) {
               console.log(this.uName + ": Dispatching transaction for processing, " + util.inspect(transactionObj.properties));

               if (this.waitForCompletion) {
                  this.processingTransaction = transactionObj;
               }

               setTimeout( (_transactionObj) => {
                  this.lastTransactionDispatch = Date.now();
                  var callback = this.waitForCompletion ? this.completeTransaction.bind(this, _transactionObj) : _transactionObj.callback;
                  if (_transactionObj.action !== "auditRead" && _transactionObj.action !== "auditCorrect") {
                     ++this.auditRevision;
                     callback = this.finishAuditTrackedTransaction.bind(this, callback);
                  }
                  Object.getPrototypeOf(_transactionObj.serviceNode)["process" + _transactionObj.action[0].toUpperCase() + _transactionObj.action.slice(1)].call(_transactionObj.serviceNode, _transactionObj, callback);
               }, 0, transactionObj);

               this.queueTimer = null;
               this.pokeQueue();
            }
            else {
               // Keep readiness retries paced even after a previous dispatch.
               this.lastTransactionDispatch = Date.now();
               this.queueTimer = null;
               this.queueTransaction(transactionObj.serviceNode, transactionObj);
            }
         }
      }, delay);
   }
};

// Only the active transaction can release the completion gate. Late duplicate
// callbacks must not release a subsequent transaction or notify its caller twice.
Service.prototype.completeTransaction = function(_transaction) {
   if (this.processingTransaction !== _transaction) {
      return;
   }

   try {
      _transaction.callback.apply(null, Array.prototype.slice.call(arguments, 1));
   }
   finally {
      this.processingTransaction = null;
      this.pokeQueue();
   }
};

// A normal operation finishing during a read also makes that comparison stale.
Service.prototype.finishAuditTrackedTransaction = function(_callback) {
   ++this.auditRevision;
   _callback.apply(null, Array.prototype.slice.call(arguments, 1));
};

// Audit observations never enter the property alignment or device write paths.
Service.prototype.startAudit = function() {
   this.stopAudit();
   if (this.getProperty("AUDIT-ENABLED")) this.scheduleAudit(this.queueQuant);
};

Service.prototype.stopAudit = function() {
   clearTimeout(this.auditTimer);
   clearTimeout(this.auditReadTimer);
   this.auditTimer = null;
   this.auditRun = null;
};

Service.prototype.scheduleAudit = function(_delay) {
   this.auditTimer = setTimeout(function() {
      this.auditTimer = null;
      if (!this.getProperty("AUDIT-ENABLED")) return;
      if (!this.auditReady()) {
         this.scheduleAudit(1000);
         return;
      }
      this.audit(function() {
         if (this.getProperty("AUDIT-ENABLED")) this.scheduleAudit(this.auditInterval);
      }.bind(this));
   }.bind(this), _delay);
   this.auditTimer.unref();
};

Service.prototype.auditReady = function() {
   return true;
};

// Derived services return their existing mapped service nodes, not a new registry.
Service.prototype.getAuditDevices = function() {
   return [];
};

Service.prototype.readAuditDevice = function(_device, _callback) {
   _callback(new Error("Device readback is not supported"));
};

Service.prototype.auditModelValue = function(_property, _model) {
   return _model;
};

Service.prototype.audit = function(_callback) {
   if (!this.getProperty("AUDIT-ENABLED")) {
      if (_callback) _callback(new Error("Service audit is disabled"));
      return false;
   }
   if (this.auditRun) {
      if (_callback) _callback(new Error("Service audit already running"));
      return false;
   }

   var devices = this.getAuditDevices();
   var run = { startedAt: Date.now(), devices: devices, index: 0, results: [], callback: _callback };
   this.auditRun = run;
   if (devices.length === 0) {
      run.results.push({ service: this.uName, status: "unverified", reason: "No supported mapped devices" });
   }
   this.auditNextDevice(run);
   return true;
};

Service.prototype.auditNextDevice = function(_run) {
   if (this.auditRun !== _run) return;
   if (_run.index === _run.devices.length) {
      this.lastAudit = { startedAt: _run.startedAt, completedAt: Date.now(), results: _run.results };
      this.auditRun = null;
      console.info(this.uName + ": Service audit " + JSON.stringify(this.lastAudit));
      if (_run.callback) _run.callback(null, this.lastAudit);
      return;
   }

   var device = _run.devices[_run.index++];
   var model = {};
   // Subscription mappings include pre-existing properties such as plug power.
   for (var subscriber in device.subscribers) {
      for (var property in device.subscribers[subscriber].properties) {
         var prop = device.properties[property];
         model[property] = { property: prop, value: device.getProperty(property), valid: prop.valid, cold: prop.cold };
      }
   }
   if (Object.keys(model).length === 0) {
      _run.results.push({ service: this.uName, device: device.uName, status: "unverified", reason: "No mapped properties" });
      this.auditNextDevice(_run);
      return;
   }
   var request = { run: _run, device: device, model: model, revision: this.auditRevision, completed: false };
   this.auditReadTimer = setTimeout(this.completeAuditRead.bind(this, request, new Error("Device read timed out")), this.auditReadTimeout);
   this.auditReadTimer.unref();
   this.queueTransaction(this, { action: "auditRead", auditRequest: request,
      callback: this.completeAuditRead.bind(this, request) });
};

Service.prototype.transactionReadyForProcessing = function(_transaction) {
   return true;
};

Service.prototype.processAuditRead = function(_transaction, _callback) {
   var request = _transaction.auditRequest;
   if (request.completed || this.auditRun !== request.run) return _callback(null, {});
   // Keep observations separate from ordinary model alignment.
   try {
      this.readAuditDevice(request.device, _callback, request);
   }
   catch (_error) {
      _callback(_error);
   }
};

Service.prototype.completeAuditRead = function(_request, _error, _reported) {
   if (_request.completed || this.auditRun !== _request.run) return;
   _request.completed = true;
   clearTimeout(this.auditReadTimer);
   var observations = _error ? [{ error: _error }] : _reported;
   _request.observations = observations;
   for (var i = 0; i < observations.length; ++i) {
      this.recordAuditObservation(_request, observations[i]);
   }
   this.finishAuditDevice(_request);
};

// A read may contain several observations, for example the lights in a Hue group.
Service.prototype.recordAuditObservation = function(_request, _observation) {
   var device = _request.device;
   for (var property in _request.model) {
      var model = _request.model[property];
      var current = device.properties[property];
      var result = { service: this.uName, device: device.uName, property: property,
         modelValue: model.value, status: "unverified" };
      if (_observation.member !== undefined) result.member = _observation.member;
      if (_observation.error) result.reason = _observation.error.message || String(_observation.error);
      else if (this.auditRevision !== _request.revision || this.things[device.name] !== device ||
               device.bowing || current !== model.property ||
               device.getProperty(property) !== model.value) result.reason = "Model or device changed during read";
      else if (!model.valid || model.cold || !current.valid || current.cold) result.reason = "Model value is not ready";
      else if (!_observation.values.hasOwnProperty(property)) result.reason = "No fresh comparable device value";
      else {
         result.reportedValue = _observation.values[property];
         result.comparisonValue = this.auditModelValue(property, model.value);
         result.status = result.comparisonValue === _observation.values[property] ? "matched" : "different";
      }
      _request.run.results.push(result);
   }
};

// Corrections use the configured queue mode; normal interval-paced control stays asynchronous.
Service.prototype.finishAuditDevice = function(_request) {
   var results = _request.run.results.filter(function(_result) {
      return _result.device === _request.device.uName && _result.property === "power" && _result.status === "different";
   });
   if (!this.supportsAuditPowerCorrection || !this.getProperty("AUDIT-CORRECTION-ENABLED") || !results.length) return this.auditNextDevice(_request.run);
   _request.correctionResults = results;
   this.auditReadTimer = setTimeout(this.completeAuditCorrection.bind(this, _request,
      new Error("Power correction timed out; outcome unknown")), this.auditReadTimeout);
   this.auditReadTimer.unref();
   this.queueTransaction(this, { action: "auditCorrect", auditRequest: _request,
      callback: this.completeAuditCorrection.bind(this, _request) });
};

Service.prototype.powerCorrectionIsCurrent = function(_request) {
   var device = _request.device;
   var power = device.properties.power;
   var writeMapped = Object.keys(device.subscribers).some(function(_name) {
      return device.subscribers[_name].sync.endsWith("write") &&
         device.subscribers[_name].properties.hasOwnProperty("power");
   });
   return this.supportsAuditPowerCorrection && this.getProperty("AUDIT-ENABLED") &&
      this.getProperty("AUDIT-CORRECTION-ENABLED") && writeMapped &&
      this.auditRun === _request.run && !_request.correctionFinished &&
      this.things[device.name] === device && !device.bowing &&
      this.auditRevision === _request.revision && power === _request.model.power.property &&
      power.valid && !power.cold && power.writable &&
      device.getProperty("power") === _request.model.power.value;
};

Service.prototype.processAuditCorrect = function(_transaction, _callback) {
   var request = _transaction.auditRequest;
   if (!this.powerCorrectionIsCurrent(request)) return _callback(null, "superseded");
   var value = request.device.getProperty("power");
   request.device.processSetState({ properties: { power: value } }, function(_error) {
      if (_error) return _callback(_error);
      if (!this.powerCorrectionIsCurrent(request)) return _callback(null, "superseded");
      request.verification = { run: request.run, completed: false };
      this.readAuditDevice(request.device, function(_readError, _observations) {
         if (_readError) return _callback(_readError);
         if (!this.powerCorrectionIsCurrent(request)) return _callback(null, "superseded");
         var members = function(_items) { return _items.map(function(_item) { return _item.member; }).sort(); };
         if (JSON.stringify(members(request.observations)) !== JSON.stringify(members(_observations))) {
            return _callback(new Error("Device membership changed during correction"));
         }
         if (_observations.some(function(_item) { return _item.error || !_item.values.hasOwnProperty("power"); })) {
            return _callback(new Error("Power readback is incomplete or unavailable"));
         }
         _callback(null, _observations.every(function(_item) { return _item.values.power === value; }) ? "verified" : "different");
      }.bind(this), request.verification);
   }.bind(this));
};

Service.prototype.completeAuditCorrection = function(_request, _error, _status) {
   if (_request.correctionFinished || this.auditRun !== _request.run) return;
   _request.correctionFinished = true;
   clearTimeout(this.auditReadTimer);
   if (_request.verification) _request.verification.completed = true;
   _request.correctionResults.forEach(function(_result) {
      _result.correction = _error ? "unverified" : _status;
      if (_error) _result.correctionReason = _error.message || String(_error);
   });
   this.auditNextDevice(_request.run);
};

module.exports = exports = Service;
