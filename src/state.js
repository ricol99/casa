var util = require('util');
var NamedObject = require('./namedobject');
var SourceListener = require('./sourcelistener');

function State(_config, _owner) {
   NamedObject.call(this, { name: _config.name, type: "state" }, _owner);

   this._id = this.uName;
   this.sourceMap = {};
   this.activeGuardedSources = [];
   this.activeGuardedActions = [];
   this.actionTimeouts = [];
   this.delayedActionGuards = {};

   if (_config.hasOwnProperty("regEx")) {
      this.regEx = new RegExp(_config.regEx);
   }

   this.priorityDefined = _config.hasOwnProperty('priority') || _owner.priorityDefined;
   this.priority = (_config.hasOwnProperty('priority')) ? _config.priority : _owner.priority;

   if (_config.hasOwnProperty("guard")) {
      _config.guards = [ _config.guard ];
   }

   if (_config.hasOwnProperty("guards")) {
      this.guards = util.copy(_config.guards, true);
   }

   if (_config.hasOwnProperty("source")) {
      _config.sources = [ _config.source ];
   }

   if (_config.hasOwnProperty("sources")) {
      this.sources = util.copy(_config.sources, true);

      for (var k = 0; k < this.sources.length; ++k) {

         if (this.sources[k].hasOwnProperty('guard')) {
            this.sources[k].guards = [ this.sources[k].guard ];
         }

         if (this.sources[k].hasOwnProperty('action')) {
            this.sources[k].actions = [ this.sources[k].action ];
         }

         util.ensureExists(this.sources[k], "count", false);

         if (this.sources[k].count) {
            this.sources[k].counter = { count: 0 };
         }
      }
   }

   if (_config.hasOwnProperty("action")) {
      _config.actions = [ _config.action ];
   }

   if (_config.hasOwnProperty("actions")) {
      this.actions = util.copy(_config.actions, true);

      for (var l = 0; l < this.actions.length; ++l) {

         if (this.actions[l].hasOwnProperty('guard')) {
            this.actions[l].guards = [ this.actions[l].guard ];
         }
      }
   }

   if (_config.hasOwnProperty("actionHandler")) {
      this.actionHandler = _config.actionHandler;
   }

   if (_config.hasOwnProperty("schedule")) {
      _config.schedules = [ _config.schedule ];
   }

   if (_config.hasOwnProperty("schedules")) {
      this.schedules = util.copy(_config.schedules, true);

      for (var x = 0; x < this.schedules.length; ++x) {

         if (this.schedules[x].hasOwnProperty('guard')) {
            this.schedules[x].guards = [ this.schedules[x].guard ];
         }
      }
   }

   if (_config.hasOwnProperty("timeout")) {
      this.timeout = util.copy(_config.timeout, true);
      this.timeout.inheritsFrom = {};

      if (_config.timeout.hasOwnProperty('from')) {
   
         for (var z = 0; z < _config.timeout.from.length; ++z) {
            this.timeout.inheritsFrom[_config.timeout.from[z]] = true;
         }
      }
      else if (this.timeout.hasOwnProperty("source")) {
         util.ensureExists(this.timeout.source, "uName", this.owner.owner.uName);
         this.timeout.source.sourceListener = this.owner.fetchOrCreateSourceListener(this.timeout.source);
      }

      if (_config.timeout.hasOwnProperty('action')) {
         this.timeout.actions = [ util.copy(_config.timeout.action, true) ];
      }
      else if (_config.timeout.hasOwnProperty("actions")) {
         this.timeout.actions = util.copy(_config.timeout.actions, true);
      }
   }

   if (_config.hasOwnProperty("counter")) {
      this.counter = {};
      this.counter.inheritsFrom = {};
      this.counter.unique = _config.counter.hasOwnProperty("unique") ? _config.counter.unique : false;
      this.counter.limit = _config.counter.limit;
      this.counter.count = 0;

      if (_config.counter.hasOwnProperty("nextState")) {
         this.counter.nextState = _config.counter.nextState;
      }

      if (_config.counter.hasOwnProperty('from')) {
   
         for (var z = 0; z < _config.counter.from.length; ++z) {
            this.counter.inheritsFrom[_config.counter.from[z]] = true;
         }
      }

      if (_config.counter.hasOwnProperty('action')) {
         this.counter.actions = [ util.copy(_config.counter.action, true) ];
      }
      else if (_config.counter.hasOwnProperty("actions")) {
         this.counter.actions = util.copy(_config.counter.actions, true);
      }
   }

   if (this.sources) {

      for (var i = 0; i < this.sources.length; i++) {

         util.ensureExists(this.sources[i], "uName", this.owner.owner.uName);

         var sourceListener = this.owner.fetchOrCreateSourceListener(this.sources[i]);
         this.sources[i].sourceListener = sourceListener;

         if (!this.sourceMap[sourceListener.sourceEventName]) {
            this.sourceMap[sourceListener.sourceEventName] = [];
         }

         this.sourceMap[sourceListener.sourceEventName].push(this.sources[i]);

         if (this.sources[i].hasOwnProperty("guards")) {

            for (var k = 0; k < this.sources[i].guards.length; ++k) {

               if (this.sources[i].guards[k].hasOwnProperty("property")) {
                  util.ensureExists(this.sources[i].guards[k], "value", true);
                  util.ensureExists(this.sources[i].guards[k], "active", true);

                  if (this.sources[i].guards[k].active) {
                     this.sources[i].guards[k].uName = this.owner.owner.uName;
                     this.sources[i].guards[k].sourceListener = this.owner.fetchOrCreateSourceListener(this.sources[i].guards[k]);
                  }
               }
               else {
                  this.sources[i].guards[k].active = false;
               }
            }
         }
      }
   }

   if (this.actions) {

      for (var l = 0; l < this.actions.length; l++) {

         if (this.actions[l].hasOwnProperty("guards")) {

            for (var m = 0; m < this.actions[l].guards.length; ++m) {

               if (this.actions[l].guards[m].hasOwnProperty("property")) {
                  util.ensureExists(this.actions[l].guards[m], "value", true);
                  util.ensureExists(this.actions[l].guards[m], "active", true);

                  if (this.actions[l].guards[m].active) {
                     this.actions[l].guards[m].uName = this.owner.owner.uName;
                     this.actions[l].guards[m].sourceListener = this.owner.fetchOrCreateSourceListener(this.actions[l].guards[m]);
                  }
               }
               else {
                  this.actions[l].guards[m].active = false;
               }
            }
         }
         if (this.actions[l].hasOwnProperty("source")) {
            util.ensureExists(this.actions[l].source, "uName", this.owner.owner.uName);
            this.actions[l].source.sourceListener = this.owner.fetchOrCreateSourceListener(this.actions[l].source);
         }
      }
   }

   if (this.schedules) {

      if (!this.scheduleService) {
         this.scheduleService =  this.owner.gang.casa.findService("scheduleservice");
      }

      if (!this.scheduleService) {
         console.error(this.uName + ": ***** Schedule service not found! *************");
         process.exit(3);
      }

      for (var n = 0; n < this.schedules.length; n++) {

         if (this.schedules[n].hasOwnProperty("guards")) {

            for (var p = 0; p < this.schedules[n].guards.length; ++p) {
               util.ensureExists(this.schedules[n].guards[p], "value", true);
               util.ensureExists(this.schedules[n].guards[p], "active", true);

               if (this.schedules[n].guards[p].active) {
                  this.schedules[n].guards[p].uName = this.owner.owner.uName;
                  this.schedules[n].guards[p].sourceListener = this.owner.fetchOrCreateSourceListener(this.schedules[n].guards[p]);
               }
            }
         }
      }

      this.scheduleService.registerEvents(this, this.schedules);
   }
}

util.inherits(State, NamedObject);

// Used to classify the type and understand where to load the javascript module
State.prototype.superType = function(_type) {
   return "state";
};

// Called when system state is required
State.prototype.export = function(_exportObj) {
   NamedObject.prototype.export.call(this, _exportObj);
   _exportObj.priority = this.priority;
   _exportObj.delayedActionGuards = util.copy(this.delayedActionGuards, true);
   //_exportObj.activeGuardedSources = [];

   _exportObj.activeGuardedSources = util.copyMatch(this.activeGuardedSources, (_source, _prop) => {
      return (_prop === "sourceListener") ? { replace: "RECREATE" } : true;
   });

   _exportObj.activeGuardedActions = util.copyMatch(this.activeGuardedActions, (_source, _prop) => {
      return (_prop === "sourceListener") ? { replace: "RECREATE" } : true;
   });

   //for (var i = 0; i < this.activeGuardedSources.length; ++i) {
      //_exportObj.activeGuardedSources.push(this.activeGuardedSources[i]);
   //}

   //_exportObj.activeGuardedActions = [];

   //for (var j = 0; j < this.activeGuardedActions.length; ++j) {
      //_exportObj.activeGuardedActions.push(this.activeGuardedActions[j]);
   //}

   _exportObj.actionTimeouts = util.copyMatch(this.actionTimeouts, (_source, _prop) => {
      return (_prop === "timeout" ) ? { replace: _source.timeout ? _source.timeout.left() : -1 } : true;
   }); 

};

// Called before hotStart to restore system state
State.prototype.import = function(_importObj) {
   NamedObject.prototype.import.call(this, _importObj);
   this.priority = _importObj.priority;
   this.delayedActionGuards = util.copy(_importObj.delayedActionGuards || {}, true);

   this.activeGuardedSources = util.copyMatch(_importObj.activeGuardedSources, (_source, _prop) => {
      return (_prop === "sourceListener") ? { replace: this.owner.fetchOrCreateSourceListener(_source) } : true;
   });

   this.activeGuardedActions = util.copyMatch(_importObj.activeGuardedActions, (_source, _prop) => {
      return (_prop === "sourceListener") ? { replace: this.owner.fetchOrCreateSourceListener(_source) } : true;
   });

   //for (var i = 0; i < _importObj.activeGuardedSources.length; ++i) {
      //this.activeGuardedSources.push(_importObj.activeGuardedSources[i]);
   //}

   //for (var j = 0; j < _importObj.activeGuardedActions.length; ++j) {
      //this.activeGuardedActions.push(_importObj.activeGuardedActions[j]);
   //}

   for (var k = 0; k < _importObj.actionTimeouts.length; ++k) {
      this.actionTimeouts.push(_importObj.actionTimeouts[k]);
   }
};

State.prototype.hotStart = function() {
   NamedObject.prototype.hotStart.call(this);

   for (var i = 0; i < this.actionTimeouts.length; ++i) {

      if (this.actionTimeouts[i]) {

         if (this.actionTimeouts[i].hasOwnProperty("actionIndex")) {
            this.actionTimeouts[i].action = this.actions[this.actionTimeouts[i].actionIndex];
         }
         this.armDelayedAction(i, this.actionTimeouts[i].timeout);
      }
   }
};

State.prototype.coldStart = function() {
   NamedObject.prototype.coldStart.call(this);
};

State.prototype.getCasa = function() {
   return this.owner.getCasa();
};

State.prototype.initialise = function(_parentPropertyPriorityDefined, _parentPropertyPriority, _previousState) {
   console.log(this.uName + ": State.prototype.initialise()");

   if (_parentPropertyPriorityDefined && !this.priorityDefined) {
      this.priority = _parentPropertyPriority
   }

   var immediateStateGuards = this.checkStateGuards();
   var immediateStateSources = this.checkSourceProperties();
   var immediateStateCounter = this.initialiseCounter(_previousState);

   var immediateState = immediateStateSources || immediateStateGuards || immediateStateCounter;

   var actionsSet = this.alignActions();

   //if ((!immediateState) && (noOfActions === 0) && this.owner.takeControlOnTransition) {
   if (!actionsSet) {
      this.owner.takeControl(this.owner.takeControlOnTransition ? this.priority : (_parentPropertyPriorityDefined ? _parentPropertyPriority : 0));
   }

   return immediateState;
};

State.prototype.processSourceEvent = function(_sourceEventName, _name, _value) {
   this.processDelayedActionGuards(_name);
   var sources = null;
   var source = this.checkActiveSourceGuards(_name, _value);

   if (source) {
      console.log(this.uName+": processSourceEvent() active guard is now met");

      if (source.hasOwnProperty("actions")) {
         this.owner.alignActions(source.actions, this.priority, this);
      }

      if (source.hasOwnProperty("nextState") || source.hasOwnProperty("handler")) { 
         return source;
      }
   }

   this.processActionsWithSources(_sourceEventName, _name, _value);

   if (this.sourceMap[_sourceEventName]) {
      sources = (this.sourceMap[_sourceEventName]);
   }
   
   if (sources) {

      for (var i = 0; i < sources.length; ++i) {
         
         if (this.checkGuard(sources[i], this.activeGuardedSources)) {
            var newSource = this.checkCounter(sources[i]);

            if (newSource) {

               if (newSource.hasOwnProperty("actions")) {
                  this.owner.alignActions(newSource.actions, this.priority, this);
               }

               if (newSource.hasOwnProperty("nextState") || newSource.hasOwnProperty("handler")) { 
                  return newSource;
               }
            }

            if (sources[i].hasOwnProperty("actions")) {
               this.owner.alignActions(sources[i].actions, this.priority, this);
            }

            if (sources[i].hasOwnProperty("nextState") || sources[i].hasOwnProperty("handler")) { 
               return sources[i];
            }
         }
      }
   }
   else {
      this.processActiveActionGuards(_name, _value);
      this.processTimeoutWithSource(_sourceEventName, _value);
   }

   return null;
};

State.prototype.checkCounter = function(_source) {

   if (this.counter && _source.counter) {

      if (this.counter.unique) {

         if (_source.counter.count === 0) {
            _source.counter.count = 1;
            this.counter.count += 1;
         }
      }
      else {
         _source.counter.count += 1;
         this.counter.count += 1;
      }

      return (this.counter.limit > this.counter.count) ? null : this.counter;
   }

   return null;
};
      
function comp(_var1, _var2, _invert) {
   return _invert ? _var1 !== _var2 : _var1 === _var2;
}

State.prototype.checkGuard = function(_guardedObject, _activeQueue) {

   if (!_guardedObject) {
      return false;
   }

   var ret = true;

   if (_guardedObject.hasOwnProperty("guards")) {

      for (var i = 0; i < _guardedObject.guards.length; ++i) {
         var invert = _guardedObject.guards[i].hasOwnProperty("invert") ? _guardedObject.guards[i].invert : false;

         if (_activeQueue && _guardedObject.guards[i].active) {
            _activeQueue.push(_guardedObject);
         }

         //if ((_guardedObject.guards[i].hasOwnProperty("property")) && (this.owner.owner.getProperty(_guardedObject.guards[i].property) !== _guardedObject.guards[i].value)) {
         if ((_guardedObject.guards[i].hasOwnProperty("property")) && comp(this.owner.owner.getProperty(_guardedObject.guards[i].property), _guardedObject.guards[i].value, !invert)) {
            ret = false;
            break;
         }
         //else if (_guardedObject.guards[i].hasOwnProperty("previousState") && this.owner.previousState && (this.owner.previousState.name !== _guardedObject.guards[i].previousState)) {
         else if (_guardedObject.guards[i].hasOwnProperty("previousState") && this.owner.previousState && comp(this.owner.previousState.name, _guardedObject.guards[i].previousState, !invert)) {
           ret = false;
           break;
         }
      }
   }

   return ret;
};

// Triggered actions are checked once, without registering active guard listeners.
State.prototype.filterTriggeredActions = function(_actions) {
   return _actions.filter((action) => {
      if (action.hasOwnProperty("delay")) {
         console.error(this.uName + ": delay is unsupported in source, counter and timeout actions; skipping action " +
                       (action.handler || action.property || action.event));
         return false;
      }
      var guards = action.hasOwnProperty("guard") ? [action.guard] : action.guards;
      if (!guards) {
         return true;
      }
      var resolvedGuards = guards.map((guard) => {
         var resolved = util.copy(guard, true);
         if (resolved.hasOwnProperty("property")) {
            util.ensureExists(resolved, "value", true);
         }
         return resolved;
      });
      return this.checkGuard({ guards: resolvedGuards });
   });
};

State.prototype.processActiveActionGuards = function(_propName, _propValue) {
   var actionsMet = [];
   var newActionsFound = 0;

   for (var a = 0; a < this.activeGuardedActions.length; ++a) {

      // Source-driven actions handle source and guard notifications together.
      if (this.activeGuardedActions[a].hasOwnProperty("source")) {
         continue;
      }

      for (var i = 0; i < this.activeGuardedActions[a].guards.length; ++i) {

         if (this.activeGuardedActions[a].guards[i].active && (this.activeGuardedActions[a].guards[i].property === _propName)) {
            var invert = this.activeGuardedActions[a].guards[i].hasOwnProperty("invert") ? this.activeGuardedActions[a].guards[i].invert : false;

            if (comp(_propValue, this.activeGuardedActions[a].guards[i].value, invert) && this.checkGuard(this.activeGuardedActions[a])) {
               console.log(this.uName + ": checkActiveActionGuards() Found active guard! Property: "+_propName+" Value: "+_propValue);
               newActionsFound++;
               actionsMet.push(this.activeGuardedActions[a]);
            }
         }
      }
   }

   // Process met actions
   if (newActionsFound > 0) {
      this.owner.alignActions(actionsMet, this.priority);
      return true;
   }
   else {
      return false;
   }
};

State.prototype.processActionsWithSources = function(_sourceEventName, _propName, _propValue) {

   if (this.actions) {

      for (var a = 0; a < this.actions.length; ++a) {

         var action = this.actions[a];
         if (action.hasOwnProperty("source") && !action.hasOwnProperty("delay")) {
            var triggered = action.source.sourceListener.sourceEventName === _sourceEventName;
            if (action.guards) {
               for (var g = 0; g < action.guards.length; ++g) {
                  if (action.guards[g].active && action.guards[g].sourceListener.sourceEventName === _sourceEventName) {
                     triggered = true;
                  }
               }
            }
            if (triggered && this.checkGuard(action)) {
               action.value = action.source.sourceListener.sourceEventName === _sourceEventName ?
                              _propValue : action.source.sourceListener.getPropertyValue();
               this.owner.alignActions([ action ], this.priority);
            }
         }
      }
   }
};

State.prototype.processTimeoutWithSource = function(_sourceEventName, _timeout) {

   if (this.timeout && this.timeout.hasOwnProperty("source") && (this.timeout.source.sourceListener.sourceEventName === _sourceEventName)) {
      this.owner.resetStateTimer(this);
   }
};

State.prototype.initialiseCounter = function(_previousState) {
   var matched = false;

   if (this.counter) {

      if (_previousState && this.counter.inheritsFrom[_previousState.name] && _previousState.counter && (_previousState.counter.count > 0)) {
         // Inherit from previous state
         this.counter.count = 0;

         for (var i = 0; i < this.sources.length; ++i) {

            if (this.sources[i].count) {
               var sources = _previousState.sourceMap[this.sources[i].sourceListener.sourceEventName];

               if (sources) {
                  matched = false;

                  for (var j = 0; j < sources.length; ++j) {

                     if (sources[j].count && JSON.stringify(this.sources[i].guards) === JSON.stringify(sources[j].guards)) {
                        this.sources[i].counter.count = this.counter.unique ? ((sources[j].counter.count > 0) ? 1 : 0) : sources[j].counter.count;
                        this.counter.count += this.sources[i].counter.count;
                        matched = true;
                        break;
                     }
                  }

                  if (!matched) {
                     this.sources[i].counter.count = 0;
                  }
               }
               else {
                  this.sources[i].counter.count = 0;
               }
            }
         }
      }
      else {
         // Reset counters
         for (var i = 0; i < this.sources.length; ++i) {

            if (this.sources[i].hasOwnProperty("counter")) {
               this.sources[i].counter.count = 0;
            }
         }

         this.counter.count = 0;
      }

      if (this.counter.count >= this.counter.limit) {

         if (this.counter.hasOwnProperty("actions")) { 
            this.owner.alignActions(this.counter.actions, this.priority, this);
         }

         if (this.counter.hasOwnProperty("nextState")) {
            return this.counter.nextState;
         }
      }
   }

   return null;
};

State.prototype.checkActiveSourceGuards = function(_propName, _propValue) {

   for (var a = 0; a < this.activeGuardedSources.length; ++a) {

      for (var i = 0; i < this.activeGuardedSources[a].guards.length; ++i) {

         if (this.activeGuardedSources[a].guards[i].active && (this.activeGuardedSources[a].guards[i].property === _propName)) {
            var invert = this.activeGuardedSources[a].guards[i].hasOwnProperty("invert") ? this.activeGuardedSources[a].guards[i].invert : false;

            if (comp(_propValue, this.activeGuardedSources[a].guards[i].value, invert) && this.checkGuard(this.activeGuardedSources[a])) {
               console.log(this.uName + ": checkActiveSourceGuards() Found active guard!");
               return this.activeGuardedSources[a];
            }
         }
      }
   }

   return null;
};

// One delayed execution per continuous period in which all guards are satisfied.
State.prototype.updateDelayedActionGuard = function(_actionIndex) {
   var action = this.actions[_actionIndex];
   var satisfied = this.checkGuard(action);

   if (!satisfied) {
      this.delayedActionGuards[_actionIndex] = false;
      for (var i = 0; i < this.actionTimeouts.length; ++i) {
         if (this.actionTimeouts[i] && this.actionTimeouts[i].actionIndex === _actionIndex) {
            util.clearTimeout(this.actionTimeouts[i].timeout);
            this.actionTimeouts[i] = null;
         }
      }
   }
   else if (!this.delayedActionGuards[_actionIndex]) {
      this.delayedActionGuards[_actionIndex] = true;
      this.actionTimeouts.push({ action: action, actionIndex: _actionIndex });
      this.armDelayedAction(this.actionTimeouts.length - 1, action.delay * 1000);
   }
};

State.prototype.processDelayedActionGuards = function(_propName) {
   if (this.actions) {
      for (var a = 0; a < this.actions.length; ++a) {
         var action = this.actions[a];
         if (action.hasOwnProperty("delay") && !action.hasOwnProperty("source") && action.guards) {
            for (var g = 0; g < action.guards.length; ++g) {
               if (action.guards[g].active && action.guards[g].property === _propName) {
                  this.updateDelayedActionGuard(a);
                  break;
               }
            }
         }
      }
   }
};

State.prototype.armDelayedAction = function(_index, _duration) {
   var entry = this.actionTimeouts[_index];
   entry.timeout = util.setTimeout((_timerIndex) => {
      // A cancelled callback must not act on a reused slot after state re-entry.
      if (this.actionTimeouts[_timerIndex] !== entry) {
         return;
      }
      this.actionTimeouts[_timerIndex] = null;
      if (entry.action.guards && !this.checkGuard(entry.action)) {
         if (entry.hasOwnProperty("actionIndex")) {
            this.delayedActionGuards[entry.actionIndex] = false;
         }
         return;
      }
      var actions = this.launchActionHandlers([entry.action]);
      if (actions.length > 0) {
         this.owner.alignActions(actions, this.priority);
      }
   }, _duration, _index);
};

State.prototype.filterActions = function(_actions) {

   if (!_actions) {
      return null;
   }

   var newActions = [];

   for (var i = 0; i < _actions.length; ++i) {

      if (_actions[i].hasOwnProperty("delay")) {

         if (_actions[i].hasOwnProperty("source")) {
            console.error(this.uName + ": source with delay is unsupported in entry actions; skipping action " +
                          (_actions[i].handler || _actions[i].property || _actions[i].event));
         }
         else if (_actions[i].guards) {
            this.updateDelayedActionGuard(this.actions.indexOf(_actions[i]));
         }
         else {
            this.actionTimeouts.push({ action: _actions[i] });
            this.armDelayedAction(this.actionTimeouts.length - 1, _actions[i].delay * 1000);
         }
      }
      else if (this.checkGuard(_actions[i], _actions[i].hasOwnProperty("source") ? undefined : this.activeGuardedActions)) {
         newActions.push(_actions[i]);
      }
   }

   return newActions;
}

State.prototype.launchActionHandlers = function(_actions) {
   var propertyActions = [];

   if (!_actions) {
      return _actions;
   }

   for (var i = 0; i < _actions.length; ++i) {

      if (_actions[i].hasOwnProperty("handler")) {
         this.owner.launchActionFunction(_actions[i].handler, this.priority);
      }
      else {
         propertyActions.push(_actions[i]);
      }
   }

   return propertyActions;
};

State.prototype.alignActions = function() {
   var filteredActions = this.launchActionHandlers(this.filterActions(this.actions));
   this.owner.alignActions(filteredActions, this.priority);

   return (filteredActions && (filteredActions.length > 0));
};

State.prototype.checkStateGuards = function() {
   var immediateNextState = null;

   if (this.guards) {

      for (var i = 0; i < this.guards.length; i++) {

         if (this.checkGuard({ guards: [ this.guards[i] ] }) && this.guards[i].hasOwnProperty("nextState")) {

            // Property already matches so move to next state immediately
            if (this.guards[i].nextState !== this.name) {
               immediateNextState = this.guards[i].nextState;
               console.log(this.uName+": Immediate state transition required as guard has matched! Property="+this.guards[i].property+" value="+this.guards[i].value+", nextState="+immediateNextState);
               break;
            }
         }
      }
   }

   return immediateNextState;
};

State.prototype.checkSourceProperties = function() {
   var immediateNextState = null;

   if (this.sources) {

      for (var i = 0; i < this.sources.length; i++) {

         if (this.checkGuard(this.sources[i]) && this.sources[i].hasOwnProperty("value") && this.sources[i].hasOwnProperty("property")) {
            var sourceName = this.sources[i].hasOwnProperty("uName") ? this.sources[i].uName : this.owner.owner.uName;
            var sourceEventName = SourceListener.getSourceEventName(sourceName, this.sources[i]);
            var sourceListener = this.owner.sourceListeners[sourceEventName];
            var source = (sourceListener) ? sourceListener.getSource() : null;

            if (source && source.properties.hasOwnProperty(this.sources[i].property)) {
               let invert = this.sources[i].hasOwnProperty("invert") ? this.sources[i].invert : false;

               if ((invert && (source.getProperty(this.sources[i].property) !== this.sources[i].value)) ||
                   (!invert && (source.getProperty(this.sources[i].property) === this.sources[i].value))) {

                  if (this.sources[i].hasOwnProperty("actions")) {
                     this.owner.alignActions(this.sources[i].actions, this.priority, this);
                  }

                  // Property already matches so move to next state immediately
                  if (this.sources[i].hasOwnProperty("nextState") && (this.sources[i].nextState !== this.name)) {
                     immediateNextState = this.sources[i].nextState;
                     console.log(this.uName+": Immediate state transition match! source="+this.sources[i].uName+" property="+this.sources[i].property+" value="+this.sources[i].value+" invert="+invert);
                     break;
                  }
               }
            }
         }
      }
   }

   return immediateNextState;
};

State.prototype.exiting = function(_event, _value) {
   this.delayedActionGuards = {};
   this.activeGuardedSources = [];
   this.activeGuardedActions = [];

   for (var i = 0; i < this.actionTimeouts.length; ++i) {

      if (this.actionTimeouts[i]) {
         util.clearTimeout(this.actionTimeouts[i].timeout);
         this.actionTimeouts[i].timeout = null;
      }
   }

   this.actionTimeouts = [];
};

State.prototype.scheduledEventTriggered = function(_event) {
   console.log(this.uName + ": scheduledEventTriggered() event name=" + _event.name);

   if (this.owner.iAmCurrent(this)) {
      this.owner.owner.newScheduledTransaction();

      if (_event.hasOwnProperty("name") && (_event.name != undefined)) {

         if (_event.hasOwnProperty("value")) {
            this.owner.raiseEvent(_event.name, { sourceName: this.owner.owner.uName, value: _event.value });
         }
         else {
            this.owner.raiseEvent(_event.name, { sourceName: this.owner.owner.uName });
         }
      }

      if (_event.config.hasOwnProperty("nextState")) {

         if ((this.owner.currentState === this) && this.checkGuard(_event.config, this.activeGuardedSources)) {
            this.owner.set(_event.config.nextState, { sourceName: this.owner.owner.uName });
         }
      }
   }
}

// Add a new source - Not persisted
State.prototype.addNewSource = function(_sourceConfig) {
   let i = this.sources.length;
   this.sources.push(util.copy(_sourceConfig, true));
   this.sources[i].dynamic = true;

   if (this.sources[i].hasOwnProperty('guard')) {
      this.sources[i].guards = [ this.sources[i].guard ];
   }     
               
   if (this.sources[i].hasOwnProperty('action')) {
      this.sources[i].actions = [ this.sources[i].action ];
   }  
         
   util.ensureExists(this.sources[i], "count", false);
  
   if (this.sources[i].count) {
      this.sources[i].counter = { count: 0 };
   }

   util.ensureExists(this.sources[i], "uName", this.owner.owner.uName);
   this.sources[i].id = this.owner.owner.generateDynamicSourceId(_sourceConfig);

   var sourceListener = this.owner.fetchOrCreateSourceListener(this.sources[i], true);
   this.sources[i].sourceListener = sourceListener;

   if (!this.sourceMap[sourceListener.sourceEventName]) {
      this.sourceMap[sourceListener.sourceEventName] = [];
   }

   this.sourceMap[sourceListener.sourceEventName].push(this.sources[i]);

   if (this.sources[i].hasOwnProperty("guards")) {

      for (var k = 0; k < this.sources[i].guards.length; ++k) {

         if (this.sources[i].guards[k].hasOwnProperty("property")) {
            util.ensureExists(this.sources[i].guards[k], "value", true);
            util.ensureExists(this.sources[i].guards[k], "active", true);

            if (this.sources[i].guards[k].active) {
               this.sources[i].guards[k].uName = this.owner.owner.uName;
               this.sources[i].guards[k].sourceListener = this.owner.fetchOrCreateSourceListener(this.sources[i].guards[k], true);
            }
         }
         else {
            this.sources[i].guards[k].active = false;
         }
      }
   }
};

// Remove an existing source to the state - not persisted
State.prototype.removeExistingSource = function(_config) {
   var sourceId = this.owner.owner.generateDynamicSourceId(_config);

   for (var i = this.sources.length-1; i >= 0 ; --i) {

     if (this.sources[i].hasOwnProperty("id") && this.sources[i].id === sourceId) {
        var source = this.sources[i];
        var listenerName = source.sourceListener.sourceEventName;
        var mappedSources = this.sourceMap[listenerName];

        if (mappedSources) {
           var mappedIndex = mappedSources.indexOf(source);

           if (mappedIndex >= 0) {
              mappedSources.splice(mappedIndex, 1);
           }

           if (mappedSources.length === 0) {
              delete this.sourceMap[listenerName];
           }
        }

        this.sources.splice(i, 1);
        this.activeGuardedSources = this.activeGuardedSources.filter(function(_source) {
           return _source !== source;
        });

        this.owner.removeSourceListenerIfNecessary(listenerName);

        if (source.guards) {
           for (var k = 0; k < source.guards.length; ++k) {
              var guard = source.guards[k];
              if (guard.active && guard.sourceListener) {
                 this.owner.removeSourceListenerIfNecessary(guard.sourceListener.sourceEventName);
              }
           }
        }
        break;
     }
   }
};

module.exports = exports = State;
