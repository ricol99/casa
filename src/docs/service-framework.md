# Casa Service Framework

This document explains how Casa services integrate with normal property/event flow, how service-owned mirror state works, and how internal Casa transactions become queued outbound calls to external systems.

It is intended as a development note for adding or refactoring services such as MQTT-backed, HTTP-backed, or hardware-backed integrations.

## Design Goal

Casa does not treat services as a separate communication plane.

Instead, service integrations are adapted into the same property/event machinery used elsewhere in the tree. This keeps:

- propagation rules
- transaction metadata
- source listeners
- validity handling
- event logging
- peer-Casa behavior

inside one unified model.

The key idea is:

- normal Things live in "property/event land"
- services own mirror nodes under the service tree
- `serviceproperty` and `serviceevent` bridge the two
- external I/O happens only at the service/service-node boundary

## Main Pieces

## `Service`

Base class for an integration provider.

Responsibilities:

- own service nodes
- maintain the outbound queue
- rate-limit outbound work
- coalesce multiple changes from the same Casa transaction
- dispatch queued work to service-node handlers

Key file:

- `src/service.js`

## `ServiceNode`

A service-owned mirror source for a specific external entity or endpoint.

Examples:

- a Hue light
- a GPIO pin
- an MQTT topic
- a Kasa plug

Responsibilities:

- hold mirror properties/events
- subscribe to normal Casa properties/events
- turn inbound property/event changes into queued service transactions
- receive external updates and apply them back into Casa through mirror state

Key file:

- `src/servicenode.js`

## `ServiceProperty` and `ServiceEvent`

These are the bridge objects used by normal Things.

They automatically create listeners aimed at a synthetic service-owned source:

`serviceName:serviceType-id`

So a Thing can expose a normal property like `power`, while the real service interaction is routed through a mirror property on the matching service node.

Key files:

- `src/properties/serviceproperty.js`
- `src/events/serviceevent.js`

## `SourceListener`

This is the plumbing that connects a property/event to another source's property/event.

It is the mechanism used by service properties/events to bind normal Things to service-node mirrors.

Key file:

- `src/sourcelistener.js`

## Mirror Model

The normal Casa Thing does not directly call the external API.

Instead:

1. A Thing exposes a normal property or event.
2. That property/event is implemented as a `serviceproperty` or `serviceevent`.
3. The service property/event listens to a mirror property/event on a service node.
4. The service node translates changes to external I/O.

This gives a stable boundary:

- property/event land stays declarative and composable
- service code handles protocol details

## Direction Semantics

Direction is controlled by `sync`.

Both bridge types default to `read`. A `serviceproperty` defaults to writable when `sync` enables outbound writes. An explicit `writable` setting takes precedence.

The implementation uses string checks:

- inbound support when `sync.startsWith("read")`
- outbound support when `sync.endsWith("write")`

So the supported modes are:

- `read`
- `write`
- `readwrite`

## `read`

Inbound only.

Meaning:

- the normal Thing property/event listens to the service-node mirror
- external updates can flow into Casa
- local Casa changes do not become outbound service commands

This is used for sensors, readings, presence detection, and other service-fed state.

Examples:

- current weather values
- BLE presence
- one-wire readings

## `write`

Outbound only.

Meaning:

- local Casa changes flow into the service-node mirror
- the service node turns those changes into outbound transactions
- updates from the service-node mirror are ignored by the bridge property/event

This is used for command-style outputs where Casa drives the external system but does not mirror state back from the service node.

Examples:

- a GPIO output-style property
- notification/event emitters

## `readwrite`

Bidirectional.

Meaning:

- local Casa changes can go out through the service node
- external updates can come back in through the same mirror surface

This is used when Casa wants both command capability and mirrored state.

Examples:

- Hue lights
- MQTT-backed properties
- integrations that both accept commands and report state

## How The Bridge Is Created

`ServiceProperty` and `ServiceEvent` synthesize a source name from:

- `serviceName`
- `serviceType`
- `id` converted to a string with hyphens removed

and then create a `SourceListener` against the relevant service-node property or event.

For properties this is effectively:

1. build `serviceName:serviceType-id`
2. listen to `serviceProperty`
3. attach subscription metadata:
   - `subscriber`
   - `sync`
   - `serviceProperty`
   - `subscriberProperty` for outbound-capable bridges
   - `args` from the optional `serviceArgs` config
   - `valueType` from the property config

Event subscriptions carry `serviceEvent` and, for outbound-capable bridges, `subscriberEvent`.

That subscription metadata is what the service node uses to create the correct mirror surface and understand direction.

## What `serviceProperty` / `serviceEvent` Mean

The Thing-side property/event name does not have to match the service-side mirror name.

These fields let the bridge map at the boundary.

Examples:

- Thing property `available` may map to service property `state`
- Thing event `pressed` may map to service event `button`

This keeps one canonical service-side wire shape while allowing nicer Thing-side naming.

## Transaction Flow

The transaction model matters because services are intentionally fed through ordinary property/event updates.

## Step 1: A normal Casa change occurs

When a `Source` property changes, Casa emits a `property-changed` event with transaction metadata.

If no transaction is already present, the source creates or reuses one via `checkTransaction()`.

Key files:

- `src/source.js`
- `src/sourcebase.js`

## Step 2: The service-node mirror receives the change

If the bridge is outbound-capable (`write` or `readwrite`), the service-node mirror property/event is wired back to the Thing-side property/event through the subscription metadata.

When that mirror changes, `ServiceNode.propertyAboutToChange()` or `ServiceNode.eventReceivedFromSubscriber()` forwards the change to the owning service:

- `owner.notifyChange(...)`
- `owner.notifyEvent(...)`

Key file:

- `src/servicenode.js`

## Step 3: The service turns it into queued outbound work

`Service.notifyChange()` and `Service.notifyEvent()` create a service transaction object.

This includes:

- action type
- merged property/event payloads
- copied metadata
- subscriber context
- an outbound transaction key derived from service node + Casa transaction + action

If multiple updates arrive with the same internal Casa transaction id before dispatch, the service can merge them into one outbound transaction when `optimiseTransactions` is enabled.

Key file:

- `src/service.js`

## Step 4: The queue rate-limits dispatch

Each service owns a queue.

`queueQuant` controls pacing between dispatch attempts in milliseconds (default `100`). `optimiseTransactions` defaults to `true`.

The queue is per-service, so all outbound work for a given service is serialized through one scheduling point.

This is how Casa prevents service code from being tightly coupled to raw property churn.

## Step 5: The service node maps to external I/O

The queued transaction is dispatched to a handler on the target service node, for example:

- `processPropertyChanged`
- `processEventRaised`
- `processSetState`
- `processGetState`

This is the point where Casa property/event changes become:

- an MQTT publish
- an HTTP call
- a hardware write
- a library call to an external system

Examples:

- `src/services/nodes/mqttservicetopic.js`
- `src/services/nodes/hueservicelight.js`
- `src/services/nodes/kasaserviceplug.js`

## Important Queueing Nuance

The base framework gives you:

- queued dispatch
- service-local pacing
- transaction coalescing before dispatch

`waitForCompletion` defaults to `false`: requests remain interval-paced and may be in flight concurrently, preserving existing behaviour.

Set `waitForCompletion: true` in a service's configuration to allow only one queued transaction to be in flight for that service. The next dispatch waits for both the handler's completion callback and the minimum `queueQuant` interval since dispatch. A slow completion does not add another full interval. Success and error callbacks both release the queue; duplicate completion callbacks are ignored. Readiness retries remain paced and retain the existing retry limit.

Handlers must call their completion callback when the external operation finishes, including failures. An early callback cannot establish hardware completion; a missing callback leaves this service's queue waiting. There is no automatic completion timeout. Enable this option only for adapters with the appropriate callback contract. Calls that bypass this queue and adapters' separate internal queues are unaffected. No existing service configuration enables the option as part of this change.

`service_queue_completion_test.js` checks default/explicit-false concurrent dispatch, completion-gated dispatch, interval preservation, slow and synchronous completion, failures, duplicate callbacks, arrivals during an active request and readiness retries using a deterministic clock.

## External To Internal Flow

The reverse path uses the same mirror model.

When an external system reports state:

1. the service/service node receives the update
2. the service node updates its mirror property/event
3. the Thing-side `serviceproperty` / `serviceevent` sees that update through its `SourceListener`
4. the Thing-side property/event updates normally

That means external state still arrives in Casa as ordinary property/event activity.

This is why service integrations benefit from:

- transforms
- validity handling
- propagation
- transaction logging
- consumer/source listener behavior

without inventing a parallel data path.

## Why This Works Across Casas

Because service interactions are expressed as standard source property/event changes, they naturally fit the existing Casa-to-Casa mechanisms.

The framework does not need a second peer protocol for services.

Instead:

- services update mirror state
- mirror state updates normal Things
- normal property/event traffic can participate in existing peer Casa propagation and arbitration

This is one of the main reasons the service framework is built around mirror properties/events instead of direct method calls.

## Practical Development Guidance

When adding a new service:

1. Keep protocol and transport details inside the service/service-node layer.
2. Expose normal Thing properties/events through `serviceproperty` and `serviceevent`.
3. Choose `sync` deliberately:
   - `read` for inbound-only readings
   - `write` for outbound-only commands
   - `readwrite` when both command and mirrored state are needed
4. Keep mirror naming canonical at the service boundary and map names there.
5. Use service-node handlers to translate merged property/event updates into one outbound call where possible.
6. Add readiness gating if the external protocol requires strict sequencing.

## Recommended Mental Model

Think of the service framework as:

- Casa graph on one side
- external protocol on the other
- service-node mirror state in the middle

The mirror is the handshake boundary.

Normal Casa code should mostly think in terms of properties and events.
Service code should mostly think in terms of translating mirror changes to and from the external system.

## Proposed Fit For `smhubservice`

There is no `smhubservice` implementation in the current source tree. The following is design guidance for a future integration. An `smhubservice` should follow this model.

Recommended shape:

- keep MQTT transport logic generic in `mqttservice`
- let `smhubservice` own Zigbee2MQTT / SMHUB semantics
- model SMHUB/Zigbee devices as service nodes with mirror properties/events
- use `serviceproperty` / `serviceevent` on normal Things to bridge into those nodes

Examples of likely directions:

- sensor state like `battery`, `occupancy`, `temperature`: `read`
- commands like `permitJoin` or `removeDevice`: usually service methods or command-style events/properties, not free-form direct Thing properties unless there is a good reason
- controllable state like `power`, `brightness`, `colour-temp`: `readwrite`

## Summary

The Casa service framework exists so that communication between property/event land and integrations happens through ordinary property/event updates.

That gives Casa:

- one propagation model
- one transaction model
- one listener model
- one peer-compatible data model

The bridge objects are:

- `serviceproperty`
- `serviceevent`

The execution boundary is:

- `Service`
- `ServiceNode`

That is the pattern to preserve when extending Casa.

## Read-only service audit

`Service.audit(callback)` checks reported device values without aligning Casa properties. It is read-only by default; the opt-in Kasa and Hue power correction is described below. Audit methods belong to `Service` and derived Services only. The lifecycle starts a scheduled pass after cold/hot start, then repeats 30 minutes after each completed pass. `auditInterval` is in milliseconds (default `1800000`); `auditReadTimeout` defaults to `10000` milliseconds per device, including queue delay. An adapter can delay scheduled passes with `auditReady()`; Hue waits for its bridge client. Invalid or cold model properties remain unverified rather than being compared as authoritative values.

Only one audit runs per service. Device reads use the existing service queue and pacing, one audit request at a time. Normal control continues under the configured queue mode. An audit deadline finishes the observation, not the underlying hardware operation: with `waitForCompletion: true`, the queue still waits for the adapter callback. Late results cannot rewrite a completed audit. `stopAudit()` cancels scheduled work and discards results from the old run; the base `goingDown()` invokes it. Derived lifecycle overrides must call the base method to obtain that cleanup.

Derived Services provide `getAuditDevices()`, `readAuditDevice(device, callback, request)` and, where conversion is needed, `auditModelValue(property, value)`. Read callbacks return an array of observations, each containing `values` or `error` and an optional `member` identifier. Single-device reads use the same shape as group reads. The request identifies the active run so multi-read adapters can stop after cancellation or expiry. Device nodes remain data/mapping sources; no audit methods are added to them. The framework uses existing subscription mappings and node properties, checks validity/cold state, and rejects comparisons if a model value or property instance changes, the node is replaced/bowed, or normal service traffic changes during the read. A service-wide revision also catches coalesced updates and values changing away and back. This deliberately favours an unverified result during activity. It is not a cross-device atomic snapshot or a guarantee about future physical state; completion accuracy remains dependent on the adapter.

Initial fresh-read implementations:

- Kasa plugs: `getPowerState()` requests current device information using the existing host/port or alias registry. It does not use the older node `getState` path or cached discovery information.
- Individual Hue lights: `lightStatus()` reads reachable lights. Existing outbound conversion is reused for comparison. When a light is off, retained brightness/colour settings are not treated as displayed output.
- Hue groups: `getGroup()` obtains the current member list, then `lightStatus()` reads each member sequentially with `queueQuant` spacing. The group's last action/aggregate state is not used as device evidence. Each member/property is compared with the group's model and reported with its Hue light ID in `member`. Unreachable/failed members remain unverified while other members are still checked. Empty groups are explicitly unverified. Overlapping groups are checked independently against their respective models; these reports do not choose which group should control a shared light.
- Other Services report no supported mapped devices until their read implementation is added. Missing device values, unavailable devices, invalid/cold model values and read failures are unverified, not matches.

The most recent report is held in `service.lastAudit`, returned to the callback and written to diagnostics. Entries contain service/device/property identifiers, the Casa `modelValue`, and, for comparable reads, `reportedValue` and `comparisonValue` in the device's units (for example Hue brightness 0–254). Status is `matched`, `different` or `unverified`, with a reason for the latter. Reports retain the original observations. By default there are no corrective writes. The optional power correction adds a separate result as described below; there is no new MCP tool, model update, mode change or configuration deployment.

`service_audit_test.js` exercises both queue modes, matches/differences, missing/invalid/cold values, coalesced model changes, timeouts and late callbacks, overlapping-run rejection, scheduling/cancellation, Kasa host/alias reads and Hue conversion/unreachable/group handling. Device clients are stand-ins; no live device verification is claimed.

Hue group reads share the existing per-device audit deadline, including membership lookup, pacing and member reads. If the deadline expires, the group is reported unverified rather than publishing a partial group as complete; later results are discarded and no further member reads are started. With completion waiting enabled, the transaction releases only when the outstanding read returns. Membership and readings are observations over time, not an atomic bridge snapshot. A Casa update during the read invalidates the comparison.

`hue_group_audit_test.js` covers both queue modes, member identity/completeness, matching and mixed states, converted brightness, off lights, missing values, unreachable members, member/group failures, empty and overlapping groups, model-change rejection, timeout/cancellation and absence of corrective writes or model alignment. Existing individual-Hue/Kasa audit and queue tests remain applicable. These tests use stand-in bridge responses, not live hardware.

## Opt-in Kasa power correction

Kasa Services support `AUDIT-CORRECTION-ENABLED`, disabled by default. Configuration `auditCorrectPower: true` supplies its initial value. Correction uses the existing queue mode; `waitForCompletion` remains optional and defaults to false. It is not enabled or required by correction. No existing configuration is changed. Hue supports the same power-only option as described below; other adapters retain read-only audits.

After a confirmed power mismatch, the Service queues a correction through the same queue as normal commands and invokes the plug's normal `processSetState` write path. Immediately before dispatch it rechecks the active audit, node/property identity, valid/non-cold/writable model, a write-enabled subscription mapping, current power and service revision. If a normal update has arrived (including a change away and back), it discards the correction as `superseded`. This conservative service-wide revision can also defer a correction when another plug is active. No property alignment or manual/scene change is performed.

Kasa plug writes now call their callback only when the `setPowerState()` promise settles. Missing devices, synchronous errors and promise rejection reach the callback rather than claiming immediate success or leaving an absent device unresolved. Host/port and alias lookup are supported. With the default interval-paced queue, normal commands continue dispatching while a correction or its readback is in flight. A newer model update makes the old correction result superseded; its callback cannot align the model or claim verification. Explicit `waitForCompletion: true` retains its existing serialization behaviour. A submitted hardware request cannot be retracted. Initiation remains queue-ordered, but these tests do not establish physical execution order for independent requests; superseded reporting is not a guarantee that a late command cannot affect hardware. A subsequent audit can detect remaining drift.

A successful correction command is followed by a fresh power read. The original `status: "different"` observation remains in the report; `correction` is `verified` only if readback matches and the model/revision is still current. Other results are `different` (readback mismatch), `superseded` or `unverified` (write/read failure or deadline). Errors include `correctionReason`. The correction uses a separate deadline of `auditReadTimeout`, including queue delay. Expiry reports an unknown outcome and ignores late evidence. In the default queue mode it does not block normal control; with explicit completion waiting it does not release the gate before the adapter callback. Adapter callbacks and device protocol semantics remain the completion boundary; a network error is not proof that a physical command was never applied. There is no immediate automatic retry; a subsequent audit can reassess current state.

`kasa_audit_correction_test.js` exercises delayed writes and readback, queued/in-flight/readback-time model changes, non-blocking dispatch of normal writes during correction and readback, out-of-order completion, default-off behaviour and optional completion waiting, write/read errors and mismatches, unknown timeout outcomes and late callbacks, invalid/cold/read-only/unmapped/replaced/bowed targets, cancellation, alias lookup and unchanged model values. The tests use controlled device promises and the real Service queue and Kasa plug write handler. No live device writes or deployment are claimed.

## Opt-in Hue power correction

Hue Services also support `AUDIT-CORRECTION-ENABLED`, defaulting to false, with `auditCorrectPower` supplying its configured initial value. This uses the shared Service correction lifecycle used by Kasa. Normal commands keep the configured queue mode: default interval-paced asynchronous dispatch, with completion waiting optional. No deployed configuration is changed.

A confirmed individual-light power mismatch queues one power-only write through that node's existing `processSetState` path (`setLightState`). A group with one or more confirmed member power mismatches queues one power-only group write (`setGroupLightState`), not a separate correction per member. The payload contains only `on`; brightness and colour are not corrected. Conflicting overlapping groups are treated as configuration errors; there is no arbitration between group intentions.

The shared stale-model, validity, writable-mapping, lifecycle and identity checks apply immediately before dispatch and before accepting verification. Normal commands can dispatch while a correction or readback remains in flight. A changed model supersedes the old result without aligning Casa properties. A submitted hardware command cannot be retracted, and no physical execution-order guarantee is claimed for independent requests.

Verification freshly reads the individual light or the group's membership and every member light. Every member must be reachable and report the intended power, with unchanged membership and model revision, before the correction is marked verified. Incomplete readback or changed membership is unverified; an observed remaining mismatch is different. The original per-member observations remain intact, with a common correction outcome attached to the entries that triggered the group correction. This does not report a partially verified group as fully verified. Timeout, cancellation and late-callback handling reuse the shared correction lifecycle.

`hue_power_correction_test.js` exercises default-off behaviour, power-only light/group dispatch, stale queued corrections, model changes during writes and verification with non-blocking normal commands, reversed callback order, bridge errors, unreachable members, remaining mismatches, deadlines and changed group membership. It uses the real Service queue and Hue node write handlers with stand-in bridge callbacks. Existing Kasa correction, read-only audit, Hue group and queue tests cover the shared lifecycle. No live Hue write or deployment is claimed.

## Runtime audit controls

Every Service exposes writable Boolean properties through the existing generic property/Console API:

- `AUDIT-ENABLED`: defaults to true (`auditEnabled` sets the configured initial value). False cancels the schedule and invalidates the active run, ignoring its late callbacks. Explicit `audit(callback)` calls also reject while disabled. Re-enabling after service startup schedules a fresh pass after queueQuant; readiness and subsequent interval behaviour remain unchanged.
- `AUDIT-CORRECTION-ENABLED`: defaults to false (`auditCorrectPower` sets the configured initial value). Changes invalidate pending comparisons and corrections, including an off/on toggle, so old work cannot be revived. Enabling during a read defers correction until a fresh comparison. Disabling leaves read-only auditing active. Already dispatched hardware commands cannot be recalled; their result is superseded instead of verified if the control changed.

Use the existing console `set` command on the selected service (for example `set AUDIT-ENABLED false` or `set AUDIT-CORRECTION-ENABLED true`), or generic `setProperty(name, boolean, {})`. Properties use private propagation so they do not change device-node properties. Standard property export/import applies; these are runtime controls, not a configuration-database rewrite. After cold/hot startup the effective property values determine scheduling. Kasa and Hue explicitly support power correction; other services remain read-only even when their correction property is true. No extra remote command, SourceBase change or second runtime flag is introduced.

`service_audit_properties_test.js` checks configured defaults and generic Console API writes through Property and Source, disabling/re-enabling during pending reads, invalidating queued corrections on an off/on toggle, disabling during a write or verification, fresh successful correction after re-enable, and unsupported-service behaviour. Existing audit, correction and both queue-mode tests also pass. These are local tests with device stand-ins; no live console/hardware changes are claimed.

## Subsequent live verification and site defaults — 29 November 2026

At deployed commit `b0fb072`, the pi-garden Hue audit detected real power drift and, after Richard authorised correction and a fresh audit, verified the Garden Room right door-lock output and all six Gym Downlighters off at 12:05:35. Two members of Hue group 3 were also corrected. Richard confirmed the result. Hue audit/correction remain enabled; the lock evidence is Hue-output readback plus Richard's confirmation, not independent bolt sensing. Kasa correction remains unverified live. The preceding local-test caveats retain their historical scope.

Both audit-control properties now have `initialValue: true` in all seven Hue/Kasa entries across the separate local `env.json`, `garden.json`, `guest.json`, `land.json` and `teen-buddy.json` configs. Those validated site defaults have not been deployed and are not part of this repository commit; framework defaults remain audit=true and correction=false. See [the authoring guide's live verification record](configuration-authoring-guide.md#live-hue-correction-and-site-configuration-defaults--29-november-2026) for the full evidence and deployment boundaries.

### Hue brightness conversion — 29 November 2026

Commit `4f50023` corrects the shared outbound/audit brightness scale to `Math.floor(percent * 254 / 100)` for individual lights and groups. A 100% model now matches a reported brightness of 254. Saturation retains its multiplier of 255; correction remains power-only. `hue_brightness_test.js` verifies queued writes at 0%, 50%, 75% and 100%, unchanged saturation, and matching audit readings for a light and both members of a group. Existing group-audit, power-correction and service-audit tests also pass. These are local simulated-bridge checks; deployment/live verification of this fix remains pending.
