var util = require('./util');
var fs = require('fs');
var events = require('events');
var Datastore = require('nedb');
var md5 = require('md5');
var crypto = require('crypto');
var path = require('path');
var model = require('nedb/lib/model');
var storage = require('nedb/lib/storage');
var NamedObject = require('./namedobject');

function Db(_dbName, _dbPath, _newDb, _owner) {

   if (_dbPath == undefined) {
      this.dbPath = process.env['HOME']+'/.casa-keys/secure-config/';
   }
   else {
      this.dbPath = _dbPath;
   }
   this.newDb = _newDb;
   this.replacementInProgress = false;

   this.dbFullName = this.dbPath + "/" + _dbName + ".db";
   this.dbName = _dbName;
   NamedObject.call(this, { name: this.dbName, type: "db" }, _owner);
}

util.inherits(Db, NamedObject);

// Used to classify the type and understand where to load the javascript module
Db.prototype.superType = function(_type) {
   return "db";
};

// Called when current state required
Db.prototype.export = function(_exportObj) {
   NamedObject.prototype.export.call(this, _exportObj);
};

// Called when current state required
Db.prototype.import = function(_importObj) {
   NamedObject.prototype.import.call(this, _importObj);
}; 
   
Db.prototype.coldStart = function() {
   NamedObject.prototype.coldStart.call(this);
};
   
Db.prototype.hotStart = function() {
   NamedObject.prototype.hotStart.call(this);
};

Db.prototype.getCasa = function() {
   return this.owner.getCasa();
};

Db.prototype.lastModified = function(_callback) {

   fs.stat(this.dbFullName, (_err, _stats) => {

      if (_err){
         return _callback(_err);
      }
      else {
         return _callback(null, _stats.mtime);
      }
   });
};

Db.prototype.updateHashInternal = function(_callback) {

   this.readAll( (_err, _docs) => {

      if (_err) {
         return _callback(_err);
      }

      this.lastModified( (_err, _lastModified) => {

         if (_err) {
            return _callback(_err);
         }

         this.hash = { hash: md5(JSON.stringify(_docs)), lastModified: _lastModified };
         return _callback(null, this.hash);
      });
   });
};

Db.prototype.getHash = function() {
   return this.hash;
};

Db.prototype.connect = function() {

   if (this.newDb) {

      fs.unlink(this.dbFullName, (_err) => {
         this.createDb();
      });
   }
   else {

      fs.access(this.dbFullName, fs.F_OK, (_err) => {

         if (_err) {
            this.asyncEmit('connect-error', { error: _err, name: this.dbName });
         }
         else {
            this.createDb();
         }
      });
   }
};

Db.prototype.createDb = function() {
   this.db = new Datastore({ filename: this.dbFullName, autoload: true });

   this.updateHashInternal( (_err, _hash) => {
      var eventName = 'connected';
      var data = { name: this.dbName, db: this };

      if (_err) {
         eventName = 'error';
         data = { name: this.dbName, db: this, error: _err };
      }

      this.asyncEmit(eventName, data);
   });
};


Db.prototype.close = function() {
   //this.db.close();
};

Db.prototype.readAll = function(_callback) {
   if (this.replacementInProgress) return _callback && _callback(new Error("Database replacement in progress"));

   this.db.find({ _collection: { $exists: true }}, _callback);
};

Db.prototype.readCollection = function(_collectionName, _callback) {
   if (this.replacementInProgress) return _callback && _callback(new Error("Database replacement in progress"));

   return this.db.find({ _collection: _collectionName }, _callback);
};

Db.prototype.append = function(_config, _callback) {
   if (this.replacementInProgress) return _callback && _callback(new Error("Database replacement in progress"));

   return this.db.insert(_config, _callback);
};

Db.prototype.appendToCollection = function(_collectionName, _config, _callback) {
   if (this.replacementInProgress) return _callback && _callback(new Error("Database replacement in progress"));


   if (_config instanceof Array) {

      for (var i = 0; i < _config.length; ++i) {
         _config[i]._collection = _collectionName;
         _config[i]._id = _config[i].name;
      }
      return this.db.insert(_config, _callback);
   }
   else {
      _config._collection = _collectionName;
      _config._id = _config.name;
      return this.db.insert(_config, _callback);
   }
};

Db.prototype.find = function(_name, _callback) {
   if (this.replacementInProgress) return _callback && _callback(new Error("Database replacement in progress"));

   return this.db.findOne({ _id: _name }, _callback);
};

Db.prototype.remove = function(_name, _callback) {
   if (this.replacementInProgress) return _callback && _callback(new Error("Database replacement in progress"));

   return this.db.remove({ _id: _name }, {}, _callback);
};

Db.prototype.update = function(_config, _callback) {
   if (this.replacementInProgress) return _callback && _callback(new Error("Database replacement in progress"));

   return this.db.update({ _id: _config.name }, _config, {}, _callback);
};

// Same revision format used by configuration export/deploy.
Db.prototype.configurationRevision = function(_docs) {
   var ordered = _docs.slice().sort(function(a, b) { return String(a._id).localeCompare(String(b._id)); });
   return crypto.createHash("sha256").update(JSON.stringify(ordered)).digest("hex");
};

Db.prototype.replaceFromDocs = function(_docs, _options, _callback) {
   if (this.replacementInProgress) return _callback(new Error("Database replacement in progress"));
   if (!Array.isArray(_docs)) return _callback(new Error("Database documents not provided"));
   this.replacementInProgress = true;
   var docs;
   try { docs = _docs.map(function(doc) { return model.deepCopy(doc); }); }
   catch (error) { this.replacementInProgress = false; return _callback(error); }
   // Join NeDB's existing queue after earlier reads/writes; hold it until publication.
   this.db.executor.push({ this: this, fn: this.replaceFromDocsInternal, arguments: [docs, _options || {}, (error, result) => {
      this.replacementInProgress = false;
      _callback(error, result);
   }] });
};

Db.prototype.replaceFromDocsInternal = function(_docs, _options, _callback) {
   var previous = this.db.getAllData();
   var revision = this.configurationRevision(previous.filter(function(doc) { return doc._collection !== undefined; }));
   if (_options.expectedRevision !== undefined && _options.expectedRevision !== revision) {
      return _callback(new Error("Configuration changed; export it again before deploying"));
   }
   var token = Date.now() + "-" + crypto.randomBytes(8).toString("hex");
   var stagingPath = this.dbFullName + ".replacement-" + token;
   var backup = this.dbFullName + ".backup-" + token + ".json";
   var staged = new Datastore({ inMemoryOnly: true });
   var committed = false;
   var backupCreated = false;
   var finish = (error, result) => {
      if (error) {
         error = new Error((committed ? "Replacement committed; verify durability/readback before retrying. " : "Replacement not committed; previous database retained. ") +
            error.message + (backupCreated ? "; backup: " + backup : ""));
         error.committed = committed;
      }
      fs.unlink(stagingPath, () => fs.unlink(stagingPath + "~", () => _callback(error, result)));
   };
   // Preserve any existing secondary indexes and validate before touching the live file.
   var indexes = Object.keys(this.db.indexes).filter(function(name) { return name !== "_id"; }).map((name) => {
      var index = this.db.indexes[name];
      var options = { fieldName: name, unique: index.unique, sparse: index.sparse };
      if (this.db.ttlIndexes[name] !== undefined) options.expireAfterSeconds = this.db.ttlIndexes[name];
      return options;
   });
   for (var i = 0; i < indexes.length; ++i) staged.ensureIndex(indexes[i]);
   staged.insert(_docs, (insertError) => {
      if (insertError) return finish(insertError);
      var records = staged.getAllData().map(function(doc) { return model.serialize(doc); });
      indexes.forEach(function(index) { records.push(model.serialize({ $$indexCreated: index })); });
      var contents = records.join("\n") + (records.length ? "\n" : "");
      this.writeReplacementFile(stagingPath, contents, (stageError) => {
         if (stageError) return finish(stageError);
         // Load the completed file through NeDB to verify it and prepare the new live store.
         var replacement = new Datastore({ filename: stagingPath });
         // Pre-create NeDB's compaction file privately; compaction preserves its mode.
         this.writeReplacementFile(stagingPath + "~", "", (tempError) => {
            if (tempError) return finish(tempError);
            replacement.loadDatabase((loadError) => {
               if (loadError) return finish(loadError);
               if (this.configurationRevision(replacement.getAllData()) !== this.configurationRevision(staged.getAllData())) {
                  return finish(new Error("Replacement verification differs from requested documents"));
               }
               this.writeReplacementFile(backup, JSON.stringify({ dbName: this.dbName, revision: revision, docs: previous }, null, 2), (backupError) => {
                  if (backupError) return finish(backupError);
                  backupCreated = true;
                  storage.flushToStorage({ filename: path.dirname(this.dbFullName), isDir: true }, (directoryError) => {
                     if (directoryError) return finish(directoryError);
                     fs.rename(stagingPath, this.dbFullName, (renameError) => {
                        if (renameError) return finish(renameError);
                        committed = true;
                        // Keep the wrapper identity: existing Console API references see this store.
                        this.db.persistence.stopAutocompaction();
                        replacement.filename = this.dbFullName;
                        replacement.persistence.filename = this.dbFullName;
                        this.db = replacement;
                        storage.flushToStorage({ filename: path.dirname(this.dbFullName), isDir: true }, (flushError) => {
                           fs.stat(this.dbFullName, (statError, stats) => {
                              var docs = replacement.getAllData().filter(function(doc) { return doc._collection !== undefined; });
                              this.hash = { hash: md5(JSON.stringify(docs)), lastModified: stats ? stats.mtime : null };
                              finish(flushError || statError, { dbName: this.dbName, hash: this.hash,
                                 revision: this.configurationRevision(docs), backup: backup });
                           });
                        });
                     });
                  });
               });
            });
         });
      });
   });
};

Db.prototype.writeReplacementFile = function(_filename, _content, _callback) {
   fs.writeFile(_filename, _content, { flag: "wx", mode: 0o600 }, (error) => {
      if (error) return _callback(error);
      storage.flushToStorage(_filename, _callback);
   });
};

Db.export = function(_content) {
   var output  = {};

   for  (var i = 0; i < _content.length; ++i) {
      var collection = _content[i]._collection;

      if (!output.hasOwnProperty(collection)) {
         output[collection] = [];
      }

      delete _content[i]._collection;
      delete _content[i]._id;
      output[collection].push(_content[i]);
   }

   if (output.hasOwnProperty("casa")) {
      output.casa = output.casa[0];
   }

   if (output.hasOwnProperty("gang")) {
      output.gang = output.gang[0];
   }

   return output;
};

module.exports = exports = Db;
