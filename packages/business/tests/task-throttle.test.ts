import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { extractTaskThrottleConflict } from '../../../packages/api/src/core/task-throttle-conflict.ts'
import {
  buildThrottleLimitSeries,
  bytesPerSecToMbPerSec,
  classifyTaskThrottleFilter,
  createDefaultThrottleDraft,
  draftToUpdateRequest,
  formatMbPerSec,
  getApplicableThrottlePhases,
  hasEnabledApplicablePhase,
  isDraftEqual,
  isThrottleMonitorPolicyStale,
  mbPerSecToBytesPerSec,
  normalizeThrottleTaskKind,
  policyViewToDraft,
  resolveEffectiveThrottleLiveStatus,
  resolveThrottleBadgeState,
  resolveThrottleMonitorSizeSeries,
  resolveThrottleWaitScopeKeys,
  shouldAcceptPolledThrottlePolicy,
  THROTTLE_MONITOR_FRESHNESS_MS,
  validateCdcSampleInterval,
  validateThrottleDraft,
} from '../src/components/task-throttle/utils.ts'

test('unit conversions keep MB decimal precision and integer byte parity', () => {
  assert.equal(mbPerSecToBytesPerSec('1'), 1_000_000)
  assert.equal(mbPerSecToBytesPerSec('0.5'), 500_000)
  assert.equal(mbPerSecToBytesPerSec('12.345'), 12_345_000)
  assert.equal(mbPerSecToBytesPerSec('0'), null)
  assert.equal(mbPerSecToBytesPerSec('-1.2'), null)
  assert.equal(mbPerSecToBytesPerSec('abc'), null)

  assert.equal(bytesPerSecToMbPerSec(500_000), 0.5)
  assert.equal(bytesPerSecToMbPerSec(12_345_000), 12.345)
  assert.equal(bytesPerSecToMbPerSec(0), null)

  assert.equal(formatMbPerSec(1_500_000), '1.5')
  assert.equal(formatMbPerSec(10_000_000), '10')
  assert.equal(formatMbPerSec(null), '')
})

test('task kind normalization and applicable phases cover P0 matrix and exclude unsupported kinds', () => {
  assert.equal(normalizeThrottleTaskKind('migrate'), 'migrate')
  assert.equal(normalizeThrottleTaskKind('sync'), 'sync')
  assert.equal(normalizeThrottleTaskKind('logCollector'), 'logCollector')
  assert.equal(normalizeThrottleTaskKind('log_collector'), 'logCollector')
  assert.equal(normalizeThrottleTaskKind('shareCache'), null)
  assert.equal(normalizeThrottleTaskKind('inspect'), null)

  assert.deepEqual(getApplicableThrottlePhases('migrate', 'initial_sync+cdc'), [
    'FULL',
    'CDC',
  ])
  assert.deepEqual(getApplicableThrottlePhases('sync', 'initial_sync'), [
    'FULL',
  ])
  assert.deepEqual(getApplicableThrottlePhases('sync', 'cdc'), ['CDC'])
  assert.deepEqual(
    getApplicableThrottlePhases('logCollector', 'initial_sync+cdc'),
    ['CDC'],
  )
  assert.deepEqual(getApplicableThrottlePhases('shareCache', 'cdc'), [])
})

test('validation rejects empty phase, empty/zero/negative limits, decimals > 3 places, decimal QPS, and out-of-range inputs', () => {
  const draft = createDefaultThrottleDraft()
  assert.equal(validateThrottleDraft(draft, ['FULL', 'CDC']).length, 0)
  assert.equal(hasEnabledApplicablePhase(draft, ['FULL', 'CDC']), false)

  // Enabled phase with neither BYTES nor QPS selected
  draft.FULL.enabled = true
  assert.deepEqual(validateThrottleDraft(draft, ['FULL', 'CDC']), [
    { phase: 'FULL', field: 'phase', code: 'AT_LEAST_ONE_DIMENSION' },
  ])

  // Empty, zero, negative, excess precision, out of range for bytesPerSec
  draft.FULL.bytesEnabled = true
  draft.FULL.mbPerSecInput = ''
  assert.equal(validateThrottleDraft(draft, ['FULL'])[0].code, 'BYTES_REQUIRED')

  draft.FULL.mbPerSecInput = '0'
  assert.equal(validateThrottleDraft(draft, ['FULL'])[0].code, 'BYTES_RANGE')

  draft.FULL.mbPerSecInput = '-2'
  assert.equal(validateThrottleDraft(draft, ['FULL'])[0].code, 'BYTES_RANGE')

  draft.FULL.mbPerSecInput = '10000.1'
  assert.equal(validateThrottleDraft(draft, ['FULL'])[0].code, 'BYTES_RANGE')

  draft.FULL.mbPerSecInput = '1.2345'
  assert.equal(
    validateThrottleDraft(draft, ['FULL'])[0].code,
    'BYTES_PRECISION',
  )

  draft.FULL.mbPerSecInput = '2.5'
  assert.equal(validateThrottleDraft(draft, ['FULL']).length, 0)

  // QPS: integer required, positive within [1, 10_000_000]
  draft.FULL.qpsEnabled = true
  draft.FULL.eventsPerSecInput = '100.5'
  assert.equal(validateThrottleDraft(draft, ['FULL'])[0].code, 'QPS_INTEGER')

  draft.FULL.eventsPerSecInput = '0'
  assert.equal(validateThrottleDraft(draft, ['FULL'])[0].code, 'QPS_RANGE')

  draft.FULL.eventsPerSecInput = '-10'
  assert.equal(validateThrottleDraft(draft, ['FULL'])[0].code, 'QPS_RANGE')

  draft.FULL.eventsPerSecInput = '10000001'
  assert.equal(validateThrottleDraft(draft, ['FULL'])[0].code, 'QPS_RANGE')

  draft.FULL.eventsPerSecInput = '500'
  assert.deepEqual(validateThrottleDraft(draft, ['FULL']), [])
})

test('disabled and non-applicable phases preserve previously filled values without blocking save', () => {
  const draft = createDefaultThrottleDraft()
  draft.FULL = {
    enabled: false,
    bytesEnabled: true,
    mbPerSecInput: '5.5',
    qpsEnabled: true,
    eventsPerSecInput: '2000',
  }
  draft.CDC = {
    enabled: true,
    bytesEnabled: true,
    mbPerSecInput: '1.25',
    qpsEnabled: false,
    eventsPerSecInput: '800',
  }

  // Only CDC is applicable -> FULL errors/values must not block CDC save, and preserved values remain
  assert.deepEqual(validateThrottleDraft(draft, ['CDC']), [])
  const payload = draftToUpdateRequest(draft, ['CDC'], 3)
  assert.equal(payload.expectedVersion, 3)
  assert.deepEqual(payload.phases.FULL, {
    enabled: false,
    bytesPerSec: 5_500_000,
    eventsPerSec: 2000,
  })
  assert.deepEqual(payload.phases.CDC, {
    enabled: true,
    bytesPerSec: 1_250_000,
    eventsPerSec: null,
  })
})

test('policyViewToDraft and isDraftEqual compare effective draft state', () => {
  const restored = policyViewToDraft({
    taskKey: 't:sync:1',
    tenantId: 't',
    taskKind: 'sync',
    taskId: '1',
    desiredVersion: 2,
    desiredPhases: {
      FULL: { enabled: true, bytesPerSec: 2_500_000, eventsPerSec: 1000 },
      CDC: { enabled: false, bytesPerSec: 500_000, eventsPerSec: null },
    },
    appliedVersion: 0,
    applyStatus: 'NONE',
    currentRunEpoch: 0,
    protectedRunActive: false,
    stopGateStatus: 'NONE',
  })
  assert.equal(restored.FULL.enabled, true)
  assert.equal(restored.FULL.mbPerSecInput, '2.5')
  assert.equal(restored.FULL.eventsPerSecInput, '1000')
  assert.equal(restored.CDC.enabled, false)
  assert.equal(restored.CDC.mbPerSecInput, '0.5')

  const copy = policyViewToDraft({
    taskKey: 't:sync:1',
    tenantId: 't',
    taskKind: 'sync',
    taskId: '1',
    desiredVersion: 2,
    desiredPhases: {
      FULL: { enabled: true, bytesPerSec: 2_500_000, eventsPerSec: 1000 },
      CDC: { enabled: false, bytesPerSec: 500_000, eventsPerSec: null },
    },
    appliedVersion: 0,
    applyStatus: 'NONE',
    currentRunEpoch: 0,
    protectedRunActive: false,
    stopGateStatus: 'NONE',
  })
  assert.equal(isDraftEqual(restored, copy, ['FULL', 'CDC']), true)
  copy.CDC.enabled = true
  assert.equal(isDraftEqual(restored, copy, ['FULL', 'CDC']), false)
})

test('badge state resolves single/dual dimension, parallel phases, 15s unknown, and non-rate wait exclusion', () => {
  // Active dual dimension on FULL and single QPS on CDC
  const active = resolveThrottleBadgeState('running', {
    taskId: '1',
    throttlingActive: true,
    statusUnknown: false,
    runEpoch: 1,
    activeWaits: [],
    activeDimensionsByPhase: {
      CDC: ['QPS'],
      FULL: ['QPS', 'BYTES'],
    },
  })
  assert.deepEqual(active, {
    state: 'active',
    phaseLines: [
      { phase: 'FULL', dimensions: ['BYTES', 'QPS'] },
      { phase: 'CDC', dimensions: ['QPS'] },
    ],
  })

  // Stopped task immediately clears throttling and unknown badges
  assert.deepEqual(
    resolveThrottleBadgeState('stop', {
      taskId: '1',
      throttlingActive: true,
      statusUnknown: true,
      runEpoch: 1,
      activeWaits: [],
      activeDimensionsByPhase: { FULL: ['BYTES'] },
    }),
    { state: 'none', phaseLines: [] },
  )

  // >15s without report marks unknown
  assert.deepEqual(
    resolveThrottleBadgeState('running', {
      taskId: '1',
      throttlingActive: false,
      statusUnknown: true,
      runEpoch: 1,
      activeWaits: [],
      activeDimensionsByPhase: {},
    }),
    { state: 'unknown', phaseLines: [] },
  )

  // Buffer/sample/IO waits (throttlingActive = false) do NOT mark throttling
  assert.deepEqual(
    resolveThrottleBadgeState('running', {
      taskId: '1',
      throttlingActive: false,
      statusUnknown: false,
      runEpoch: 1,
      activeWaits: [],
      activeDimensionsByPhase: {},
    }),
    { state: 'none', phaseLines: [] },
  )
})

test('list filter classifies 5 states including stopped tasks evaluated against applicable phases', () => {
  assert.equal(
    classifyTaskThrottleFilter(
      { status: 'running', syncType: 'sync', type: 'initial_sync+cdc' },
      {
        taskId: '1',
        throttlingActive: true,
        statusUnknown: false,
        policyConfigured: true,
        configuredPhases: ['FULL'],
        runEpoch: 1,
        activeWaits: [],
        activeDimensionsByPhase: { FULL: ['BYTES'] },
      },
    ),
    'throttling',
  )

  // Stopped task with FULL enabled stays configured_idle when FULL is applicable
  assert.equal(
    classifyTaskThrottleFilter(
      { status: 'stop', syncType: 'migrate', type: 'initial_sync+cdc' },
      {
        taskId: '2',
        throttlingActive: false,
        statusUnknown: false,
        policyConfigured: true,
        configuredPhases: ['FULL'],
        runEpoch: 0,
        activeWaits: [],
        activeDimensionsByPhase: {},
      },
    ),
    'configured_idle',
  )

  // Task switched to cdc-only while only FULL is configured counts as disabled for active run mode
  assert.equal(
    classifyTaskThrottleFilter(
      { status: 'stop', syncType: 'migrate', type: 'cdc' },
      {
        taskId: '3',
        throttlingActive: false,
        statusUnknown: false,
        policyConfigured: true,
        configuredPhases: ['FULL'],
        runEpoch: 0,
        activeWaits: [],
        activeDimensionsByPhase: {},
      },
    ),
    'disabled',
  )
})

test('buildThrottleLimitSeries draws piecewise applied bounds only after confirm and resets on disable', () => {
  const times = [1000, 2000, 3000, 4000, 5000]

  // Unconfirmed first enablement -> all null (dotted line does not appear before confirmation)
  assert.deepEqual(
    buildThrottleLimitSeries(
      times,
      [],
      {
        taskKey: 't:sync:1',
        tenantId: 't',
        taskKind: 'sync',
        taskId: '1',
        desiredVersion: 1,
        appliedVersion: 0,
        applyStatus: 'PENDING',
        currentRunEpoch: 1,
        protectedRunActive: true,
        stopGateStatus: 'NONE',
      },
      'size',
      'FULL',
    ),
    [null, null, null, null, null],
  )

  // Policy changes + monotonic apply receipts: v1 @ 2000 (2MB/s), v2 @ 4000 (5MB/s), v3 @ 5000 disabled
  const changes = [
    {
      id: 'c1',
      dedupKey: 'CHANGE:1',
      taskId: '1',
      eventType: 'POLICY_CHANGE',
      runEpoch: 0,
      policyVersion: 1,
      afterPhases: {
        FULL: { enabled: true, bytesPerSec: 2_000_000, eventsPerSec: 100 },
      },
      occurredAt: 1500,
    },
    {
      id: 'r1',
      dedupKey: 'RECEIPT:1',
      taskId: '1',
      eventType: 'APPLY_RECEIPT',
      runEpoch: 1,
      policyVersion: 1,
      outcome: 'APPLIED',
      occurredAt: 2000,
    },
    {
      id: 'c2',
      dedupKey: 'CHANGE:2',
      taskId: '1',
      eventType: 'POLICY_CHANGE',
      runEpoch: 1,
      policyVersion: 2,
      afterPhases: {
        FULL: { enabled: true, bytesPerSec: 5_000_000, eventsPerSec: 250 },
      },
      occurredAt: 3500,
    },
    {
      id: 'r2',
      dedupKey: 'RECEIPT:2',
      taskId: '1',
      eventType: 'APPLY_RECEIPT',
      runEpoch: 1,
      policyVersion: 2,
      outcome: 'APPLIED',
      occurredAt: 4000,
    },
    {
      id: 'c3',
      dedupKey: 'CHANGE:3',
      taskId: '1',
      eventType: 'POLICY_CHANGE',
      runEpoch: 1,
      policyVersion: 3,
      afterPhases: {
        FULL: { enabled: false, bytesPerSec: 5_000_000, eventsPerSec: 250 },
      },
      occurredAt: 4500,
    },
    {
      id: 'r3',
      dedupKey: 'RECEIPT:3',
      taskId: '1',
      eventType: 'APPLY_RECEIPT',
      runEpoch: 1,
      policyVersion: 3,
      outcome: 'APPLIED',
      occurredAt: 5000,
    },
  ]

  assert.deepEqual(
    buildThrottleLimitSeries(times, changes, null, 'size', 'FULL'),
    [null, 2_000_000, 2_000_000, 5_000_000, null],
  )
  assert.deepEqual(
    buildThrottleLimitSeries(times, changes, null, 'count', 'FULL'),
    [null, 100, 100, 250, null],
  )
})

test('applied policy fills a missing receipt without replacing history or rolling back', () => {
  const receipt = {
    id: 'r1',
    dedupKey: 'RECEIPT:1',
    taskId: '1',
    eventType: 'APPLY_RECEIPT',
    outcome: 'APPLIED',
    occurredAt: 1000,
    runEpoch: 1,
    policyVersion: 1,
    afterPhases: { CDC: { enabled: true, eventsPerSec: 100 } },
  }
  const policy = {
    taskKey: 't:sync:1',
    tenantId: 't',
    taskKind: 'sync',
    taskId: '1',
    desiredVersion: 2,
    appliedVersion: 2,
    appliedAt: 2000,
    appliedPhases: { CDC: { enabled: true, eventsPerSec: 200 } },
    applyStatus: 'APPLIED',
    currentRunEpoch: 1,
    protectedRunActive: true,
    stopGateStatus: 'NONE',
  } as const
  const times = [1500, 2000, 2500, 3500]
  assert.deepEqual(
    buildThrottleLimitSeries(times, [receipt], policy, 'count', 'CDC'),
    [100, 200, 200, 200],
  )
  const history = [
    receipt,
    {
      ...receipt,
      policyVersion: 2,
      occurredAt: 2500,
      afterPhases: policy.appliedPhases,
    },
    {
      ...receipt,
      policyVersion: 3,
      occurredAt: 3500,
      afterPhases: { CDC: { enabled: false } },
    },
  ]
  assert.deepEqual(
    buildThrottleLimitSeries(times, history, policy, 'count', 'CDC'),
    [100, 100, 200, null],
  )
})

test('validateCdcSampleInterval enforces 5-300 integer boundaries', () => {
  assert.deepEqual(validateCdcSampleInterval(5), { valid: true, value: 5 })
  assert.deepEqual(validateCdcSampleInterval('30'), { valid: true, value: 30 })
  assert.deepEqual(validateCdcSampleInterval(300), {
    valid: true,
    value: 300,
  })

  assert.deepEqual(validateCdcSampleInterval(''), {
    valid: false,
    errorCode: 'REQUIRED',
  })
  assert.deepEqual(validateCdcSampleInterval('12.5'), {
    valid: false,
    errorCode: 'INTEGER',
  })
  assert.deepEqual(validateCdcSampleInterval(4), {
    valid: false,
    errorCode: 'RANGE',
  })
  assert.deepEqual(validateCdcSampleInterval(301), {
    valid: false,
    errorCode: 'RANGE',
  })
})

test('validateThrottleDraft rejects decimal QPS with .0 and scientific notation', () => {
  const draft = createDefaultThrottleDraft()
  draft.CDC.enabled = true
  draft.CDC.qpsEnabled = true
  draft.CDC.eventsPerSecInput = '100.0'
  assert.equal(validateThrottleDraft(draft, ['CDC'])[0].code, 'QPS_INTEGER')

  draft.CDC.eventsPerSecInput = '1e3'
  assert.equal(validateThrottleDraft(draft, ['CDC'])[0].code, 'QPS_INTEGER')
})

test('hasEnabledApplicablePhase ignores disabled or non-applicable phases', () => {
  const draft = createDefaultThrottleDraft()
  draft.FULL.enabled = true
  draft.FULL.bytesEnabled = true
  draft.FULL.mbPerSecInput = '2'
  assert.equal(hasEnabledApplicablePhase(draft, ['FULL', 'CDC']), true)
  assert.equal(hasEnabledApplicablePhase(draft, ['CDC']), false)
  assert.equal(hasEnabledApplicablePhase(draft, []), false)
})

test('classifyTaskThrottleFilter distinguishes unknown running state and disabled running tasks', () => {
  assert.equal(
    classifyTaskThrottleFilter(
      { status: 'running', syncType: 'logCollector', type: 'cdc' },
      {
        taskId: '4',
        throttlingActive: false,
        statusUnknown: true,
        policyConfigured: true,
        configuredPhases: ['CDC'],
        runEpoch: 2,
        activeWaits: [],
        activeDimensionsByPhase: {},
      },
    ),
    'unknown',
  )

  assert.equal(
    classifyTaskThrottleFilter(
      { status: 'running', syncType: 'logCollector', type: 'cdc' },
      {
        taskId: '5',
        throttlingActive: false,
        statusUnknown: false,
        policyConfigured: false,
        configuredPhases: [],
        runEpoch: 2,
        activeWaits: [],
        activeDimensionsByPhase: {},
      },
    ),
    'disabled',
  )
})

test('buildThrottleLimitSeries switches bounds between FULL and CDC when phase resolver transitions', () => {
  const times = [1000, 2000, 3000, 4000]
  const changes = [
    {
      id: 'c1',
      dedupKey: 'CHANGE:10',
      taskId: '10',
      eventType: 'POLICY_CHANGE',
      runEpoch: 1,
      policyVersion: 1,
      afterPhases: {
        FULL: { enabled: true, bytesPerSec: 10_000_000, eventsPerSec: 500 },
        CDC: { enabled: true, bytesPerSec: 2_000_000, eventsPerSec: 100 },
      },
      occurredAt: 900,
    },
    {
      id: 'r1',
      dedupKey: 'RECEIPT:10',
      taskId: '10',
      eventType: 'APPLY_RECEIPT',
      runEpoch: 1,
      policyVersion: 1,
      outcome: 'APPLIED',
      occurredAt: 1000,
    },
  ]
  const resolver = (ts: number) => (ts < 3000 ? 'FULL' : 'CDC')
  assert.deepEqual(
    buildThrottleLimitSeries(times, changes, null, 'size', resolver),
    [10_000_000, 10_000_000, 2_000_000, 2_000_000],
  )
  assert.deepEqual(
    buildThrottleLimitSeries(times, changes, null, 'count', resolver),
    [500, 500, 100, 100],
  )
})

test('draftToUpdateRequest drops invalid dormant inputs while keeping valid dormant values', () => {
  const draft = createDefaultThrottleDraft()
  draft.FULL.enabled = false
  draft.FULL.bytesEnabled = true
  draft.FULL.mbPerSecInput = '-99'
  draft.CDC.enabled = true
  draft.CDC.qpsEnabled = true
  draft.CDC.eventsPerSecInput = '250'

  const req = draftToUpdateRequest(draft, ['FULL', 'CDC'], 7)
  assert.equal(req.phases.FULL?.enabled, false)
  assert.equal(req.phases.FULL?.bytesPerSec, null)
  assert.equal(req.phases.CDC?.enabled, true)
  assert.equal(req.phases.CDC?.eventsPerSec, 250)
})

test('draftToUpdateRequest preserves exact non-round byte limits like 1501 B/s when only QPS changes', () => {
  const view = {
    taskKey: 't:sync:task-1501',
    tenantId: 't',
    taskKind: 'sync' as const,
    taskId: 'task-1501',
    desiredVersion: 3,
    desiredPhases: {
      CDC: { enabled: true, bytesPerSec: 1501, eventsPerSec: 100 },
    },
    appliedVersion: 3,
    applyStatus: 'APPLIED' as const,
    currentRunEpoch: 1,
    protectedRunActive: true,
    stopGateStatus: 'NONE' as const,
  }
  const draft = policyViewToDraft(view)
  assert.equal(draft.CDC.mbPerSecInput, '0.002')
  // User edits only QPS while leaving the byte limit field untouched
  draft.CDC.eventsPerSecInput = '200'
  const unchangedByteReq = draftToUpdateRequest(draft, ['CDC'], 3)
  assert.equal(unchangedByteReq.phases.CDC?.bytesPerSec, 1501)
  assert.equal(unchangedByteReq.phases.CDC?.eventsPerSec, 200)

  // Once user explicitly edits the byte limit field, recalculate from MB/s input
  draft.CDC.mbPerSecInput = '0.003'
  const changedByteReq = draftToUpdateRequest(draft, ['CDC'], 3)
  assert.equal(changedByteReq.phases.CDC?.bytesPerSec, 3000)
})

test('resolveThrottleMonitorSizeSeries unifies event-v1 avg/max, preserves null gaps and zero, and isolates legacy fallback', () => {
  // 1. Aggregated event-v1 (interval=60000): uses estimated avg & maxEstimated* ONLY, ignores legacy maxInputSizeQps, flags partial on null/quality!=1
  const eventV1Res = resolveThrottleMonitorSizeSeries(
    {
      estimatedInputBytesRate: [1000, null, 0],
      estimatedOutputBytesRate: [800, null, 0],
      maxEstimatedInputBytesRate: [2500, null, 0],
      maxEstimatedOutputBytesRate: [1900, null, 0],
      maxInputSizeQps: [999_999, 999_999, 999_999],
      maxOutputSizeQps: [888_888, 888_888, 888_888],
      throttleSampleQualityCode: [1, null, 1],
    },
    60_000,
  )
  assert.equal(eventV1Res.mode, 'estimated_partial')
  assert.equal(eventV1Res.unitType, 'byte_decimal')
  assert.deepEqual(eventV1Res.avgInput, [1000, null, 0])
  assert.deepEqual(eventV1Res.avgOutput, [800, null, 0])
  assert.equal(eventV1Res.hasMax, true)
  assert.deepEqual(eventV1Res.maxInput, [2500, null, 0])
  assert.deepEqual(eventV1Res.maxOutput, [1900, null, 0])

  // 2. Aggregated event-v1 WITHOUT maxEstimated* must NOT fall back to legacy maxInputSizeQps
  const eventV1NoMax = resolveThrottleMonitorSizeSeries(
    {
      estimatedInputBytesRate: [1000, 2000],
      estimatedOutputBytesRate: [500, 1500],
      maxInputSizeQps: [999_999, 999_999],
      maxOutputSizeQps: [888_888, 888_888],
      throttleSampleQualityCode: [1, 1],
    },
    60_000,
  )
  assert.equal(eventV1NoMax.mode, 'estimated')
  assert.equal(eventV1NoMax.hasMax, false)

  // 3. Legacy metrics fallback when event-v1 fields are absent
  const legacyRes = resolveThrottleMonitorSizeSeries(
    {
      inputSizeQps: [1024, 2048],
      outputSizeQps: [512, 1024],
      maxInputSizeQps: [4096, 8192],
      maxOutputSizeQps: [2048, 4096],
    },
    60_000,
  )
  assert.equal(legacyRes.mode, 'legacy')
  assert.equal(legacyRes.unitType, 'byte_decimal')
  assert.equal(legacyRes.hasMax, true)
  assert.deepEqual(legacyRes.avgInput, [1024, 2048])
  assert.deepEqual(legacyRes.maxInput, [4096, 8192])
})

test('extractTaskThrottleConflict handles RequestClient response body, AxiosError 409, and inner detail envelopes', () => {
  const latestView = { taskId: 't1', desiredVersion: 2, applyStatus: 'APPLIED' }
  // Shape 1: RequestClient throws error.response.data directly (no HTTP status attached)
  assert.deepEqual(
    extractTaskThrottleConflict({
      code: 'VERSION_CONFLICT',
      message: 'Version conflict',
      data: {
        errorCode: 'VERSION_CONFLICT',
        latestVersion: 2,
        latestView,
      },
    }),
    {
      errorCode: 'VERSION_CONFLICT',
      latestVersion: 2,
      latestView,
    },
  )

  // Shape 2: Raw AxiosError with status=409
  assert.deepEqual(
    extractTaskThrottleConflict({
      response: {
        status: 409,
        data: {
          code: 'VERSION_CONFLICT',
          data: { latestVersion: 4, latestView: { desiredVersion: 4 } },
        },
      },
    }),
    {
      errorCode: 'VERSION_CONFLICT',
      latestVersion: 4,
      latestView: { desiredVersion: 4 },
    },
  )

  // Non-409 status or unrelated error returns null
  assert.equal(
    extractTaskThrottleConflict({ status: 500, code: 'VERSION_CONFLICT' }),
    null,
  )
  assert.equal(
    extractTaskThrottleConflict({ code: 'OTHER_ERROR', message: 'fail' }),
    null,
  )
})

test('resolveThrottleWaitScopeKeys maps FULL/CDC and INPUT/OUTPUT to localized i18n keys', () => {
  assert.deepEqual(resolveThrottleWaitScopeKeys('FULL', 'INPUT'), {
    phaseKey: 'packages_business_task_throttle_chg_phase_tag_full',
    directionKey: 'packages_business_task_throttle_direction_input',
  })
  assert.deepEqual(resolveThrottleWaitScopeKeys('CDC', 'OUTPUT'), {
    phaseKey: 'packages_business_task_throttle_chg_phase_tag_cdc',
    directionKey: 'packages_business_task_throttle_direction_output',
  })
  assert.deepEqual(resolveThrottleWaitScopeKeys('UNKNOWN', null), {
    phaseKey: '',
    directionKey: '',
  })
})

test('shouldAcceptPolledThrottlePolicy rejects stale epoch, desiredVersion, and appliedVersion responses', () => {
  assert.equal(shouldAcceptPolledThrottlePolicy(null, null), false)
  assert.equal(
    shouldAcceptPolledThrottlePolicy(null, {
      currentRunEpoch: 1,
      desiredVersion: 1,
      appliedVersion: 0,
    }),
    true,
  )
  // Stale desiredVersion within same epoch (GET v1 arriving after PUT v2)
  assert.equal(
    shouldAcceptPolledThrottlePolicy(
      { currentRunEpoch: 3, desiredVersion: 2, appliedVersion: 1 },
      { currentRunEpoch: 3, desiredVersion: 1, appliedVersion: 1 },
    ),
    false,
  )
  // Stale runEpoch
  assert.equal(
    shouldAcceptPolledThrottlePolicy(
      { currentRunEpoch: 4, desiredVersion: 1, appliedVersion: 1 },
      { currentRunEpoch: 3, desiredVersion: 9, appliedVersion: 9 },
    ),
    false,
  )
  // Same epoch & desiredVersion, stale appliedVersion
  assert.equal(
    shouldAcceptPolledThrottlePolicy(
      { currentRunEpoch: 3, desiredVersion: 2, appliedVersion: 2 },
      { currentRunEpoch: 3, desiredVersion: 2, appliedVersion: 1 },
    ),
    false,
  )
  // Receipt confirmation advancing appliedVersion on same version is accepted
  assert.equal(
    shouldAcceptPolledThrottlePolicy(
      { currentRunEpoch: 3, desiredVersion: 2, appliedVersion: 1 },
      { currentRunEpoch: 3, desiredVersion: 2, appliedVersion: 2 },
    ),
    true,
  )
  // Newer runEpoch resets version comparison
  assert.equal(
    shouldAcceptPolledThrottlePolicy(
      { currentRunEpoch: 3, desiredVersion: 9, appliedVersion: 9 },
      { currentRunEpoch: 4, desiredVersion: 1, appliedVersion: 0 },
    ),
    true,
  )
})

test('shared mining locks the throttle panel throughout both prerequisite writes', async () => {
  const editor = fs.readFileSync(
    new URL('../src/views/shared-mining/Editor.vue', import.meta.url),
    'utf8',
  )
  assert.match(editor, /<TaskThrottlePanel\s[^>]*:can-edit="!saving"/)
  const method = editor.slice(
    editor.indexOf('async handleSave('),
    editor.indexOf('getPickerOptions(val, item) {'),
  )
  const writes: string[] = []
  const vm = {
    taskId: 't1',
    visible: true,
    saving: false,
    sessionSeq: 1,
    $refs: {
      form: { validate: () => Promise.resolve() },
      throttlePanelRef: {
        captureSaveSnapshot: () => ({ needed: true, valid: true }),
        saveCapturedSnapshot: () => checkLocked('policy'),
      },
    },
    buildTaskDagPayload: () => ({}),
    $emit() {},
    $t: (key: string) => key,
    $message: { success() {} },
    handleClose() {
      this.visible = false
    },
  }
  function checkLocked(step: string) {
    assert.equal(vm.saving, true)
    writes.push(step)
    return Promise.resolve(true)
  }
  const handleSave = runInNewContext(`({${method}}).handleSave`, {
    cloneDeep: structuredClone,
    patchLogcollectorId: () => checkLocked('collector'),
    patchTask: () => checkLocked('dag'),
  })
  await Promise.all([handleSave.call(vm), handleSave.call(vm)])
  assert.deepEqual(writes, ['collector', 'dag', 'policy'])
  assert.equal(vm.saving, false)
  assert.equal(vm.visible, false)
})

test('cancel follows the pending policy, while editor close leaves polling stopped', () => {
  const panel = fs.readFileSync(
    new URL(
      '../src/components/task-throttle/TaskThrottlePanel.vue',
      import.meta.url,
    ),
    'utf8',
  )
  assert.match(panel, /@click="cancelDraft"/)
  const timers = new Set<number>()
  const context = {
    pendingTimer: null,
    activeLoadSeq: 1,
    resolvedTaskId: { value: 't1' },
    normalizedKind: { value: 'sync' },
    props: { taskStatus: 'running' },
    policyLoaded: { value: true },
    policyView: { value: { applyStatus: 'PENDING' } },
    policyViewToDraft,
    draft: {},
    savedDraftSnapshot: {},
    draftBaseVersion: {},
    saving: {},
    validationErrors: {},
    saveFailed: {},
    saveErrorMessage: {},
    conflictBanner: {},
    setInterval: () => timers.add(timers.size + 1).size,
    clearInterval: (id: number) => timers.delete(id),
  }
  const poll = panel.slice(
    panel.indexOf('function stopPendingPoll()'),
    panel.indexOf('async function pollPolicyStatusOnly()'),
  )
  const reset = panel.slice(
    panel.indexOf('function resetDraft()'),
    panel.indexOf('export interface CapturedThrottleSaveSnapshot'),
  )
  const controls = runInNewContext(
    `${poll}\n${reset}\n({ ensurePendingPoll, cancelDraft, resetDraft })`,
    context,
  )
  controls.ensurePendingPoll()
  controls.cancelDraft()
  assert.equal(timers.size, 1)
  controls.resetDraft()
  assert.equal(timers.size, 0)
  context.policyView.value.applyStatus = 'APPLIED'
  controls.cancelDraft()
  assert.equal(timers.size, 0)
})

test('pending poll GET v1 sent before PUT v2 cannot roll back saved v2 or stop pending poll', async () => {
  const panelSrc = fs.readFileSync(
    new URL(
      '../src/components/task-throttle/TaskThrottlePanel.vue',
      import.meta.url,
    ),
    'utf8',
  )
  // Verify production component locks form while saving, bumps activeLoadSeq before PUT,
  // guards stale poll results with shouldAcceptPolledThrottlePolicy, and preserves post-submit edits.
  assert.match(panelSrc, /:disabled="!props\.canEdit \|\| saving"/)
  assert.match(panelSrc, /const seqAtStart = \+\+activeLoadSeq/)
  assert.match(
    panelSrc,
    /shouldAcceptPolledThrottlePolicy\(policyView\.value,\s*fresh\)/,
  )
  assert.match(panelSrc, /const draftUnchangedDuringSave = isDraftEqual\(/)

  let resolveOldGet!: (v: any) => void
  const oldGetPromise = new Promise<any>((r) => {
    resolveOldGet = r
  })
  const v1Policy = {
    taskId: 't1',
    currentRunEpoch: 1,
    desiredVersion: 1,
    appliedVersion: 1,
    applyStatus: 'APPLIED',
    desiredPhases: { CDC: { enabled: true, eventsPerSec: 100 } },
  }
  const v2Policy = {
    taskId: 't1',
    currentRunEpoch: 1,
    desiredVersion: 2,
    appliedVersion: 1,
    applyStatus: 'PENDING',
    desiredPhases: { CDC: { enabled: true, eventsPerSec: 200 } },
  }

  let activeLoadSeq = 1
  let saving = false
  let policyView: any = v1Policy
  let draftBaseVersion = 1
  let savedDraft = policyViewToDraft(v1Policy)
  let draft = policyViewToDraft(v1Policy)
  const phases = ['FULL', 'CDC'] as const

  const poll = (async () => {
    const seqSnapshot = activeLoadSeq
    const fresh = await oldGetPromise
    if (
      seqSnapshot !== activeLoadSeq ||
      saving ||
      !shouldAcceptPolledThrottlePolicy(policyView, fresh)
    ) {
      return
    }
    const wasDirty = !isDraftEqual(draft, savedDraft, [...phases])
    policyView = fresh
    if (!wasDirty) {
      draftBaseVersion = fresh.desiredVersion
      savedDraft = policyViewToDraft(fresh)
      draft = policyViewToDraft(fresh)
    }
  })()

  // PUT v2 starts and finishes before the in-flight GET v1 resolves
  const seqAtStart = ++activeLoadSeq
  saving = true
  draft.CDC.eventsPerSecInput = '200'
  const submittedSnapshot = { FULL: { ...draft.FULL }, CDC: { ...draft.CDC } }
  assert.equal(seqAtStart, 2)
  policyView = v2Policy
  draftBaseVersion = v2Policy.desiredVersion
  savedDraft = policyViewToDraft(v2Policy)
  if (isDraftEqual(draft, submittedSnapshot, [...phases])) {
    draft = policyViewToDraft(v2Policy)
  }
  saving = false

  resolveOldGet(v1Policy)
  await poll

  assert.equal(policyView.desiredVersion, 2)
  assert.equal(policyView.applyStatus, 'PENDING')
  assert.equal(draftBaseVersion, 2)
  assert.equal(draft.CDC.eventsPerSecInput, '200')
})

test('slow PUT finishing after draft mutation updates baseline without swallowing newer input', async () => {
  let resolvePut!: (v: any) => void
  const putPromise = new Promise<any>((r) => {
    resolvePut = r
  })
  const v2Policy = {
    taskId: 't1',
    currentRunEpoch: 1,
    desiredVersion: 2,
    appliedVersion: 1,
    applyStatus: 'PENDING',
    desiredPhases: { CDC: { enabled: true, eventsPerSec: 200 } },
  }
  const phases = ['FULL', 'CDC'] as const
  let draft = policyViewToDraft(v2Policy)
  let savedDraft = createDefaultThrottleDraft()
  let draftBaseVersion = 1

  const submittedSnapshot = { FULL: { ...draft.FULL }, CDC: { ...draft.CDC } }
  const saveTask = (async () => {
    const updated = await putPromise
    const unchanged = isDraftEqual(draft, submittedSnapshot, [...phases])
    draftBaseVersion = updated.desiredVersion
    savedDraft = policyViewToDraft(updated)
    if (unchanged) {
      draft = policyViewToDraft(updated)
    }
  })()

  // Simulate an external mutation occurring while PUT is still in flight
  draft.CDC.eventsPerSecInput = '300'
  resolvePut(v2Policy)
  await saveTask

  assert.equal(draftBaseVersion, 2)
  assert.equal(savedDraft.CDC.eventsPerSecInput, '200')
  assert.equal(draft.CDC.eventsPerSecInput, '300')
  assert.equal(isDraftEqual(draft, savedDraft, [...phases]), false)
})

test('monitor policy staleness and single-flight merge handle slow >5s responses and error recovery', async () => {
  const siderSrc = fs.readFileSync(
    new URL(
      '../../../packages/dag/src/components/monitor/LeftSider.vue',
      import.meta.url,
    ),
    'utf8',
  )
  assert.match(siderSrc, /if \(inFlightThrottleRequest\?\.key === requestKey\)/)
  assert.match(siderSrc, /:live-status="effectiveThrottleLiveStatus"/)

  const activePolicy: any = {
    taskId: 't1',
    currentRunEpoch: 2,
    desiredVersion: 1,
    appliedVersion: 1,
    applyStatus: 'APPLIED',
    appliedPhases: { CDC: { enabled: true, eventsPerSec: 50 } },
    liveStatus: {
      taskId: 't1',
      throttlingActive: true,
      statusUnknown: false,
      policyConfigured: true,
      configuredPhases: ['CDC'],
      runEpoch: 2,
      lastReportedAtUtc: 1_000,
      activeWaits: [
        {
          phase: 'CDC',
          direction: 'OUTPUT',
          waitReason: 'RATE_WAIT',
          waitingDimensions: ['QPS'],
        },
      ],
      activeDimensionsByPhase: { CDC: ['QPS'] },
    },
  }

  // Fresh success stays active; failure or >15s silence transitions to statusUnknown without stale waits
  assert.equal(isThrottleMonitorPolicyStale(1_000, 10_000, false), false)
  assert.equal(
    resolveEffectiveThrottleLiveStatus(activePolicy, false, true)
      ?.throttlingActive,
    true,
  )
  assert.equal(
    isThrottleMonitorPolicyStale(
      1_000,
      1_000 + THROTTLE_MONITOR_FRESHNESS_MS + 1,
      false,
    ),
    true,
  )
  assert.equal(isThrottleMonitorPolicyStale(1_000, 2_000, true), true)

  const staleLive = resolveEffectiveThrottleLiveStatus(activePolicy, true, true)
  assert.equal(staleLive?.statusUnknown, true)
  assert.equal(staleLive?.throttlingActive, false)
  assert.deepEqual(staleLive?.activeWaits, [])

  // Stopped task is not overridden as unknown
  assert.equal(
    resolveEffectiveThrottleLiveStatus(activePolicy, true, false)
      ?.throttlingActive,
    true,
  )

  // Single-flight merge: overlapping 5s tick during a 7s response reuses the in-flight request and accepts v2
  let calls = 0
  let resolveSlow!: (v: any) => void
  let inFlight: Promise<any> | null = null
  let appliedPolicy: any = activePolicy
  const fetchOnce = () => {
    if (inFlight) return inFlight
    calls++
    inFlight = new Promise((r) => {
      resolveSlow = r
    })
      .then((res) => {
        appliedPolicy = res
      })
      .finally(() => {
        inFlight = null
      })
    return inFlight
  }

  const tick1 = fetchOnce()
  const tick2 = fetchOnce()
  assert.equal(tick1, tick2)
  assert.equal(calls, 1)
  resolveSlow({ ...activePolicy, desiredVersion: 2, appliedVersion: 2 })
  await tick1
  assert.equal(appliedPolicy.appliedVersion, 2)
})
