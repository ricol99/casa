# Casa Configuration Authoring Guide — v0.3

Runtime reference: Casa device repository at `2ae0e436a6b92e99c64554108140028ba5efaedc`. Unified deployment model reference: schema `0.1`.

Configuration and composition guidance by Hannah and Casa Codex. This guide covers Casa device software; Casa Cloud software is separate.

**Scope:** hardware adapters are inventoried, not certified against every attached device. Fields without a documented default must be checked against the named adapter. “Model convention” denotes the separate management/export representation.

## Start here

This guide has two uses. Use the authoring sections to write Casa runtime configuration. Use the export section to turn existing deployment files into the unified, read-only model. For a new config, first define the outcome, identify the gang, choose the Things and their hosts, resolve the input and output names, and then write the tests. For an export, first establish which files are deployed and read them in place. Keep any generated artefact separate from the deployment inputs.

**Start with the behaviour the occupant should experience.** Most of the design lives in small state machines that respond to sensor inputs and can compete for control. Normal operation should work from context. Scenes and manual overrides give occupants a way to express an intention when needed.

## 1. The site, runtime and namespace

| Concept | Meaning in Casa |
| --- | --- |
| Site or gang | A gang is the runtime namespace and peer group. A deployment can use a gang as its site boundary. Inside a gang, `:` is the root. |
| Casa and Pi | A Casa is a named runtime instance. A Pi is one possible host for it. A Casa sits directly under the gang root, for example `:casa-demo`. Record physical deployment constraints separately from the logical address. |
| Thing | A logical object. It can represent a device, a concept such as occupancy, or a compound such as a room. It owns properties, events and child Things. |
| Service | An integration that runs under the Casa hosting it. It manages external protocol and device I/O and exposes mirror properties and events to Things. A Thing can have placements on several Casas. A Service that requires particular hardware stays with the Casa that can reach that hardware. |
| Property and event | A property holds a typed value and can be invalid or cold. An event signals an occurrence. A state-machine property holds its current state name as a value. |

### Addresses, ownership and placement

Use a single leading colon for absolute addresses. A room declared at the gang root is `:training-room`, its child is `:training-room:lamp`, and a hosted Service could be `:casa-demo:hue`. A listener specifies the owning Thing's `uName` and the `property` or `event` it wants. A property or state listener can omit `uName` when it refers to its own Thing. For a cross-gang reference specify `gang` as well. Example:

```json
{
  "gang": "gang-workshop",
  "uName": ":workshop",
  "property": "occupied"
}
```

Within a gang, Casa peers share eligible sources over the LAN. Between gangs, listeners subscribe to selected properties or events through the configured transport, such as Pusher. A reference to a global Thing keeps its logical address when a different Casa supplies the live instance. Preserve the configured host and source priority for each declaration. Verify the live source from runtime observations when it matters.

**Locality and propagation are separate.** A directly gang-owned or Casa-owned Thing is non-local by default in this runtime. The latter is a constructor-level top Thing even though its address includes the Casa. A Thing nested within another Thing defaults to local. A declaration can set `local` explicitly. The constructor rejects a non-local Thing directly owned by a local Thing. A local child can contribute to a compound Thing's exposed behaviour through propagation. Its presence in a configuration export has no effect on what peers receive.

### Compound Things and propagation

Use the `things` array to express ownership. Use listeners to express dependencies across the tree. For example, a room can own its lamp and subscribe to a separate building Thing. A child lamp can also read an explicit source on the room. That wiring is useful when the relationship should be obvious in the configuration.

- `propagateToParent` and `propagateToChildren` specify outgoing directions. `ignoreParent` and `ignoreChildren` describe what the Thing ignores. Things enable both outgoing directions by default and ignore neither. Review the settings at the property or event as well as the owning Thing, since a member can have explicit propagation settings.
- `propagation` and `ignorePropagation` are shorthand. Their direction mapping is `public` and `both` for both directions, `private` for neither, `parent` for parent only, and `children` or `protected` for children only. Use the explicit directional flags when intent matters. Keep the exact runtime spelling `propagateToChildren`.
- During inheritance, a Thing can acquire a property of the same name from an ancestor or descendant. An existing declaration at the receiving Thing takes precedence over creating an inherited property. An inherited `stateproperty` with `globalPriority: true` can preserve state names and priorities. Check who is meant to act on the state on each Thing.
- Use a global compound Thing as the surface peers observe. A sensor child can contribute `movement` or a well-named event to it. Check the actual member name and propagation settings at each boundary rather than assuming the child's address is directly visible to peers.

### When to compound a Thing

**Compound Things that form one unit of behaviour. Link Things that coordinate and have an independent life.**

A building and its rooms should usually be **peers at the gang root**. Give each room a `building` reference to the building Thing. This is the deployed design Richard uses. It keeps room addresses short and stable, makes room placement independent, and gives both the room and building a deliberate shared interface. Treat this as the default authoring pattern. A site can still describe its floor plan separately from the runtime ownership tree.

| Use a child Thing when | Use a separate root Thing and a reference when |
| --- | --- |
| The child implements part of the parent's behaviour and can normally share its Casa placement. A room-owned light or a private touch switch fits here. | The object needs its own placement, fallback, or a gang-visible address. A room, a building, or a sensor hosted on a different Casa may fit here. |
| The parent should publish the few properties or events that peers need. A sensor child can contribute movement through its room. | Other compounds reuse the object's output, and the object should expose that output independently. A building's night-time signal is shared across rooms. |
| The child needs its own control boundary but still belongs to the compound. Two locally controlled lights can each arbitrate their own actions. | The relationship describes coordination or physical location. Sharing the same floor plan or building address does not by itself require runtime ownership. |

Before nesting, ask where the child can actually run, which Things need to observe it, and whose state machines own its outputs. Prefer a short tree with explicit references where the objects only exchange context. A Service remains under the Casa that hosts it even when a Thing can be placed elsewhere. Check that a child still has access to the required Service on each intended placement.

#### Worked example: two rooms and a shared building

The three entries in `gang.things` are siblings. `:lounge` and `:study` each refer to `:example-building`. The paths `:lounge:light` and `:study:light` express ownership by their respective rooms and default to local. Each light follows its room's occupancy state in this synthetic example. The building's `low-light` value is shared with both rooms. A real site can combine that input with occupancy in its lighting state machines and bind the lights to the appropriate Service.

```json
{
  "casa": {
    "name": "casa-config-guide",
    "type": "casa",
    "listeningPort": 50997,
    "services": [],
    "scenes": [],
    "things": []
  },
  "gang": {
    "name": "gang-composition-guide",
    "things": [
      {
        "name": "example-building",
        "type": "building",
        "users": [],
        "scenes": [],
        "properties": [
          {
            "name": "daylight",
            "valueType": "boolean",
            "initialValue": true
          },
          {
            "name": "low-light",
            "valueType": "boolean",
            "initialValue": false
          }
        ]
      },
      {
        "name": "lounge",
        "type": "room",
        "building": ":example-building",
        "users": [],
        "properties": [
          {
            "name": "movement",
            "valueType": "boolean",
            "initialValue": false
          }
        ],
        "things": [
          {
            "name": "light",
            "type": "lightgroup",
            "properties": [
              {
                "name": "power",
                "valueType": "boolean",
                "initialValue": false,
                "propagation": "private",
                "source": {
                  "uName": ":lounge",
                  "property": "users-present-state",
                  "transformMap": {
                    "no-users-present": false,
                    "users-present": true
                  },
                  "valueType": "boolean"
                }
              }
            ]
          }
        ]
      },
      {
        "name": "study",
        "type": "room",
        "building": ":example-building",
        "users": [],
        "properties": [
          {
            "name": "movement",
            "valueType": "boolean",
            "initialValue": false
          }
        ],
        "things": [
          {
            "name": "light",
            "type": "lightgroup",
            "properties": [
              {
                "name": "power",
                "valueType": "boolean",
                "initialValue": false,
                "propagation": "private",
                "source": {
                  "uName": ":study",
                  "property": "users-present-state",
                  "transformMap": {
                    "no-users-present": false,
                    "users-present": true
                  },
                  "valueType": "boolean"
                }
              }
            ]
          }
        ]
      }
    ]
  }
}
```

Build a companion gang config named `gang-composition-guide` in the disposable test environment described in section 6. The verification case changed the building's `low-light` and observed that value on both rooms. It then drove movement in each room in turn and observed only the corresponding light turn on. The two room observations from the building change were grouped in a `simultaneous` block.

### Thing type reference

Use the exact `type` shown. An **interface** lists the members most useful to a config author. Custom declarations and options can add or override members, so use the configured Thing's exposed properties and events when wiring a specific site. The catalogue covers the generic `thing` and all 52 entries shipped in the pinned device Thing directory. It identifies base types, protocol helpers and experimental entries so an AI can choose an appropriate configuration type. Hardware integrations require the site's actual devices and supported bindings.

#### General, building and room Things

| Type | Purpose | Configure and connect |
| --- | --- | --- |
| `thing` | General-purpose logical or compound object. | Declare `properties`, `events`, optional child `things`, and the desired locality and propagation. Start here for custom behaviour built from state machines. |
| `location` | Represents a place and tracks named users present there. | Supply `users` entries with `uName`s and optional latitude/longitude. Provides `<user>-present` and the configured location properties. |
| `building` | Supplies building-wide occupancy, time-of-day context and scenes. | Supply `users` (an empty array is valid for a synthetic example), daylight and any shared inputs the rooms expect. Optional `scenes` and evening/bedtime schedules. Key interfaces include `dark`, `night-time`, `users-state`, `SCENE` and `alarm-state`. Declare `low-light` when rooms should follow that value. |
| `room` | Combines room occupancy, time of day, scenes and overrides. | Set `building` to the building Thing's address and supply `movement`. Use `movementTimeout` or `movementTimeouts` for occupancy hold time. Key interfaces include `day-state`, `users-present-state`, `room-state`, `BUILDING-SCENE` and `room-switch-event`. |
| `bedroom` | Extends room behaviour with occupied bed, bedtime, sleep and waking context. | Use the building and room inputs plus the relevant `users`; reading and awake hold times can be set separately. Provides bed and user-state properties and wake-up/bedtime events. |
| `car` | Represents occupancy of a car and can relate it to named locations. | Provide `users` and optionally `locations`. Supply the real inputs that indicate users aboard. Exposes `occupied`, per-user aboard properties and location-specific occupancy properties when configured. |
| `agent` | Legacy rule dispatcher based on an event property and source mapping. | Uses `eventProp` and `sourceMap` in its intended configuration. In this revision it cannot be loaded from the standard Thing directory. Use `stateproperty` on a `thing` for new logic. |

#### Lighting, controls and media

| Type | Purpose | Configure and connect |
| --- | --- | --- |
| `lightgroup` | Generic light group with typed local controls. | Provides `power`, optional brightness and colour members, and `scene`. Wire these values to the appropriate children or an integration explicitly. The synthetic example uses it without hardware. |
| `huelight` | Represents one Hue light. | Set `deviceId` and provide a reachable Hue Service. Uses `power`, optional `brightness`, and device-dependent colour properties. Verify whether the configuration expects reported state as well as writes. |
| `huelightgroup` | Represents a group on a Hue bridge. | Select the bridge group with `lightGroupId` and an available Hue Service. Exposes power, brightness, supported colour controls and a scene selector. |
| `hueroom` | Represents a Hue bridge room as a group. | Uses `hueRoomName` for the Hue group label and the supported Hue group configuration and outputs. Use a separate Casa `room` when occupancy and room state machines are needed. |
| `lightwaverfaccessory` | Represents a LightwaveRF device or mood-controlled group. | Use the deployed Service and device or room identifiers. Provides `power`, optional `brightness`, and `mood` when using configured moods. |
| `kasaplug` | Represents an individual Kasa plug. | Set the deployed `host` and optional `port` or `alias`. Requires a reachable Kasa Service and exposes `power`. |
| `touchswitch` | Converts a GPIO touch input into a switch intent or event, with optional feedback and hold behaviour. | Bind `gpioTouchPin` on the hosting Casa. Choose stateful `switchProp` or stateless `eventName`. Optional feedback uses `gpioFeedbackPin`. Configure hold and debounce only where needed. |
| `sonoszone` | Represents playback and controls for a Sonos zone. | Name the `zone` and provide a reachable Sonos Service. Key interfaces include `playing`, `volume`, `muted`, playlist/track and play mode. |
| `hifi` | Hi-fi shelf control model that derives lighting colour from amplifier temperature. | Supply the temperature and colour limits appropriate to the installation. Interfaces include `power-amp-temperature`, `shelf-hue` and `shelf-saturation`. Wire actual inputs and actuators separately. |
| `sevensegmentdisplay` | Four-digit display model with brightness and an optional clock presentation. | Configure its role and bind display outputs to hardware separately. Exposes `brightness`, `digit-0` through `digit-3`, decimal points, `colon` and clock controls. |

#### Scheduling, weather and presence

| Type | Purpose | Configure and connect |
| --- | --- | --- |
| `clock` | Publishes date and time components at the chosen resolution. | Configure `resolution` and optional events. Exposes seconds, minutes, hours, day, month and year according to the clock configuration. |
| `scheduler` | Raises named events at configured times. | Supply `events` and a Schedule Service. Listeners can use the resulting event and optional value. |
| `alarm` | Scheduled alarm or reminder gated by its `ACTIVE` property. | Supply scheduled `events` and a Schedule Service. Use the security-specific types below for security system state. |
| `currentweather` | Supplies weather observations for a location. | Supply the location and Weather Service. Interfaces include temperature, feels-like temperature, wind, humidity, precipitation and UV index. |
| `last24hoursweather` | Weather Service view using the previous 24-hour period. | Uses the same location and weather property interface as `currentweather`, with a different observation period. |
| `lastweekweather` | Weather Service view using the previous week. | Uses the same location and weather property interface as `currentweather`, with a weekly observation period. |
| `simoutdoorlightsensor` | Estimates outdoor light using a schedule, location and cloud cover. | Provide position, optional `cloud-cover` input and a Schedule Service. Read `light-level` as simulated. Use the built-in schedule for this revision. |
| `btledevice` | Represents availability of a BLE device by address. | Set `macAddress` through private site config and use the BLE Service. Exposes `available`. |
| `btleeddybeacon` | Represents availability of an Eddystone beacon. | Supply the beacon's namespace/instance or configured advertisement identifiers and a BLE Service. Exposes `available`. |
| `btleibeacon` | Represents availability of an iBeacon. | Provide `uuid` and the relevant major/minor identifiers and a BLE Service. Exposes `available`. |
| `btlenearbydevice` | Represents nearby-device availability via the BLE Service. | Set the deployed `macAddress` and the BLE Service. Subscribe to `available`. |
| `btnearbydevice` | Checks nearby-device availability via the Bluetooth Service. | Set `macAddress`, optional `interval` and the Bluetooth Service. Exposes `available` and `interval`. |
| `broadbandspeedtester` | Runs a broadband speed measurement and publishes the result. | Uses an external speed test. Specify relevant timing and use the deployed trigger pattern. Exposes `download-speed`, `upload-speed`, `ping-time` and `test-result`. |

#### HomeKit representations

These Things expose selected Casa behaviour through the HomeKit integration. Place them where the configured integration can serve them and wire their members to the authoritative Casa Things.

| Type | Purpose | Configure and connect |
| --- | --- | --- |
| `hkaccessory` | Common HomeKit accessory settings used by the specialised types. | Supplies shared metadata, Service selection and manual mode options. Choose a specialised accessory for an actual device interface. Keep pairing values in private config. |
| `hkswitchaccessory` | Exposes a retained on/off switch or a stateless press. | Choose `stateless`, optional `switchProp` or `eventName`, and the intended manual-mode behaviour. |
| `hklightaccessory` | Exposes a light to HomeKit. | Select `powerProp` and supported brightness, hue, saturation or colour temperature features as applicable. Connect those members to the corresponding Casa lighting controls. |
| `hklightsensoraccessory` | Exposes a light-level sensor reading. | Bind the numeric `light-level` to the intended source. |
| `hktempsensoraccessory` | Exposes a temperature sensor reading. | Bind the numeric `temperature` to the chosen sensor. |
| `hkspeakeraccessory` | Exposes speaker mute and optionally volume. | Wire `muted` and optional `volume` to the device and set `volumeSupported` where appropriate. |
| `hkgaragedooropeneraccessory` | Represents garage door target, observed state and obstruction in HomeKit. | Use the existing supervised access integration. Interfaces include `target-state`, `current-state` and `obstruction-detected`. Verify observed state separately. |
| `hkhumidifierdehumidifieraccessory` | Represents humidity-control equipment in HomeKit. | Bind humidity and equipment state to the real device. Interfaces include `current-relative-humidity`, `active-state`, `target-state`, `current-state` and `water-level`. |
| `hksecuritysystem` | Mirrors a Casa security system's state into HomeKit. | Use the installed system's approved bindings for `current-state`, `target-state`, fault and tamper. Review the intended manual-mode interaction. |

#### Hardware, security, and other integrations

| Type | Purpose | Configure and connect |
| --- | --- | --- |
| `access` | Coordinates a door or gate's movement, access state, faults and configured control requests. | Use site-verified sensors and actuator bindings. Configuration covers opening/closing timeouts and optional simulation. Interfaces include `target`, `access-state`, movement state and outputs for the connected mechanism. |
| `housealarm` | Runs a home security state model and coordinates configured sentries. | Provide `sentries`, `mainSentry` and the site's `armModes`. Exposes `current-state`, `target-state` and fault reporting. Use existing approved site definitions as the basis for any changes. |
| `housealarmsensor` | Expresses whether a configured security sensor is currently active. | Bind the sensor input and choose `activeTimeout` for its hold behaviour. Exposes `active` and `active-state`. |
| `housealarmwiredsensor` | Interprets readings from a supervised wired security sensor. | Bind the deployed analogue reading and the panel's approved circuit parameters. Exposes `sensor-state`, activity, fault and tamper. Verify applicable input states in isolation. |
| `alarmtexecom` | Integrates an installed Texecom alarm panel. | Use the site's authorised panel connection and credentials from private config. Exposes current/target state and individual alarm, fault and connection properties. |
| `securityspycamera` | Represents a camera managed through SecuritySpy. | Use its configured `id`, Service and optional `triggerSource`. Interfaces include capture modes and actions. |
| `ipcamera` | Experimental ONVIF camera network demo. | Its endpoint and listener are fixed by the demo. It has no general site-level device configuration contract. Use an established camera integration for a new config. |
| `contactidprotocol` | Helper that handles Contact ID protocol messages. | Invoked by an integration that needs the protocol. It has no standalone Thing configuration contract. |
| `siaprotocol` | Helper that handles SIA protocol message framing and parsing. | Invoked by an integration that needs the protocol. It has no standalone Thing configuration contract. |
| `sumppump` | Models sump level, pump behaviour and monitoring. | Use the deployed level input, configured `levels` and approved pump bindings. Inspect `sump-level-state`, `pump-state` and watchdog outcomes. |
| `mcpspiadcchannel` | Exposes an MCP SPI ADC input channel. | Set `channelId`, the intended polling interval and an MCP SPI ADC Service. Key members are `reading` and `interval`. |
| `widgetlordchannel` | Exposes an input from a Widgetlords hardware channel. | Set `channelId` and provide the Widgetlords Service. Key members include `reading` and `interval`. |
| `onewirethermometer` | Exposes a temperature reading from a one-wire sensor. | Set `deviceId`, optional `pollDuration` and provide the one-wire Service on the connected Casa. Read `temperature`. |
| `mqtttopic` | Represents a single MQTT topic as Casa properties. | Set `topic` and declare the property list with the expected member names and types. The members use the MQTT Property wrapper and require an MQTT Service. |

The test-only types `tester` and `testthing` use `loadPath: "test/things"`. `tester` injects inputs and checks the resulting property/event sequence. `testthing` is a minimal synthetic Thing used to exercise configured action handlers.

## 2. Files the Casa loader consumes

Use JSON or JSON5 accepted by `src/utils/createdb.js`. Deployable source files can have a `casa` section, a `gang` section, or both, subject to the loader's existing format.

| Source location | Typical contents |
| --- | --- |
| Standalone `gang` file | Gang metadata, shared Users and service definitions, plus any shared Thing declarations. |
| `casa` section on a Casa file | Casa identity and settings. `services`, `scenes`, `things` and possibly `users` belong to that Casa's configuration. A Casa-scoped Thing starts under that Casa's address. |
| `gang` section on a Casa file | Gang association and this Casa's declarations in the shared namespace. `gang.things` supplies Things with addresses directly under `:`, even though this file tells one Casa to host them. |
| Top-level arrays such as `casaThings` and `gangThings` | Legacy forms the DB builder accepts for its supported collections. Where both forms are accepted, the builder selects the top-level array first. Follow the relevant Casa-file or standalone-gang branch of `createdb.js`. |

Without an explicit gang association, the database builder can create a gang named after the Casa with `-gang` appended. An inherited gang Service can run on each applicable Casa that lacks a same-named local declaration. Record where each definition comes from.

A Casa loads database files produced by `createdb.js`. The console can inspect and transfer configuration databases. The unified export later in this guide is a management representation with its own schema. Use separately authored runtime configs for the database builder.

### Builder and loader rules that affect reconstruction

The builder branches on the presence of `casa`. In that branch it persists Casa metadata (`name`, `type`, `displayName`, `location`, `listeningPort`) and the Casa/Gang collection arrays. An embedded `gang` selects its name and this Casa's `gangThings`, `gangServices`, `gangScenes`; it does **not** create the standalone gang DB merely because that section is present. Supply the companion gang file. Automatic gang DB creation applies when there is no gang association at all.

A standalone gang file persists `name`, `type`, `displayName`, `organisation`, `discoverable`, `publicDiscoverable`, `allowedSubscriberGangs`, `parentCasa` and its Users/Services/Scenes/Things collections. Metadata fields outside these builder lists are not automatically persisted. Top-level collection arrays take precedence over nested arrays, including an explicitly empty top-level array.

When the loader combines a per-Casa gang collection with a standalone gang collection, a same-named Thing or Service can gain missing properties by name. The existing destination properties take precedence. The merge covers properties only. Check the loaded result when using overlapping definitions, especially where children, events, priority or scenes matter.

Casa adds inherited Services where a Casa has no same-named Service. It also supplies system Services for messaging, discovery, databases, scheduling and event logging. A normal node also gets the console API and ramp Services, plus its main WebService. In the unified export, record automatic Services as generated runtime entries. Avoid naming a shared Service after a system Service.

`name`, `type`, `displayName` and `loadPath` describe a named child. When `type` is absent, the collection's base type is used. `NamedObject.require()` resolves a specialised type from `properties/`, `events/`, `things/`, etc.; `loadPath` replaces that default (for example `test/things`). These are executable JavaScript modules, not a closed declarative schema. Only use trusted reviewed types and paths. Absolute names are resolved through existing tree ownership; relative child names are usually clearer. Two different declarations at one owner/name are not two independent identities.

Startup uses `src/app.js`, not the legacy package `main` entry. `--config <dir>` chooses the runtime DB directory; `createdb.js` has no equivalent directory flag and defaults to `~/.casa-keys/secure-config`. The isolated runner in section 6 redirects the builder in its own process. It does not repurpose HOME or touch deployed DBs. `--nopeer` disables same-gang peer connections, not all network activity: discovery and the web server need separate isolation for a network-free test. Hot-state loading is distinct from a cold start and consumes the matching hot-state file from the selected config directory.


## 3. Properties and events

A Thing's property names depend on its type and configuration. `power` is common on a light, but an arbitrary Thing can declare another name. Read the deployed declarations, the Thing constructor and the resolved runtime tree to learn the actual interface. Classes such as `room` and `huelight` use `ensurePropertyExists` to add defaults. For example, `room` normally provides `day-state`, `users-present-state`, `room-state` and `BUILDING-SCENE`. `huelight` adds `power` and usually `brightness`, with other controls depending on device flags and configuration.

For a plain property, omit `type` or use `"type": "property"`. Declare `name`, `valueType` and an `initialValue` when you know the starting value. The base types are `boolean`, `number` and `string`. `writable` defaults true in the base class. Computed subclasses often set it false. `source` attaches one listener and `sources` attaches several. Use one form. The base property defaults `allSourcesRequiredForValidity` to true and `ignoreInvalid` to false. Some subclasses set different rules. Where an input can disappear, decide what should become invalid and what has a justifiable fallback. Treat validity and the last reported value as separate facts.

| Listener field | Purpose |
| --- | --- |
| `uName`, `gang` | Resolve the source Thing locally or in a named remote gang. `uName` is the Thing address. |
| `property` or `event` | Subscribe to one named member. A property provides state and can already match at entry. An event acts when raised. |
| `value`, `invert` | Match an expected value, with optional inversion in contexts that support it. Prefer explicit values where a machine needs two transitions from one property. |
| `transform`, `transformMap` | Transform incoming values in the appropriate listener or property configuration. Validate the resulting type and use simple mappings where possible. |
| `maskInvalidValue`, `maskInvalidTimeout` | SourceListener fallback controls. Use only with an explicit expected behaviour for loss and recovery. |
| `priority` | Listener-specific ordering where the property class uses it. Check the class. The direction differs from state-machine and Thing-instance priority in `topvalidproperty`. |

A plain event goes in `events` with a `name` and optional source and propagation settings. Add a named event before a state machine raises or listens for it. Specialised events are implemented under `src/events/`, including `scheduleevent`, `confirmevent`, `pushoverevent`, `serviceevent`, `smeeevent` and `whrelayevent`. `servicenodeevent` is part of the service mirror framework.

Peer mirrors carry the owner's validity on existing property notifications and snapshots, including unchanged-value notifications. A successful write alone does not make a property valid. Standalone validity changes are not separately broadcast; the mirror updates on the next existing notification or snapshot. Both endpoints must support this metadata.

### Property types in this revision

Start with `property`, `stateproperty`, `combinestateproperty` and `serviceproperty`. The specialised modules below are available in the device tree. Read the matching constructor and a deployed example before using one in a new config, especially for defaults, timing units, supported payloads and runtime dependencies.

| Property type | What it does |
| --- | --- |
| `property` | Holds or follows a typed value. The base implementation also provides transformation, validity and propagation. |
| `stateproperty` | Named states, transitions, actions and priorities. Use it for normal behaviour, scenes and overrides. |
| `combinestateproperty` | Builds a combined state string from several property values and resolves that string through the normal state matcher. `separator` defaults to `:`. |
| `modeproperty` | Builds a resting mode and mutually exclusive alternatives with active and duration controls. |
| `modelproperty` | Builds a companion `<name>-model` state machine using `modelStates` and `modelInitialState`. Subclasses can translate its actions into property outputs. |
| `andproperty`, `orproperty`, `xorproperty`, `invertproperty` | Compute Boolean results; `invertproperty` also negates numbers. Review source validity. The pinned XOR implementation checks whether at least one but not all inputs are true, so use two-input XOR or test the intended multi-input rule. |
| `topproperty`, `topvalidproperty` | Choose among sources. The former selects the first valid source in configured order using the full listener key. The latter prefers the valid listener with the smallest numeric source priority. |
| `evalproperty` | Computes an output from inputs with its configured `expression`. Use expressions from trusted, reviewed configuration. |
| `confirmproperty`, `counterproperty` | Confirm repeated inputs within a configured window, or count received updates. Review reset, polarity and uniqueness behaviour for the intended case. |
| `debounceproperty`, `delayproperty`, `latchproperty` | Filter short input changes, delay propagation, or hold a Boolean output for a minimum period. |
| `edgeproperty`, `eventproperty` | Map leading or trailing changes to configured output values, or raise an event from a value or `eventMap`. |
| `lineartransformproperty`, `quantiseproperty` | Scale a value between ranges, or map a numeric input to labelled bands. |
| `rollingaverageproperty`, `smootherproperty`, `thresholdproperty` | Average samples, limit change rate or gate numeric updates around threshold crossings. |
| `scheduleproperty` | Publishes scheduled values using the schedule service and its configured events. |
| `serviceproperty` | Bridge from a Thing to a service-owned mirror property. Configure the target integration, entity, member and data direction. |
| `gpioproperty`, `onewireproperty`, `mcpspiadcproperty` | Service-backed adapters for GPIO, one-wire and an MCP SPI ADC channel. The ADC name refers to hardware. |
| `i2cbusproperty`, `i2cproperty`, `spiproperty` | Hardware-specific bus and channel readers. Use a verified board and its deployed parameters. |
| `mqttproperty`, `pusherproperty`, `smeeproperty`, `whrelayproperty` | Integration-specific bridges for MQTT, Pusher, Smee and Webhook Relay. The pinned MQTT wrapper sets `sync` to `readwrite`. Check wrapper defaults before assuming the direction. |
| `pushoverproperty` | Outbound notification binding using the configured Pushover Service and addressing. |
| `devicepresentproperty`, `cameraproperty` | Device presence and camera integration properties. Inspect the corresponding adapter and the site's permitted scope. |

### Base member and listener reference

| Field | Default / precise meaning |
| --- | --- |
| Property `valueType` | Required unless supplied by the subclass: `boolean`, `number`, `string`. Constructor diagnostics are not a comprehensive schema validator. |
| `initialValue` | Presence sets the initial-value flag, including `false`/`0`. No value is invented when omitted. Cold start publishes a declared initial value; it is not a proof that external input is valid. |
| `writable` | Base property `true`; many calculated subclasses force `false`. Internal setters can still update these properties: this flag is not an access-control boundary. |
| `local` | Base property/event `false`, independent of the owning Thing's locality. Peering/filtering also considers ownership and source locality. |
| `cold` | Property defaults `true`; listeners are cold until a source value is known. Events start cold and clear this during cold start. |
| `allSourcesRequiredForValidity` | Base property `true`: all listeners must be valid. `false`: any valid listener suffices. No listeners is valid when validity is evaluated. |
| `ignoreInvalid` | Base property `false`; `true` bypasses the validity aggregation, not the physical loss of the input. |
| `generateNewTransaction` | Optional; if truthy a property update starts a transaction on its owner. Otherwise normal owner transaction handling applies. |
| `transform`, `transformMap` | Property/listener transforms use `$value`; expression then map. A map replaces only entries it contains. Expressions execute JavaScript in the runtime: do not accept arbitrary untrusted text. |
| `source` / `sources` | Singular replaces the plural array in the base constructor. Choose one. `uName` normally defaults to the owning Thing during source creation. |
| Listener `property` / `event` | Choose one exact name. Missing both enables an internal mirror/all-event path locally; it is not the supported cross-gang subscription form. |
| Listener `value`, `invert` | Filter against the raw source value using strict equality/inequality. Transformation does not redefine the raw matching predicate. |
| Listener `valueType` | Declare transformed output type when using `transform`, `transformMap` or `outputValues`; ordinary listeners derive it from the source. |
| Listener `outputValues` | Event-name to output-value mapping; used before transform fallback in listener delivery. Default empty map. |
| Listener `priority` | Default `0`; only classes that select by priority give it arbitration meaning. |
| Listener `ignoreSourceUpdates` | Default `false`; suppress delivery (used by write-only service bridges). |
| Listener `subscription` | Adapter metadata; includes member/source identity and listening source. Do not confuse this with authorisation. |
| `maskInvalidValue` | Optional fallback value during invalidity masking. Without one the last value can be retained. |
| `maskInvalidTimeout` | Seconds; default `-1` means no expiry. Presence of either masking option activates masking. A finite timer eventually reports invalidity if the source remains unavailable. |
| `alwaysUpdate` | Repeat updates even when the value is unchanged; default false. The configuration field remains `alwaysUpdate`; the internal Boolean is `_alwaysUpdate`, so the `alwaysUpdate()` method remains callable. |

For propagation shorthand, `ignorePropagation` specifies directions to **ignore**, not directions to permit. Thus `ignorePropagation: "public"` ignores both directions while `propagation: "public"` sends both. Member-level explicit flags take precedence where inheritance consults them. A field named `local` is not a synonym for `propagation: "private"`.

A plain event forwards occurrences, including an optional payload value, and has no base `valueType` contract like a property. State actions normally address local member names. For remote effects, wire a supported service/event bridge rather than inventing an `action.uName` field. `SourceListener` preserves causal transaction metadata; it is diagnostic lineage, not a distributed ACID transaction.

Sources: `src/property.js`, `src/event.js`, `src/sourcelistener.js`, `src/thing.js`.

### Detailed calculated-property catalogue

Each type below maps to `src/properties/<type>.js`. Read-only here means the constructor sets `writable: false`, not that every internal setter rejects writes. Timing values are seconds unless explicitly marked otherwise.

| Type | Fields, defaults, semantics and limits |
| --- | --- |
| `andproperty` | Forces Boolean/read-only/all-inputs-valid. Computes conjunction of listener values. |
| `orproperty` | Forces Boolean/read-only/any-input-valid. Computes disjunction. |
| `xorproperty` | Forces Boolean/read-only/any-input-valid. True when some but not all inputs are true; not odd-parity XOR for three or more inputs. |
| `invertproperty` | Read-only; supply `valueType`. Boolean negation or numeric sign reversal; no string inversion. |
| `evalproperty` | Read-only/all-inputs-valid; `expression` uses `$values` in listener iteration order; supply result `valueType`. Repeated equivalent listener keys can collapse inputs, so do not assume a distinct array position for duplicate subscriptions. |
| `counterproperty` | Number/read-only; set `initialValue: 0`. Default `countPositives: false` increments on every non-cold-start input. With `true`, each notification recounts the current truthy source-listener values, including cold-start notifications. Repeated notifications do not accumulate drift; ordinary event counting is unchanged. |
| `topvalidproperty` | Read-only/any-input-valid; supply `valueType`. Lowest valid numeric listener priority wins; strict `<` retains the first enumerated equal-priority input. Search starts at `99999`, so priorities at or above that value are never selected. |
| `topproperty` | Selects the first valid source in configured order. Listener lookup includes the member, matching-value discriminator and remote gang where applicable, keeping different properties on the same source distinct. Returns false when none is valid. |
| `confirmproperty` | Boolean/read-only/any-input-valid; `confirmationInputs` threshold and `confirmationTimeout` seconds. Truthy input adds its listener to the confirmation buffer; repeated input from that listener restarts its window without increasing the count. Expired entries stop contributing to the threshold. Expiry recalculates the output and publishes a change when the count drops below the threshold. Expiry while still at or above the threshold, or while already false, does not publish a duplicate update. |
| `debounceproperty` | Boolean model wrapper; required `threshold` seconds; `ignoreUnderThreshold` default `false`. False emits the first edge then holds through the threshold; true requires the input to persist before either edge is emitted. Uses a companion model and its first configured source. |
| `delayproperty` | Read-only; supply `valueType`; `delay` default `0` seconds. Queues every received update separately, not only the latest. |
| `latchproperty` | Boolean/read-only; `minOutputTime` seconds. A true input starts/restarts the minimum-on timer; false is held until that timer permits release. Supply a deliberate finite duration. |
| `edgeproperty` | Read-only; supply `valueType`; optional `leadingEdgeOutput`, `trailingEdgeOutput`. Tests current output truthiness against incoming value, not a separately stored previous input. Non-Boolean output choices need explicit testing. |
| `eventproperty` | Base property with optional `eventMap` from value to event name; without map raises the value as the event name. Does not raise during cold-start updates. Declare output events. |
| `lineartransformproperty` | Number/read-only; `inputMin`, `inputMax`, `outputMin`, `outputMax`; `floorOutput` default `false`. Linear interpolation/extrapolation, no clamp; avoid equal input bounds. |
| `quantiseproperty` | String/read-only; `quanta` maps labels to ascending numeric lower bounds after sorting. Below the lowest bound selects the first label. `bufferTimers` maps labels to dwell seconds (default 0); candidate changes cancel/restart pending buffering. |
| `rollingaverageproperty` | Number/read-only; `periods` default `5` samples, `floorOutput` default `false`. Sample-count mean, not a time-weighted average. Use positive integer periods. |
| `smootherproperty` | Number/read-only; required `rate` units/second; `resolution` default `1` value increment. First cold input is direct. Omitted `floorOutput` floors; supplying the field, even `true`, selects identity in this code. |
| `thresholdproperty` | Number/read-only; `threshold` or `thresholds`, required `buffer` in input units. Holds output at a crossed threshold while within its buffer; not a Boolean comparator. Buffers should not overlap. |
| `scheduleproperty` | Read-only; supply `valueType` and `events` schedule definitions. Requires `scheduleservice`. Selects initial value from schedule history (or single-rule shortcut), which may replace the configured initial value. |
| `modelproperty` | Read-only; supply `valueType`, `modelStates`, `modelInitialState`. Creates `<name>-model` stateproperty with `ignoreControl: true`. A singular model source without `property` borrows the first configured source; a singular action without `property` targets the public property. This is not a generic recursive rewrite of arbitrary source/action arrays. |
| `stateproperty`, `combinestateproperty`, `modeproperty` | Full configuration and lifecycle reference follows in section 4. |

### Hardware and integration property catalogue

These wrappers inherit the base/service fields, except where they explicitly overwrite them. Service-name defaults search the local Casa by service type. Host the required service where the hardware or account is reachable. Do not infer hardware support merely from a successful config parse.

| Type | Configuration and dependency |
| --- | --- |
| `serviceproperty` | Required `id`, `serviceType`, `serviceName`; `serviceProperty` defaults to property `name`; `serviceArgs` defaults `{}`; `sync` defaults `read`; supply `valueType`. See section 5. |
| `gpioproperty` | `gpioPin`; Boolean pin `state`; `direction` default `in`, exact `out` means write; `triggerLow` default false; write initial value defaults false. Requires `gpioservice`. |
| `mcpspiadcproperty` | `channel`; numeric channel `reading`; forces read; `interval` wrapper default `10000` passed in `serviceArgs`. Requires `mcpspiadcservice`. Node polling uses milliseconds and reads `subscription.args.interval`; the wrapper default is 10 seconds. A smaller requested interval reduces the current polling interval; a slower or unspecified interval leaves it unchanged. Hardware timing was not exercised. |
| `onewireproperty` | `deviceId`, `deviceType`; member defaults `state`; `sync` defaults read and `serviceArgs` defaults `{}`. Requires `onewireservice`; verify the node's actual member (e.g. temperature) and polling argument. |
| `mqttproperty` | `topic`; derives mirror id from topic; forces readwrite. Requires `mqttservice`. The member override is mistakenly named `smeeProperty` in this revision, otherwise `name`; `serviceArgs` defaults `{topic}`. Use explicit generic bridge if this wrapper is unsuitable. |
| `pusherproperty` | Required `pusherSource`; source mirror; forces read; `serviceArgs` defaults `{pusherSource}`; requires `pusherservice`. |
| `smeeproperty` | `smeeSource` defaults owner address; `smeeProperty` defaults name; args default source; forces readwrite; requires `smeeservice`. |
| `whrelayproperty` | `whRelaySource` defaults owner address; `whRelayProperty` defaults name; args default source; forces readwrite; requires `whrelayservice`. Spelling/case is significant. |
| `pushoverproperty` | `userGroup`, `msgFormat`, optional notification `priority` default 0; group mirror id is final colon segment; forces write/any-input-valid. Requires `pushoverservice`. Notification priority is unrelated to state control. |
| `devicepresentproperty` | Boolean/read-only; `host`, `interval` default 60 seconds; uses `ping`. Reachability is not authenticated occupancy. |
| `cameraproperty` | Boolean; `cctvHostname`, `cctvPort`, `cameraId`, private `userId`/`password`; direct HTTP camera integration, not generic camera discovery. |
| `i2cbusproperty` | Number/read-only; `bus` default 0, `address`, `channel`, `period` default 0.5 seconds, `precision` default 10. Requires `i2c-bus` and actual supported ADC wiring. |
| `i2cproperty` | Number/read-only; `address1`, `address2`, `channel`, `interval` default 5 seconds; optional `maxChange`, `maxIgnore`, `inputDeltaMinimum`, `outputResolution`, `floorOutput`. Presence of `inputMin` enables scaling with `inputMax`, `outputMin` default 0 and `outputMax` default 100. Uses bundled ABElectronics ADC Pi library. |
| `spiproperty` | Number/read-only; `device`, `channel`, `period` default 0.5 seconds, `vdd` default 3.3, `precisionDivider` default 1, `precisionDelta` default 0.02, `mcpDevice` default 3008 selects bus speed. Requires `mcp-spi-adc` and matching hardware. |

### Event catalogue

Each specialised type is `src/events/<type>.js`; plain `event` is `src/event.js`.

| Type | Configuration and dependency |
| --- | --- |
| `event` | `name`, optional `source`/`sources`, locality and propagation fields. Forwards matching source occurrences; callers can include payload values. |
| `scheduleevent` | Schedule fields (`rule`/`rules`, optional `value`, `active`) plus base event fields; requires `scheduleservice`, registers on cold start, raises its own name when fired. |
| `confirmevent` | `confirmationInputs` distinct listeners within `confirmationTimeout` seconds; repeated source restarts its window. When the threshold is met, it calls the inherited `raise()` method. Further input while the threshold remains met can raise another event. |
| `serviceevent` | `id`, `serviceType`, `serviceName`; `serviceEvent` defaults name; `serviceArgs` `{}`; `sync` read by default. Read/write/readwrite bridge analogous to serviceproperty. |
| `servicenodeevent` | Internal service mirror event; `serviceEventName` routes subscriber events to its owning service node. Prefer serviceevent on ordinary Things. |
| `pushoverevent` | `userGroup`, `msgFormat`, notification `priority` default 0; forces write; requires `pushoverservice`. |
| `smeeevent` | `smeeSource` defaults owner, `smeeEvent` defaults name, default args source; `sync` defaults readwrite but may be overridden; requires `smeeservice`. |
| `whrelayevent` | `whRelaySource` defaults owner, `whRelayEvent` defaults name, default args source; `sync` defaults readwrite but may be overridden; requires `whrelayservice`. |

## 4. State properties, scenes and manual override

A `stateproperty` is a state machine whose current state name is itself a property. Give each machine one concern and let several machines act on the same Thing. An occupancy machine can keep tracking the room while a movie scene controls the lamp. A temporary manual override can take precedence over both. On release, the next controlling machine can reapply what its current state calls for.

### Author a machine

1. Give the property a name, an `initialValue`, an optional base `priority`, and an array of `states`. Put an explicit initial state and its intended output in the example. Exact state names match first, then `regEx` states in declaration order, then `DEFAULT`.
2. Use `source` or `sources` on a state to define transitions with `nextState`. A matching property can trigger a transition immediately on entry. Events trigger on occurrence. `PREVIOUS-STATE` can return from a temporary detour.
3. Use `action` or `actions` for the state entry output. An action can set a property to `value`, use `fromProperty` or a source to compute its input, or raise a declared event. The runtime also supports `apply` with `$value` and `$stateDuration` and Thing-specific `handler` methods. Verify each method and expression against trusted source. By default, buffered duplicate actions within a transition are deduplicated by target name.
4. Use source or action `guards` to express a condition. Source guards and state-entry action property guards are live-watched by default. Set `active: false` for evaluation without live watching. Guards on actions nested in source, counter and timeout lists are checked only when triggered, regardless of `active`. Use explicit Boolean flags and avoid a transition loop when a property already matches on entry.
5. Use `timeout: { "duration": 30, "nextState": "inactive" }` for a timed return, with duration in seconds. The runtime also supports a property or source duration and inherited remaining time. A state can use a schedule or a counter where that represents the intent. With a scheduled transition, the named event is raised before guards determine whether to transition.
6. Verify startup, competing control, release, missing inputs and any timeout. Check the remaining timing and action-path limitations in section 9 before introducing advanced behaviour.

### Which kind of priority?

| Priority | What it decides |
| --- | --- |
| Thing or source-instance priority | Which available instance supplies a logical source within the gang. A standby instance can bow to the higher-priority active source. A different logical name describes a different Thing. |
| State-machine and state priority | Which controller can perform actions on the owning source. A state can override the machine’s base priority. Machines are still free to track their own states while another controls the source. |
| Source-listener priority on `topvalidproperty` | Which valid input supplies a property value. Smaller numbers have precedence in this implementation. |

Use distinct priority bands for normal behaviour, scenes and manual override. The numbers are local design choices. In the example below they are 10, 50 and 100, respectively. A scene or override can use `takeControlOnTransition: true` to re-evaluate control on entering a low-priority inactive state even when that state has no actions. Use `ignoreControl: true` where bypassing arbitration is intentional; it permits the action even after a failed control attempt and does not make the attempt side-effect-free. For ordinary supervised lighting, let the real controllers compete.

Use `combinestateproperty` when a behaviour genuinely depends on several current states. For example, define `day-state` and `users-present-state` independently, then derive `room-state` from both. The time-of-day logic can evolve without duplicating every occupancy transition. When defining a combined property, check the separator, state names, cold-start initialisation and the fallback case.

When using `modeproperty`, define `restingMode` and the alternate `modes`. A mode normally provides `<MODE>-MODE-ACTIVE` and `<MODE>-MODE-DURATION`, with the duration in seconds. `modeName` changes the middle segment of the generated names. Use the active control to request a mode. A timed mode normally clears its active flag while retaining the duration. A mode with `triggerOnDurationChange: true` can be retriggered through its duration, which resets after expiry. Check the deployed definition before using the generated properties.

### State-property field reference

Sources: `src/properties/stateproperty.js` and `src/state.js`. This is the shared state engine; a wrapper may force different defaults.

| Location / field | Default and behaviour |
| --- | --- |
| Property `valueType` | Forced `string`. State values can match exact names, regex definitions or DEFAULT. |
| `initialValue` | Optional; without one, cold start does not call `setState()` until a value arrives. Set an explicit state for a standalone controller. |
| `states` | Array; empty/omitted creates DEFAULT. Missing exact DEFAULT is appended even with regex states. |
| `priority` | Default 0. Each state inherits this unless it declares its own priority. An explicitly supplied property priority also marks state priority as defined, preventing parent-priority substitution. |
| `ignoreControl` | Default false; true permits actions despite arbitration loss. The normal control bookkeeping still runs. |
| `takeControlOnTransition` | Default false. When entry has no property/event actions, true uses this state's priority for a control attempt; false uses incoming parent priority if supplied, otherwise 0. |
| `allSourcesRequiredForValidity` | StateProperty defaults false; distinct from the base Property default true. State-owned listeners are shared across state definitions. This is not an assertion that every possible state input is currently present. |
| `removeDuplicates` | Default true; buffers property and event actions during immediate transition resolution, later target-name writes replacing earlier ones. Property and event buffers are separate. It does not deduplicate future unrelated transactions. |
| `globalPriority` | Default false; when propagated parent state is inherited into a child, preserves exact state names/priorities and control flags. It is not a copy of all actions, guards, regex definitions and transition logic. |
| State `name`, `regEx` | Name identifies the definition. `regEx` creates a regex matcher; its definition is also registered by name in `states` through NamedObject ownership. First regex match wins when no exact name matches. DEFAULT handles unmatched values. |
| State `priority` | Overrides base priority. Use distinct numeric bands for different controllers; larger is stronger. Negative values are allowed. |
| State `source`/`sources` | Conditions with exact property/event subscription, optional value/invert, guards, count, actions, nextState or handler. Singular normalises to an array. |
| State `action`/`actions` | Entry actions; singular normalises to array. Source, counter and timeout lists also support property, event and handler actions; their guard and delay rules are described below. |
| State `guard`/`guards` | Checked on entry: a matching guard with its own `nextState` requests an immediate transition, unless the destination is the current state name. First eligible guard wins. No corresponding source is required. Specify `value` explicitly; these are distinct from active source/action guards. |
| State `timeout` | Duration/property/source/from, actions and nextState; details below. |
| State `counter` | limit/unique/from/actions/nextState; counts marked source hits. |
| State `schedule`/`schedules` | Schedule definitions registered at state construction; callback acts only while this definition is current. |
| State `actionHandler` | Stored by the constructor but not dispatched by the inspected state engine. Use a supported action `handler`, not this field as a promise of execution. |

### Transition, guard and action semantics

A state is entered by matching the new property value. On entry Casa checks state guards, matching property sources and inherited counters; sources take precedence in the resulting immediate-transition choice. Entry actions are still considered during this process. Immediate transitions can chain, but exceeding ten nested transitions terminates the process with exit code 3; a matching input loop is a configuration fault, not a scheduler.

A property source with an explicit `value` is checked on entry against the live source property and may transition immediately. An event source waits for an occurrence. Source `nextState` wins over source `handler` when both are set. A source handler calls a method on the owning Thing with `(currentState, eventData)`; it is not routed through the action arbitration gate. `PREVIOUS-STATE` means the previous matched state's **definition name**, which may be a regex definition or DEFAULT rather than the previous raw property value.

A request to transition to the current definition's name resets its timer through `moveToNextState()`, rather than running all entry actions again. Changes matching the same regex definition do not generally re-enter it; DEFAULT-to-DEFAULT is specially reinitialised. Test dynamic/regex state names when their entry effects matter.

Guards accept `property`, expected `value` (default true for source/action property guards), `invert`, or `previousState`. Property guards inspect the **owning Thing's** property; they are not generic remote `uName` lookups. For remote context first expose a local property via a listener. All guards on one source/action must pass. Source guards and entry-action property guards default `active: true`; non-property guards are not live-watched. An active guard can re-evaluate a source or entry action when it changes. In contrast, guards on nested source/counter/timeout actions are checked once per trigger; false skips that action without registering listeners or queuing a retry.

| Action form | Meaning |
| --- | --- |
| `{property, value}` | Set an existing property on the owning source if control is permitted. No implicit remote target field. |
| `{property, fromProperty}` | Read another property on the same source. Takes precedence over action source/apply. |
| `{property, source:{uName?, property,...}}` | Use the source listener’s latest property value on entry and subsequent source updates while the state is current. All action guards must pass on each update. An active guard becoming satisfied applies the latest source value; skipped historical values are not replayed. With `active: false`, a guard change alone does not apply the action; the next source update checks it. Do not combine `source` with `delay`. |
| `{property, apply}` | JavaScript expression using `$value` (current target value) and `$stateDuration` (seconds, rounded to tenths). Evaluated when resolving actions. |
| `{event, value?}` | Raise a local named event, subject to action control; declare it in `events`. |
| `{handler}` | Entry, source, counter and timeout actions call the owning Thing method with `currentState`, subject to normal control-priority checks. Use a method implemented by that Thing. This is distinct from the source-level transition handler receiving event data. |
| `guard`/`guards` | All guards must pass. Entry-action active guards permit later re-evaluation. Nested source/counter/timeout action guards are checked at trigger time only; false skips the action while other actions and the transition continue. Singular/plural forms, default property value true and inversion are supported. |
| `delay` | Supported on state-entry actions without `source`, in seconds. Any entry action combining `source` and `delay` (including zero) logs `console.error` and is skipped, both on entry and on later source/guard updates. With guards, the delay starts when all guards pass. An active guard becoming false cancels it; becoming true again starts the full delay. Repeated true notifications do not create duplicate timers or repeat a completed action until a false/true cycle. In source/counter/timeout action lists, any `delay` field (including zero) logs `console.error` and skips that entire action. Other actions and transitions continue. |

Action handlers run before property/event output processing and before the trigger's requested transition. Handlers are not placed in the property/event deduplication buffer. A source's own `handler` remains a separate transition callback; source `nextState` takes precedence over it. An action-level guard does not guard the transition itself.

A delayed entry action rechecks its guards before execution. `active: false` guards do not start or cancel timers through live updates; a false guard at expiry still suppresses execution. Leaving a state cancels its pending entry delays, including during immediate transitions caused by matching guards, sources, counters or zero-duration timeouts, and during startup. This includes `delay: 0` when the state is left before its callback runs. Re-entering the state starts fresh entry delays; the final state in an immediate chain retains its own delays. Immediate entry actions and zero-duration timeout actions still run in their existing order, subject to control and buffering. Timeout inheritance and action buffering are unchanged. Hot start restores remaining delays and guarded-action tracking for pending actions.

### Ownership, release and tie behaviour

Controller ownership is for the **whole Source/Thing**, not separately for each property. Two machines on a Thing can therefore contend even if they write different outputs. Split independent actuators into child Things when they need independent control authority.

A new controller can take over at an equal or higher priority. An incumbent that changes its own priority retains control when it ties the highest waiting controller. The order in which contenders request control can affect which one wins a tie. Use distinct priority bands such as 10, 50 and 100 for normal automation, scenes and manual overrides.

A waiting controller takes over when the active controller drops below it. The new controller reapplies its current state’s actions asynchronously if that state is still current. It can restore its current intent without another sensor event. Allow for that delay in tests. Waiting state machines may continue tracking their inputs and states while a higher-priority controller governs the output.

This differs from same-address source-instance arbitration across Casas. `SourceBase.shouldBowTo()` uses strict greater-than priority, and a local-only source bows to a shared/global one regardless of priority. Equal-priority instance replacement should not be treated as deterministic failover policy. The preview engine's lexical tie-break is a preview rule, not proof of identical runtime ordering. Use unique priorities for redundant non-local placements and retain live owner observations separately.

### Timers, counters, schedules and startup

| Feature | Authoring contract |
| --- | --- |
| Fixed timer | `timeout: {duration: 5, nextState: "idle"}`; seconds, converted to milliseconds internally. Positive schedules, negative leaves unscheduled. Zero processes timeout actions before requesting an immediate transition, without scheduling a timer. |
| Property timer | `timeout: {property: "hold-seconds", nextState: "idle"}` reads local value when timer is set; no dedicated live listener is created for this form. Numeric strings are parsed with `parseInt`, not floating-point parsing. |
| Source timer | `timeout: {source: {property: "hold-seconds"}, nextState: "idle"}` registers a listener. Its updates can reset the timer while active. Avoid reusing that exact listener as an ordinary state source if relying on the separate reset branch. |
| Inherited timer | `timeout: {from: ["pending"], nextState: "idle"}` uses remaining time when entered from a listed state. An explicit duration/property cap can limit remaining time. Avoid combining `from` with `source`: the constructor skips source-listener creation when `from` is present. |
| Timer actions | Applied before timer transition for positive and zero-duration timeouts. `action` is normalised and `actions` is copied independently of state entry actions. Restored positive timers pass their actions to the callback before transitioning. Zero-duration timeouts process their actions synchronously before returning the immediate destination; this also applies to property, source and inherited durations resolving to zero. |
| State counter | Mark input sources `count: true`; configure `counter: {limit: 2, unique: true, nextState: "confirmed"}`. `unique` default false counts every matching hit; true counts each marked source once. Re-entering normally resets counts. |
| Counter inheritance | `counter.from` lists prior state names. Matches counted source listener identity and equal guard configuration, carrying counts for corresponding sources. Both counter `action` and `actions` are copied independently of the enclosing state's entry actions. |
| Schedules | `rule` or `rules`, `name`, `active` default true, optional `value` or ramp where supported. Uses `scheduleservice`. State schedules raise the event first and only then guard a transition. |
| Sun schedules | SunCalc names with optional colon-separated offset in seconds, e.g. `sunset:600` fires exactly 600 seconds after sunset. Add `:random` to choose a whole-second offset between zero and the signed offset, inclusive: `sunset:600:random` is 0–600 seconds after sunset; `sunset:-600:random` is 0–600 seconds before it. Zero stays at the sun time. Random offsets require integer seconds. The choice is retained for the same sun-date within the running schedule and redrawn for a new sun-date; restarting/recreating the schedule can choose again. Scheduling and initial-value calculation use the same resolved time. Random cron offsets are unsupported and rejected; ordinary cron rules are unchanged. Set the schedule service latitude/longitude for the site (defaults: London, 51.5, -0.1). |
| Cron schedules | Use the bundled node-schedule/cron-parser syntax and runtime timezone; do not assume an independent per-rule timezone option. Scheduleproperty infers an initial value from history; inspect startup separately from future triggers. |
| Ramps | Property/tester/schedule ramp configs use `endValue`, `duration` seconds, and `step` or `interval` seconds; optional `startValue`, `floorOutput` default true, `ramps` sequence, `iterations` default 1, `loop` default false. Requires rampservice. Custom `rampFunction` depends on the owner callback. Normal direct updates cancel a current ramp. |
| Cold start | Initial values are published through normal propagation; combined properties wait for non-cold sources if no initial value was given. Cold input is excluded from ordinary counterproperty event increments and tester verification; `countPositives: true` includes startup values in its current-source recount. |
| Hot start | Imported state/timers follow separate restoration paths; restoration is not equivalent to constructing the cold initial state. Current and previous regex definition references restore through the name-indexed `states` collection; the concrete property value restores separately. Restored timeouts process their actions before transitioning. Each restored delayed action uses its own queue index. An absent saved state timer is not restarted; a saved remaining duration of zero is still scheduled. Verification boundaries are listed in section 9. |

### Built-in MODE, scenes and custom overrides

Every ordinary Source creates a `MODE` modeproperty unless one already exists. Its resting `auto` mode has priority -100; its `manual` alternative has priority 100, `triggerOnDurationChange: true`, and `manualOverrideTimeout` seconds (default -1). Source-level `modes` append other alternatives. This built-in mode is additional to any custom `manual-lighting` state machine in the worked example.

`modeproperty` is a generated state machine, not just an enum. It forces read-only public value, `takeControlOnTransition: true` and `ignoreControl: true`; `globalPriority` defaults true. Each alternative priority defaults 100; `timeout` defaults -1. Generated `<MODE>-<modeName>-ACTIVE` Boolean and `...-DURATION` numeric properties use uppercased alternative names; `modeName` defaults `MODE`. Internal `<PROPERTY>-ACTIVES-POSITIVE-COUNT` and `...-ACTIVES-VALID` track exclusivity. Transitions use `settle-invalid` (0.1 seconds) and `invalid` before returning through the resting state. Activations received during settling/invalid clear competing selectors, so the last processed activation wins rather than leaving two buttons on. The 100 ms settling timer remains unchanged. The resting-mode configuration is copied before normalising singular `source`/`action` into plural arrays; generated transitions/reset actions are retained and reusing the original configuration does not accumulate entries.

Normal expiry clears active while retaining duration. Duration-triggered alternatives consume the duration back to -1 so that another equal request can be seen as a change. `setManualMode(duration)` only acts if MODE is not already manual, so it is not a general “extend active timer” command. `setAutoMode()` clears active mode flags. Nested Things treat inherited MODE specially as passive state; inspect child inheritance before adding another local MODE declaration. MODE is explicitly given propagation flags by Source even when other members are private.

A scene implemented as a priority-50 stateproperty, as below, participates in controller arbitration and has explicit active/inactive states. The separate `Scene` class (`src/scene.js`, configured in `scenes`) instead uses `sources` entries as target property/value pairs, tracks whether all match, and on true `sceneProp` (default `ACTIVE`) writes those values to resolved sources. It requires its source list; turning its active flag off is not an automatic restore of previous values. These two scene mechanisms have different release semantics. Use competing state machines for persistent scene intent and deliberate override handover.

### Worked example with three competing machines

This synthetic Casa source config lets an AI practise without hardware. Save it under a disposable name. The parent owns the three machines and their requested output. Its local lamp mirrors only that explicitly named output.

```json
{
  "casa": {
    "name": "casa-config-guide",
    "type": "casa",
    "listeningPort": 50998,
    "services": [],
    "scenes": [],
    "things": []
  },
  "gang": {
    "name": "gang-config-guide",
    "things": [
      {
        "name": "training-room",
        "type": "thing",
        "propagation": "private",
        "events": [
          { "name": "movie-start" },
          { "name": "movie-end" },
          { "name": "manual-on" },
          { "name": "manual-release" }
        ],
        "properties": [
          { "name": "occupied", "valueType": "boolean", "initialValue": false },
          { "name": "dark", "valueType": "boolean", "initialValue": true },
          {
            "name": "lighting-needed",
            "type": "andproperty",
            "sources": [{ "property": "occupied" }, { "property": "dark" }]
          },
          { "name": "requested-power", "valueType": "boolean", "initialValue": false },
          {
            "name": "normal-lighting",
            "type": "stateproperty",
            "initialValue": "off",
            "priority": 10,
            "states": [
              {
                "name": "off",
                "source": { "property": "lighting-needed", "value": true, "nextState": "on" },
                "action": { "property": "requested-power", "value": false }
              },
              {
                "name": "on",
                "source": { "property": "lighting-needed", "value": false, "nextState": "off" },
                "action": { "property": "requested-power", "value": true }
              }
            ]
          },
          {
            "name": "movie-scene",
            "type": "stateproperty",
            "initialValue": "inactive",
            "takeControlOnTransition": true,
            "states": [
              {
                "name": "inactive",
                "priority": -100,
                "source": { "event": "movie-start", "nextState": "active" }
              },
              {
                "name": "active",
                "priority": 50,
                "source": { "event": "movie-end", "nextState": "inactive" },
                "action": { "property": "requested-power", "value": false }
              }
            ]
          },
          {
            "name": "manual-lighting",
            "type": "stateproperty",
            "initialValue": "inactive",
            "takeControlOnTransition": true,
            "states": [
              {
                "name": "inactive",
                "priority": -100,
                "source": { "event": "manual-on", "nextState": "forced-on" }
              },
              {
                "name": "forced-on",
                "priority": 100,
                "source": { "event": "manual-release", "nextState": "inactive" },
                "timeout": { "duration": 30, "nextState": "inactive" },
                "action": { "property": "requested-power", "value": true }
              }
            ]
          }
        ],
        "things": [
          {
            "name": "lamp",
            "type": "thing",
            "propagation": "private",
            "properties": [
              {
                "name": "power",
                "valueType": "boolean",
                "writable": false,
                "source": { "uName": ":training-room", "property": "requested-power" }
              }
            ]
          }
        ]
      }
    ]
  }
}
```

Expected behaviour to confirm in the harness:

| Input | Expected lamp power | Controlling machine |
| --- | --- | --- |
| Occupied while dark | On | Normal lighting |
| Raise `movie-start` | Off | Movie scene |
| Raise `manual-on` | On | Manual override |
| Raise `manual-release` while the movie continues | Off | Movie scene |
| Raise `movie-end` while the room is still occupied and dark | On | Normal lighting |
| Mark the room empty | Off | Normal lighting |

### Device MCP tools and manual console commands

When configured, the device MCP service accepts JSON-RPC at `/mcp` by default. These commands use the existing Console API framework: the real Casa, gang or source is paired with its API object, and MCP invokes the corresponding command. Existing MCP authentication applies. This is a device interface, not a Casa Cloud implementation.

| MCP tool | Arguments and behaviour |
| --- | --- |
| `casa.get_control_status` | `{uName, casa?}`: read current MODE, controller identity/state, live manual countdown and expected return to auto. |
| `casa.set_mode_manual` | `{uName, casa?, duration?}`: enter manual mode; positive finite seconds when supplied, otherwise the configured default. An already-active manual override is unchanged. |
| `casa.renew_manual_override` | `{uName, casa?, duration}`: replace the remaining time of an active manual state with this many positive finite seconds from now. Repeating the same duration restarts its timer. |
| `casa.release_manual_override` | `{uName, casa?}`: clear only the manual active flag and duration. Other modes remain intact; release does not guarantee auto if another mode takes control. |
| `casa.export_config` | `{scope: "casa" \| "gang"}`: export local stored database documents, database name and revision. |
| `casa.preview_config` | `{options}`: invoke the existing configuration preview command with its documented options/patch format. |
| `casa.deploy_config` | `{scope, expectedRevision, docs}`: replace one local configuration database using edited export records and the current revision; validate and back up before atomically replacing the database file. |
| `casa.restart` | `{casaName}`: request restart of this endpoint's Casa process using its exact name. This does not reboot the Pi. |

Existing `casa.get_named_object_tree` and `casa.set_property({uName, property, value})` remain available. Property writes invoke the paired `setProperty` API command and retain MCP source attribution. Reading the runtime tree and exporting stored configuration are distinct operations.

#### Explain control in human terms

Control status returns identity/display name, `observedAt`, `mode`, `modeValid`, `timingAuthority`, and controller identity/state without numeric priorities. `manualOverride.status` is `inactive`, `timed`, `indefinite` or `unknown`. Timed status includes `remainingSeconds`, rounded up from the owner’s published expiry, and UTC `endsAt`. It never presents the configured duration as a live countdown.

`returnToAuto.status` is `already_auto`, `expected`, `not_scheduled` or `unknown`. A timed mode with published MODE-RESTING-STATE equal to auto supplies `expectedAt`: manual expiry followed by settling, provided another mode or override does not intervene. Suitable wording is “The room is in manual mode; automatic control is expected to resume in about two minutes.” Unknown timing must remain unknown. Local and peer sources use MODE-EXPIRES-AT and MODE-RESTING-STATE through generic property reads. Missing or invalid/cold state or expiry metadata yields unknown timing.

The four manual-control/status tools route to the hosting Casa through its Console API, including for compound members that have no PeerSource at the gateway. Supply `casa` from discovery when visible object ownership or an ancestor cannot identify the host. Status is read on the hosting Casa rather than from a potentially stale gateway mirror. A remotely obtained owner-local observation reports `timingAuthority: "local"`; this field describes the observation source, not the network path. Both the gateway and hosting Casa need compatible handlers. No PeerSources or subscriptions are created.

The three MCP manual-write tools require valid MODE and manual duration/active properties on the target and return `{ok: true, completed, controlStatus}` in text and structured content. Shared `SourceBaseConsoleApi` commands use generic property reads/writes. Renewal writes the duration with `forceUpdate: true`, including equal durations, without accessing the owner’s state machine. Concrete type and locality do not gate these commands. The hosting Console API observes mode processing for up to one second; `completed: false` means completion could not be observed. Missing or invalid/cold expiry metadata yields unknown timing and cannot confirm renewal completion. Do not automatically repeat renewal because of that observation limit. Acceptance and observed mode do not confirm physical outputs.

Mode properties publish read-only `<NAME>-EXPIRES-AT` (UTC epoch milliseconds) and `<NAME>-RESTING-STATE`, following the mode's propagation settings. An expiry of -1 means no active mode timer. Renewal publishes the new deadline; release/expiry clear it; settling timers are excluded. Hot start republishes the restored deadline. Read these generic properties for local and peer timing, rather than inspecting owner timers.

#### Manual console commands

At the selected source's console-command scope:

| Console command | Paired Source Console API method |
| --- | --- |
| `getControlStatus` | `getControlStatus` |
| `setManualMode [seconds]` | `setManualMode` |
| `renewManualOverride <seconds>` | `renewManualOverride` |
| `releaseManualOverride` | `releaseManualOverride` |

`getControlStatus` takes no arguments and returns the control-status object described above. The three manual-write commands support `--help` and `--usage`; supplied durations must be positive finite seconds. They retain their command success/error replies. MCP uses the hosting Console API’s `applyManualControl` operation to invoke those commands and add bounded observation and control status. Entering manual mode does not itself set a device output.

#### Editing and deploying configuration

Export the appropriate local database, edit its records, deploy using the exported revision, then separately request restart when ready. Preserve each unique `_id`, its `_collection`, and the target's identity record. Raw exports may contain configured credentials; they are not the sanitised unified model in section 7 and must not be inserted into this guide.

Deployment uses the existing `replaceDb` Console API. For one database, it waits for earlier queued database operations, checks `expectedRevision` against the current records, validates and reloads a complete staged file, and saves a private backup before atomically replacing the live file. The existing database wrapper is retained, so console clients continue to use the current store. Overlapping replacements and new reads or writes through that wrapper are rejected while replacement is in progress; retry after it finishes. A stale revision requires a fresh export and review before redeployment.

A failure before the file swap retains the previous database. An error after the swap reports that replacement committed and requires readback and durability verification before retrying; it does not blindly restore an older backup. Success returns the new revision, backup path, `restartRequired: true` and `appliedToRuntime: false`. Deployment neither hot-applies nor automatically restarts, and it does not distribute files to other Pis. Preview uses its own patch schema; it is not full validation of exported database records.

Two-database replacement remains sequential, not a single transaction: if the second fails, the first remains committed. The write exclusion covers Casa operations sharing the database wrapper within one process. Separate processes and external utilities editing the same files are not coordinated; avoid running those concurrently with deployment.

Restart respects `ignoreRestart` and sends acceptance before invoking the existing process-exit command. A supervisor must relaunch Casa; acceptance does not confirm recovery. MCP also excludes overlapping deployment/restart requests within its service. Backups and structural/readback checks do not establish that the configuration will start or operate hardware correctly.

### Building scenes through MCP and the console

Casa owns the scene state. HomeKit can invoke a single Boolean scene selector instead of issuing an unrelated batch of device-property writes. Building `SCENE` is a `modeproperty`; room `BUILDING-SCENE` state properties follow it and can define different outputs for each room. Scene state machines have their own states and control priorities: selecting a scene does **not** require manual mode. Configure a HomeKit scene-selector accessory with `invokeManualMode: false` when it should not independently request manual control.

The four tools use the existing paired Console API framework, via `BuildingConsoleApi`. Matching commands live in `BuildingConsoleCmd` and operate at the selected building's console scope.

| MCP tool | Arguments | Console command | Result |
| --- | --- | --- | --- |
| `casa.list_scenes` | `{uName}` | `listScenes` | Scene names, configured default durations, and current `sceneStatus`. A default duration of -1 means no timeout. |
| `casa.get_scene_status` | `{uName}` | `getSceneStatus` | Current building selection, expiry and observed room control. |
| `casa.set_scene` | `{uName, scene}` | `setScene <name>` | Select the named scene through its Boolean selector; return `{ok, completed, sceneStatus}`. |
| `casa.release_scene` | `{uName}` | `releaseScene` | Clear the building's configured scene selectors; return `{ok, completed, sceneStatus}`. |

All four console commands support `--help` and `--usage`. Unknown scene names and unsupported targets return errors. BuildingConsoleApi uses generic SCENE and selector property reads/writes for local buildings and peer mirrors. Scene names are case-insensitive. The room's separate `scene-state` cycling mechanism is outside this tool contract.

Set and release leave building and room manual overrides unchanged. Selecting an already active scene does not renew its timer. Both transports observe the requested state for up to one second; `completed: false` means it was not observed within that window. Poll scene status afterwards. Selection or completion is not confirmation that physical outputs have updated. Release allows the remaining state machines to compete; it does not force auto or clear a manual override.

`sceneStatus` contains `state`, `selectedScene`, `valid`, `settling`, `observedAt`, `timingAuthority`, `expiry` and `rooms`. Expiry is `timed` with live `remainingSeconds` and UTC `endsAt`, `indefinite`, `inactive` or `unknown`. It does not confuse the settling timer with a scene's expiry or infer authoritative timing from a peer copy.

The observed rooms include each room's scene, MODE, controller identity/state and `sceneHasControl`. For a local valid room scene property, that flag compares the actual controller with BUILDING-SCENE; unknown/peer control is null. This supports “Movie is selected for the building; the lounge is in manual mode.” The list is derived from visible runtime objects referencing the building, not a guarantee that all remote rooms are reachable or following the scene.

### Discovering and controlling objects across Casas

Use `casa.discover_objects` to discover objects across the gateway and its known peer Casas in one parallel request. Results are grouped by hosting Casa in `casas`; each entry contains `objects` or an `error`. `complete: false` means at least one host failed or timed out. Optional `timeoutSeconds` is 1–30 seconds, default 5. Late replies do not revise the returned result.

Discovery includes local compound members without adding PeerSources or subscriptions. Records contain `uName`, `parent`, `name`, `displayName`, `type`, `local` and `active`, without property values or configuration. Bowed instances are inactive. The matching Casa console command is `discoverObjects`.

Use the returned Casa name and object address with `casa.describe_thing({casa, uName})` for children/configuration, `casa.describe_source_state({casa, uName})` for current values/validity, or `casa.set_property({casa, uName, property, value})` for writes. Without `casa`, routing uses visible object ownership or the nearest visible ancestor. Supply the host explicitly when that cannot identify the intended owner. Descriptions may include private configuration.

Local requests use the paired Console API; remote requests use the hosting Casa's Console API over the existing peer Socket.IO connection. Both endpoints need compatible handlers. Management requests time out after 30 seconds and are not automatically replayed after reconnect. A timed-out write has an unknown outcome: read back before retrying.

Building scene tools also accept explicit `casa` routing; without it they use the generic mirrored-property interface. All four manual-control/status tools accept optional `casa` and route to the hosting Console API for validation, generic writes and status observation, including targets without a gateway mirror. Configuration deployment/restart remain local to the endpoint; discovery does not extend their scope.

### Choosing a tree view

`casa.get_named_object_tree` returns the tree once in `structuredContent`, with a short text summary. Read the structured result, not JSON parsed from the text. Omitted `uName` or `uName: ":"` requests the root; a named address scopes the query.

Use `view: "compact"` for everyday inspection. It retains Things, peer sources, properties, events and grouping nodes, including visible local compound members. It excludes source listeners, state nodes, services, databases, users and their subtrees. Nodes retain identity, type, display name and exported value/valueType/writable/valid/cold fields. Configuration and controller bookkeeping are omitted; nested current values are preserved.

Omitting `view`, or specifying `view: "full"`, returns the full export for configuration inspection and debugging. Requesting an excluded root in compact view returns an error directing the caller to full view. Neither view is paginated. Without `maxBytes`, existing queries remain unchanged and have no byte limit; large property values can still produce large responses. Scope the query where possible. A tree query does not fetch remote local-only members absent from the gateway; use object discovery and owner-side reads for those.

Use optional `maxBytes` with either view to limit the complete JSON-RPC success body, including its envelope and text summary, measured as serialized UTF-8 bytes rather than characters. It must be a positive safe integer (1–9,007,199,254,740,991). A response exactly at the limit succeeds; a larger response returns an explicit size error stating the required bytes and requested limit, with no tree or partial result. Choose a smaller subtree, use compact view, or increase the limit. Error replies are not subject to this limit, so even a very small allowance can return a readable error. The tree is built before measurement: this limits the success reply, not export memory or processing time.

For example, `casa.get_named_object_tree({uName: ":lounge", view: "compact", maxBytes: 262144})` requests the complete compact lounge subtree only if its success body fits within 256 KiB.

HO's Service capability mapping must include optional `view` and `maxBytes` arguments to request compact results and a byte limit respectively. This does not require an OAuth reconnection. Full exports and some property values can contain sensitive information; do not treat either view as a general redaction boundary.

## 5. Connect Things to Services

Put a Service declaration in the Casa that can reach the relevant integration. A supported shared Service can instead be declared in the gang config, with the loader instantiating it under participating Casas. Check the actual host for a device-bound Service before assigning any Thing placement.

A generic `serviceproperty` requires an `id`, `serviceType`, `serviceName` and `valueType`. It can also set `serviceProperty` when the mirror name differs from the Thing property name, and `serviceArgs` when the adapter needs additional parameters. Use the service’s resolved name and verify the adapter-specific entity identifier. `sync` determines direction:

| Value | Purpose |
| --- | --- |
| `read` | Report the Service’s mirror state to the Thing. This is the generic default. |
| `write` | Send the Thing’s changes to the Service. A write-only mirror does not provide input updates to this property. |
| `readwrite` | Send the Thing’s changes and receive state reports. |

The bridge derives a Service mirror address from the service name, service type and normalised entity ID. Prefer existing adapter wrappers when they match the device. The Service queues outbound work and can coalesce related changes from the same transaction. A configured action, dispatch, and device feedback are different observations to check when a change involves hardware.

Supply site identifiers and credentials through the site's private configuration. In examples, use synthetic IDs. `secureConfig` in the legacy DB builder can load additional private configuration. A `$localConfig` marker from the model export is a reference for an export consumer, with resolution required before that value could be used by the legacy runtime.

### Service dispatch and dependencies

Service nodes lazily materialise from requested mirror names. `serviceName:serviceType-id` removes hyphens from the supplied id, and wrapper types may further normalise addresses/topics before that. Check for identifier collisions. `deviceTypes` on the service maps the mirror type to a node constructor; `Service.createNode()` loads from `services/nodes` unless an explicit load path is supplied.

Service defaults: `local: true`, `propagateToChildren: false`, `ignoreChildren: true`, `localThings: true`, `optimiseTransactions: true`, `queueQuant: 100` milliseconds and `queueRetryLimit: 5`. Same-node, same-transaction, same-action changes can merge before dispatch. Queuing serialises dispatch opportunities, not completion of external calls; a node's `transactionReadyForProcessing()` must gate protocols requiring one in-flight request. `serviceArgs` travels in subscription metadata. An outbound request is not proof of physical actuation; observe device feedback where available.

Implemented integrations include GPIO, one-wire, MCP SPI ADC, Widgetlords, MQTT, Hue, Kasa, HomeKit, Sonos, LightwaveRF, Bluetooth/BLE, weather, camera/SecuritySpy, Pushover/Pushcut, Pusher, Smee and Webhook Relay. Their constructor and node fields remain adapter-specific. The property/event tables cover every top-level configurable module in those two directories at this revision; they do not claim every third-party device or Thing subclass has been tested. There is no implemented `smhubservice` in this revision.

Cross-gang interest is an exact `{gang, uName, property}` or `{gang, uName, event}`. Discovery resolves a serving Casa, a session subscribes, and property subscriptions send a current-value snapshot then matching updates; events only forward occurrences. Duplicate server-side subscriptions are reference-counted. Disconnect invalidates affected sources and discovery/resubscription handles transient recovery. Same-gang peer formation currently accepts LAN-tier discovery only; cloud bearer support elsewhere does not change that rule. Cross-gang receiving sessions are subscription-oriented and do not register general write-command handlers. Login currently checks target gang, not authenticated organisation membership; declarations such as organisation or subscriber lists are not proof of enforcement on this path.

Sources: `src/service.js`, `src/servicenode.js`, `src/properties/serviceproperty.js`, `src/events/serviceevent.js`, `src/peergang.js`, `src/peergangcasa.js`, `src/casa.js::casaUp`.


### Service audits and power correction

Services can compare Casa's model with fresh device readings. `AUDIT-ENABLED` and `AUDIT-CORRECTION-ENABLED` are writable Boolean properties, configurable with `initialValue` and private propagation. The framework defaults are audit enabled and correction disabled; `auditEnabled` and `auditCorrectPower` also supply their initial values. Runtime property changes do not rewrite configuration, and imported/restored values can override initial values.

| Property | Effect |
| --- | --- |
| `AUDIT-ENABLED` | False cancels scheduling and invalidates an active audit. Re-enabling after startup schedules a fresh pass after `queueQuant`. |
| `AUDIT-CORRECTION-ENABLED` | True permits supported power corrections. Changing it invalidates pending comparisons/corrections. False leaves read-only auditing active; already-sent commands cannot be recalled. |

At the service console, use `set AUDIT-ENABLED false` or `set AUDIT-CORRECTION-ENABLED true`; MCP can use the generic property-write tool with the service address and Boolean value. Site configurations may set both initial values to true; this is a site choice, not the framework default. Check the running properties before assuming correction is enabled.

The first audit is scheduled after `queueQuant` once the service is ready. `auditInterval` defaults to 1800000 ms (30 minutes), measured after the previous pass finishes. `auditReadTimeout` defaults to 10000 ms per device including queue delay. Overlapping audits are rejected. Restart starts a fresh schedule; audit timers are not restored from hot-start snapshots.

Kasa plugs support fresh power reads. Hue supports individual lights and groups; groups obtain current membership and read each light with `queueQuant` spacing. The group's last requested action is not evidence of current output. Off lights' retained brightness/colour settings are not compared as displayed output. Hue brightness maps percentages using `Math.floor(percent * 254 / 100)`; saturation uses 255. Thus brightness 100% compares with 254, while saturation 100% compares with 255.

Reports are available as `service.lastAudit` and through the audit callback. Detailed reports use `console.log`, so they are excluded at the normal info logging level. Entries identify service/device/property and group member where applicable, with `modelValue`, device-unit `reportedValue`/`comparisonValue`, and `matched`, `different` or `unverified` status. Invalid/cold values, missing or unreachable readings, timeouts and model changes during a read remain unverified. An audit is an observation over time, not an atomic snapshot. Unsupported Services report no supported mapped devices.

Correction supports Kasa power and Hue individual/group power only. It never corrects brightness or colour, aligns the model to the device, or changes manual/scene state. A group correction sends one power command and verifies every member against fresh membership/readings. Conflicting overlapping group intentions are a configuration error; no overlap arbitration is provided.

Queued corrections recheck the model before dispatch; stale work is discarded. Model changes during an in-flight write/readback produce a superseded result rather than verification. Correction outcomes are `verified`, `different`, `superseded` or `unverified`; the original differences remain in the report. Timeout means unknown outcome, not confirmed failure. There is no immediate retry; a subsequent audit can reassess drift.

Normal control remains asynchronous. `waitForCompletion` defaults to false, allowing interval-paced parallel calls. Set it true only where the adapter needs completion gating: the next dispatch then waits for the callback and minimum queue interval. Accurate callbacks are required; a missing callback leaves the queue waiting, even after an audit timeout. Correction does not require this option. Independent device requests may execute out of order, and submitted commands cannot be recalled.

### Cloudflare tunnel and hosted Casa Home OAuth

The optional `cloudflaretunnelservice` runs the installed cloudflared executable through `cloudflared@0.7.3`; `binaryPath` selects the executable. Supply parameters rather than configuration-file paths. Use either a remotely managed tunnel's `token`, or locally managed `credentials` (AccountTag, TunnelID, TunnelSecret) plus ordered `ingress` rules ending with a catch-all. Preserve required `originRequest` settings. These modes are mutually exclusive.

Casa generates a private temporary configuration (0700 directory, 0600 file), starts/stops the connector with Casa, retries after exit and removes the file on normal cleanup. Defaults are `enabled: true`, `restartDelay: 10000` ms and `stopTimeout: 5000` ms. Abrupt termination can leave the temporary file. Credentials in source configuration and backups remain sensitive; general exports are not redacted. Install the wrapper and executable before starting Casa, and avoid a competing independently managed connector when Casa owns the lifecycle.

The hosted [Casa Home plugin](https://chatgpt.com/plugins/plugin_asdk_app_6b083772da00819195e1fa40d950e8f5) connects to `https://casa.collin.me.uk/mcp`; the tunnel's local origin is `http://localhost:8047`. Its OAuth configuration uses a user-defined Auth0 public client, PKCE, token-endpoint authentication method `none`, and no client secret. Discovery supplies the authorize/token endpoints; the selected scopes are `openid`, `profile`, `email` and `offline_access`.

Register the callback displayed by the hosted connection in Auth0's Allowed Callback URLs. For this Casa Home connection it is:

```text
https://chatgpt.com/connector/oauth/bUwIGLgSzjsZ
```

A future connection may display a different callback. The MCP URL is the resource endpoint, not the callback; a desktop client's loopback callback is not interchangeable with the hosted callback. Connect and sign in through Casa Home. No additional local Casa MCP entry is needed. Cloudflare transports requests, Auth0 issues tokens, and Casa validates them; this does not configure Cloudflare Access or Cloudflare Managed OAuth. Unauthenticated MCP requests should return 401.

See the [tunnel service reference](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/docs/cloudflare-tunnel-service.md) for configuration details. This guide covers device-runtime connectivity; Casa Cloud is separate.

## 6. Validate before using a config

- Parse the exact JSON or JSON5. Resolve expected Thing, property and event names, allowed value types, host and Service dependencies. Check duplicate names in the same owning scope and deliberate same-address placements on different Casas.
- Compile in a disposable configuration environment. From `src`, `node utils/createdb.js <file>` writes configuration databases. Build both the standalone gang config and the Casa config when the Casa refers to a separate gang file. For the synthetic case, the companion gang input can be `{"gang":{"name":"gang-config-guide","type":"gang","displayName":"Guide test gang"}}`. Use an isolated Casa name and port, and a disposable environment in which the builder’s default private configuration directory is separate from the deployed databases. Use `node app.js --nopeer --logs error casa-config-guide` on that test environment. Keep the working site out of the test.
- For automated scenarios, add a `tester` Thing with `loadPath: "test/things"`, a `targetUnderTest`, a `sources` array for observed properties/events, a `testRun`, and `testCases` containing `driveSequence` and `expectedSequence`. Drive properties with `property` and `value`, or raise a declared `event`. Give successive handovers enough time to settle. For the example above, observe `:training-room:lamp` / `power`, and test scene release, override release, and timeout in separate cases.
- To author expectations, set `generateExpectedOutput` to the 1-based case number, run capture mode, and review what the output means. Outputs from a common transaction can become a `simultaneous` block. Verification uses the declared block to tolerate ordering differences among its members. The matcher checks source, member and value. It does not independently assert transaction IDs. Remove the capture flag for verification and use a run deadline when automating the harness.
- Check the intent against observed behaviour. A passed schema check shows that the format is consistent. A harness trace shows what the runtime actually did with those inputs.

Append this second Thing to the synthetic file’s `gang.things` array to exercise the complete handover. The value in each `expectedSequence` item is a prediction to verify in Casa.

```json
{
  "name": "training-room-tester",
  "type": "tester",
  "loadPath": "test/things",
  "targetUnderTest": ":training-room",
  "sources": [
    {
      "uName": ":training-room:lamp",
      "property": "power"
    }
  ],
  "testRun": {
    "testCases": [
      1
    ]
  },
  "testCases": [
    {
      "name": "Scene and manual override handover",
      "driveSequence": [
        {
          "property": "occupied",
          "value": true
        },
        {
          "wait": 1,
          "event": "movie-start"
        },
        {
          "wait": 1,
          "event": "manual-on"
        },
        {
          "wait": 1,
          "event": "manual-release"
        },
        {
          "wait": 1,
          "event": "movie-end"
        },
        {
          "wait": 1,
          "property": "occupied",
          "value": false
        }
      ],
      "expectedSequence": [
        {
          "source": ":training-room:lamp",
          "property": "power",
          "value": true
        },
        {
          "source": ":training-room:lamp",
          "property": "power",
          "value": false
        },
        {
          "source": ":training-room:lamp",
          "property": "power",
          "value": true
        },
        {
          "source": ":training-room:lamp",
          "property": "power",
          "value": false
        },
        {
          "source": ":training-room:lamp",
          "property": "power",
          "value": true
        },
        {
          "source": ":training-room:lamp",
          "property": "power",
          "value": false
        }
      ]
    }
  ]
}
```

### Reproducible isolated example

The full three-case runner and companion files are in Casa Codex’s source checkout. This repository guide contains the inline introductory case and tracks these companions:

- `examples/configuration-authoring/competing-machines.json`: synthetic room and tester, with three cases.
- `examples/configuration-authoring/gang.json`: standalone gang metadata needed by the builder.
- `examples/configuration-authoring/run-isolated.js`: bounded test driver.

From repository root:

```sh
node src/docs/examples/configuration-authoring/run-isolated.js
node src/docs/examples/configuration-authoring/run-isolated.js capture 1
```

The runner creates a fresh OS-temporary directory, redirects only the DB builder's constructor destination in its child process, and launches the actual `app.js --nopeer --logs error --config <temporary-db>` path. In the runtime child it replaces only WebService `startListening` and discovery `coldStart` with no-ops. It keeps the real loader, object tree, state machines, timers, source/property propagation and tester. No site configs, hardware bindings or credentials are used; no production source file is patched. Each child has a 90-second deadline. It prints the evidence directory and preserves DBs and logs there for inspection. This verifies local behaviour, not HTTP, discovery or hardware integration.

The inline testcase above remains the introductory handover case. The companion tester uses `testRun.testCases: []` and adds (2) manual override expiring after its real 30-second timeout to unoccupied normal state, and (3) occupancy changing while the movie scene controls the lamp, followed by manual release, scene release and a fresh occupancy change. Expected sequences are authored from intent, then checked against capture and verification; capture mode is not a pass/fail test.

Tester reference (`src/test/things/tester.js`): `targetUnderTest` defaults to the tester's own address; observed `sources` default to that target. `driveSequence` entries accept `target`, property/value or ramp, event, and `wait` seconds before an input. Expected entries use source/property-or-event/value; source defaults to the target. `settleTime` defaults to 3 seconds before every case. `testRun.delayStart` is seconds; otherwise startup delay depends on peer mode and loader settle time. `testCases` selection is 1-based, `[]` means all. `preAmble`/`postAmble` wrap first/last selected cases; named `testSteps`/`testCase` references compose subsequences. Keep sequences nonempty and references acyclic.

`generateExpectedOutput` selects capture mode by **field presence**, even if its value is false or zero; set a valid 1-based number and remove the field afterward. Capture exits after 15 seconds of output inactivity, not necessarily after a long pending timer. Choose capture scenarios accordingly. Verification ignores cold-start updates, exits on unexpected output or invalid observed source, and checks that the drive sequence has completed when final expected output arrives. Missing output can leave it waiting indefinitely, hence the external deadline. `simultaneous` is a bounded reordering window, not a transaction-ID assertion. Transaction IDs are printed, and capture uses them for grouping.

## 7. Rebuild the unified deployment model

**Model convention, not runtime configuration:** `preferredCasa`, `instances`, `hostCasa`, `definitionRef`, `$localConfig` and schema `0.1` belong to the supplied guide's unified deployment representation. They are not consumed as such by `createdb.js` or the runtime. Compatibility with the separate ChatGPT Library schema beyond these stated conventions remains unverified. Do not silently promote these conventions into a new authoritative schema.

Use the actual, authorised deployment config directory. Read JSON or JSON5 inputs for the target deployment and retain its own file list. Keep deployment inputs separate from test fixtures.

1. **Index by gang.** Read explicit gang declarations and Casa-to-gang associations. Apply the loader’s derived `<casa-name>-gang` convention where the input supplies no association. Each gang record has `root.uName: ":"`, a `root.children` map and `sharedServiceDefinitions`. Keep standalone gang metadata under `definition` and per-Casa gang metadata under that Casa’s `gangDeclaration`.
2. **Place the enumerated objects.** Put each Casa and each logical gang Thing under `root.children`, keyed by absolute `uName`. Keep gang Users and shared Scenes at that level if they are declared there. A Casa node owns its `children` for Casa-scoped Things, Users, Scenes and hosted Services. Use the runtime’s membership and array precedence rules. Preserve source file and JSON Pointer on each declaration. Explicit `local` overrides and implicit defaults must be distinguished. Nested children inherit host placement but retain their own locality and config. Never merge equal textual addresses across different gangs.
3. **Preserve each Thing placement.** Put each declared root Thing placement in the logical Thing's `instances` map under its `hostCasa`. Include its `kind`, `uName`, `hostCasa`, effective `local`, `sourcePriority`, source reference, and its original sanitised `config`. Move the `things` array into `children` keyed by the children's absolute addresses on that placement. Keep property/event arrays, state priorities, actions, references and propagation with the original definitions. Keep one placement per source declaration and preserve its owning Casa. If two declarations map to the same gang/uName/hostCasa key, report a conflict or preserve both as provenance records: the sample host-keyed map cannot represent both by overwriting one. Keep raw declarations separate from effective loader-merged definitions. A local-only placement remains distinct from the non-local placement with the same name.
4. **Record normal hosting.** Honour an explicit valid model-level `preferredCasa` that resolves to a placement. Otherwise choose the sole non-local instance, or the unique highest-priority non-local instance when several are configured. Leave the preference unresolved when none is eligible or when the highest priority ties. Record the currently live instance separately if an authorised runtime observation is available.
5. **Resolve shared Services.** Represent each shared Service definition once. Under each applicable Casa, create a hosted Service node with `hostCasa` and a `definitionRef` to the shared definition. A local same-name declaration wins on that Casa for Services the loader handles this way. Check the effective configuration before flattening same-named per-Casa gang additions. Surface any remaining ambiguities.
6. **Export strict JSON and keep connection values private.** Store secret and site-local values as `$localConfig` references containing the source file, JSON Pointer and reference kind. Escape `~` as `~0` and `/` as `~1` in JSON Pointer segments. Use sorted file iteration for a reproducible export and preserve semantic array order. Runtime-created Services and inferred property instances are separate observations, so preserve what the deployment files explicitly describe.
7. **Verify coverage and write separately.** Check that every input declaration maps to an output node or shared definition, all host and definition references resolve, locality survives at each placement, and configured priorities and observed runtime state remain distinct. Check for credential leaks in the export. Compare input file hashes before and after to confirm the reconstruction used them read-only.

For example, a logical entry in the resulting model can look like this:

```json
{
  "kind": "Thing",
  "uName": ":training-room",
  "preferredCasa": ":casa-config-guide",
  "instances": {
    ":casa-config-guide": {
      "kind": "Thing",
      "uName": ":training-room",
      "hostCasa": ":casa-config-guide",
      "local": false,
      "sourcePriority": 0,
      "source": {
        "file": "guide/training-room.json",
        "pointer": "/gang/things/0"
      },
      "config": { "name": "training-room", "type": "thing" }
    }
  }
}
```

The example abbreviates the `config` and `children` from the full room definition. A real export retains those fields as described above. Store the complete model as one portable JSON export. A potential Firestore representation can use the gang as the model boundary with individually addressable objects and placements; this is a design recommendation, not a verified Casa Cloud storage contract.

## 8. Source of truth

- [State machine guide](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/docs/state-machine-guide.md), [state implementation](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/state.js), and [source control](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/source.js)
- [Thing composition and propagation](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/thing.js), [property types](https://github.com/ricol99/casa/tree/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/properties), and [event types](https://github.com/ricol99/casa/tree/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/events)
- [Service framework](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/docs/service-framework.md) and [peer transport](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/docs/peer-gang-transport.md)
- [Database builder](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/utils/createdb.js), [loader](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/loader.js) and [test harness authoring](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/docs/test-harness-authoring.md)
- [Console/MCP contract](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/docs/console-api-contract.md), [MCP implementation](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/services/mcpservice.js), [source API](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/consoleapis/sourcebaseconsoleapi.js) and [manual console commands](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/consolecmds/sourcebaseconsolecmd.js)
- [Building scene API](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/consoleapis/buildingconsoleapi.js), [building scene commands](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/consolecmds/buildingconsolecmd.js), and [mode implementation](https://github.com/ricol99/casa/blob/04d3cbb56da7a029b6fa1798515b36d06d159d31/src/properties/modeproperty.js)
- [Unified deployment model](https://chatgpt.com/library?file_id=libfile_fde3_f-22955afa02ac8191add8a84e9ff63733_d255a173e45881918045ea94147b1941&account_id=personal)


## 9. Limitations and validation boundaries

Follow the restrictions beside each field and validate the configuration in its intended environment. The isolated examples exercise construction, state transitions, timers, arbitration and propagation with HTTP/discovery suppressed; they do not establish physical hardware or provider behaviour. Use the example runner and `verification.txt` for reproducible checks, and the focused tests under `src/test` for specific interfaces. A complete suite is not rerun for every change.

- Delays are supported only for state-entry actions without `source`. Entry actions combining `source` and `delay`, and source/counter/timeout actions with a delay, are diagnosed with `console.error` and skipped. Arbitration and buffering can combine or suppress property/event outputs, including zero-duration timeout actions.
- Hot-start timer restoration has simulated-timer coverage; validate the actual supervised shutdown/restart and recovery sequence before relying on it operationally.
- Hardware adapters and external Services need environment-specific checks. Command acceptance and model state do not independently confirm physical output; a Hue-controlled lock output is not a bolt-position sensor.
- Focused audit tests use simulated clients. Hue power correction has live exercise coverage; Kasa correction does not yet have equivalent live verification. Brightness scaling has local light/group test coverage, but the deployed audit observed off lights and could not confirm an active brightness comparison.
- Hosted OAuth, remote compound-member discovery/read and compact tree use have live exercise coverage. Owner-routed manual status, timed manual mode, renewal with the same duration and release are also verified live through Casa Home MCP on the lounge Christmas tree (`:lounge:christmas-tree`, hosted by `casa-env`). Routing was inferred from the visible ancestor; a final status read confirmed valid auto mode with its room-state controller restored. This verifies control-state behaviour, not physical output or every tool, adapter or recovery path. Validate deployed configuration replacement and network-loss recovery separately.
- Single-database replacement has disposable-storage coverage for process interruption before/after the file swap, concurrent Casa writers, stale revisions and write failures. These tests do not simulate a physical power cut or establish live deployment recovery. Two-database replacement remains sequential, and separate file-writing processes are outside the write exclusion.
- Remote countdowns assume agreeing clocks. Missing or invalid timing metadata remains unknown, and timed-out management writes require readback before retrying.
- The unified deployment representation is a model convention, not runtime input. Its separate schema and Casa Cloud storage behaviour are not independently validated by this device guide.
