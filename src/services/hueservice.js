var util = require('util');
var Service = require('../service');
var Hue = require("node-hue-api");

function HueService(_config, _owner) {
   _config.queueQuant = 150;
   _config.deviceTypes = { "light": "hueservicelight", "lightgroup": "hueservicelightgroup" };

   Service.call(this, _config, _owner);

   this.auditCorrectPower = _config.auditCorrectPower === true;
   this.bridgesAvailable = [];
   this.linkId = _config.linkId;
   this.userId = _config.userId;
   this.username = _config.username;
   this.linkAddress = _config.linkAddress;
   this.updateFrequency = _config.hasOwnProperty("updateFrequency") ? _config.updateFrequency : 30;
}

util.inherits(HueService, Service);

// Called when current state required
HueService.prototype.export = function(_exportObj) {
   Service.prototype.export.call(this, _exportObj);
};

// Called when current state required
HueService.prototype.import = function(_importObj) {
   Service.prototype.import.call(this, _importObj);
};

HueService.prototype.coldStart = function() {
   this.start();
   Service.prototype.coldStart.call(this);
};

HueService.prototype.hotStart = function() {
   this.start();
   Service.prototype.hotStart.call(this);
};

HueService.prototype.start = function() {

   if (this.userId) {

      if (this.linkAddress) {
         this.connectToBridge();
      }
      else if (this.linkId) {

         this.findBridges((_err, _bridges) => {

            if (_err || (_bridges.length === 0)) {
               console.error(this.uName + ": Unable to find any bridges! Error="+_err);
               process.exit(1);
            }

            console.log("Hue Bridges Found: " + JSON.stringify(_bridges));
            var bridge = findBridge(_bridges, this.linkId);

            if (bridge && bridge.ipAddress) {
               this.linkAddress = bridge.ipAddress;
               this.connectToBridge();
            }
            else {
               console.error(this.uName + ": Bridge not found!");
               process.exit(1);
            }
         });
      }
   }
   else {
      console.error(this.uName + ": Configuration for hue service not complete");
   }
};

HueService.prototype.findBridges = function(_callback) {

   Hue.nupnpSearch( (_err, _bridgesFoundSearch1) => {
      var bridgesAvailable = [];

      if (!_err) {
         bridgesAvailable = _bridgesFoundSearch1;
      }

      try {
         Hue.upnpSearch(20000).then((_bridgesFoundSearch2) => {
            fixIds(_bridgesFoundSearch2);
            var availableLen = bridgesAvailable.length;
            var matchFound;

            for (var i = 0; i <_bridgesFoundSearch2.length; ++i) {
               matchFound = false;

               for (var j = 0; j < availableLen; ++j) {

                  if (bridgesAvailable[j].id === _bridgesFoundSearch2[i].id) {
                     matchFound = true;
                     break;
                  }
               }

               if (!matchFound) {
                  bridgesAvailable.push(_bridgesFoundSearch2[i]);
               }
            }

         _callback(null, bridgesAvailable);
         }).done();
      }
      catch(_error) {
         _callback(null, bridgesAvailable);
      }
   });
};

HueService.prototype.createUserOnBridge = function(_linkIpAddress, _callback) {
   var hue = new Hue.HueApi();

   hue.registerUser(_linkIpAddress, "Casa Home Automation")
    .then((_result) => {
       return _callback(null, _result);
    })
    .fail((_error) => {
       return _callback(_error);
    })
    .done();
};


HueService.prototype.connectToBridge = function() {
   this.hue = new Hue.HueApi(this.linkAddress, this.userId);
   this.ready = true;
   this.alignPropertyValue("hub-connected", true);
};

HueService.prototype.setLightState = function(_deviceId, _config, _callback) {
   var serviceNode = this.findOrCreateNode("light", _deviceId);
   serviceNode.setState(_config, _callback);
};

HueService.prototype.setLightGroupState = function(_groupId, _config, _callback) {
   var serviceNode = this.findOrCreateNode("lightgroup", _groupId);
   serviceNode.setState(_config, _callback);
};

HueService.prototype.turnLightOn = function(_deviceId, _callback) {
   var serviceNode = this.findOrCreateNode("light", _deviceId);
   serviceNode.setState({ power: true }, _callback);
};

HueService.prototype.turnLightOff = function(_deviceId, _callback) {
   var serviceNode = this.findOrCreateNode("light", _deviceId);
   serviceNode.setState({ power: false }, _callback);
};

HueService.prototype.setLightBrightness = function(_deviceId, _brightness, _callback) {
   var serviceNode = this.findOrCreateNode("light", _deviceId);
   serviceNode.setState({ brightness: _brightness }, _callback);
};

HueService.prototype.setLightHue = function(_deviceId, _hue, _callback) {
   var serviceNode = this.findOrCreateNode("light", _deviceId);
   serviceNode.setState({ hue: _hue }, _callback);
};

HueService.prototype.setLightSaturation = function(_deviceId, _saturation, _callback) {
   var serviceNode = this.findOrCreateNode("light", _deviceId);
   serviceNode.setState({ saturation: _saturation }, _callback);
};

HueService.prototype.setLightColourTemp = function(_deviceId, _colourTemp, _callback) {
   var serviceNode = this.findOrCreateNode("light", _deviceId);
   serviceNode.setState({ "colour-temp": _colourTemp }, _callback);
};

HueService.prototype.getLightState = function(_deviceId, _callback) {
   var serviceNode = this.findOrCreateNode("light", _deviceId);
   serviceNode.getState(_callback);
};

HueService.prototype.getLightGroups = function(_callback) {
  var transaction = { action: "getLightGroups", callback: _callback };
  this.queueTransaction(this, transaction);
};

HueService.prototype.convertProperties = function(_properties) {
   var config = {};

   for (var prop in _properties) {

      if (_properties.hasOwnProperty(prop)) {

         switch (prop) {
            case "power":
               config.on = _properties[prop];
               break;
            case "brightness":
               config.bri = Math.floor(parseFloat(_properties[prop] * 255 / 100));
               break;
            case "hue":
               config.hue = Math.floor(parseFloat(_properties[prop] * 65535 / 360));
               break;
            case "saturation":
               config.sat = Math.floor(parseFloat(_properties[prop] * 255 / 100));
               break;
            case "colour-temp":
               config.ct = _properties[prop];
               break;
         }
      }
   }

   return config;
};

// Override this to indicate if a transaction is ready to come off the queue
// @return true - transaction successfully processed
//         false - transaction has not been processed, please requeue if possible
HueService.prototype.transactionReadyForProcessing = function(_transaction) {
   return true;
};

HueService.prototype.processGetLightGroups = function(_transaction, _callback) {
   this.owner.hue.groups(_callback);
};


// Internal functions
function findBridge(_bridges, _id) {

   for (var i = 0; i < _bridges.length; ++i) {

      if (_bridges[i].id === _id) {
         return _bridges[i];
      }
   }

   return null;
};

function b(_bridges) {
   console.log(this.username+": Hue Bridges Found: " + JSON.stringify(_bridges));
   process.exit(1);
}

function fixIds(_bridges) {

   for (var i = 0; i < _bridges.length; ++i) {

      if (_bridges[i].id.substr(6,4) !== "fffe") {
         _bridges[i].id = _bridges[i].id.substr(0,6) + "fffe" + _bridges[i].id.substr(6);
      }
   }
};

HueService.prototype.auditReady = function() {
   return this.ready;
};

HueService.prototype.getAuditDevices = function() {
   return Object.keys(this.things).map(function(_name) { return this.things[_name]; }.bind(this));
};

HueService.prototype.readAuditDevice = function(_device, _callback, _request) {
   if (!this.ready) return _callback(new Error("Hue bridge is not ready"));
   if (_device.type === "hueservicelightgroup") {
      this.hue.getGroup(_device.id, function(_error, _group) {
         if (_error) return _callback(_error);
         if (_group.lights.length === 0) return _callback(new Error("Hue group has no member lights"));
         this.readAuditGroupMember({ lights: _group.lights, index: 0, observations: [],
            request: _request, callback: _callback });
      }.bind(this));
   }
   else {
      this.readAuditLight(_device.id, function(_error, _properties) {
         if (_error) return _callback(_error);
         _callback(null, [{ values: _properties }]);
      });
   }
};

// Read members sequentially, retaining queueQuant spacing without queueing inside
// the active transaction (which would deadlock waitForCompletion services).
HueService.prototype.readAuditGroupMember = function(_context) {
   if (_context.request.completed || this.auditRun !== _context.request.run) {
      return _context.callback(new Error("Hue group audit ended before all members were read"));
   }
   if (_context.index === _context.lights.length) return _context.callback(null, _context.observations);
   setTimeout(function() {
      if (_context.request.completed || this.auditRun !== _context.request.run) {
         return _context.callback(new Error("Hue group audit ended before all members were read"));
      }
      var member = _context.lights[_context.index++];
      this.readAuditLight(member, function(_error, _properties) {
         _context.observations.push({ member: member, values: _properties, error: _error });
         this.readAuditGroupMember(_context);
      }.bind(this));
   }.bind(this), this.queueQuant);
};

HueService.prototype.readAuditLight = function(_id, _callback) {
   this.hue.lightStatus(_id, function(_error, _light) {
      if (_error) return _callback(_error);
      if (!_light.state.reachable) return _callback(new Error("Hue light is unreachable"));
      var properties = {};
      var fields = { power: "on", brightness: "bri", hue: "hue", saturation: "sat", "colour-temp": "ct" };
      for (var property in fields) {
         // An off light can retain brightness/colour settings without displaying them.
         if ((property === "power" || _light.state.on) && _light.state.hasOwnProperty(fields[property])) {
            properties[property] = _light.state[fields[property]];
         }
      }
      _callback(null, properties);
   });
};

HueService.prototype.auditModelValue = function(_property, _model) {
   var properties = {};
   properties[_property] = _model;
   var converted = this.convertProperties(properties);
   return converted[Object.keys(converted)[0]];
};

module.exports = exports = HueService;
