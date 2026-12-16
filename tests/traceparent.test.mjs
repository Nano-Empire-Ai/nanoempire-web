import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTraceparent,
  extractTraceContext,
  traceLogFields,
  attachTraceMeta,
} from '../lib/traceparent.ts';

function mockReq(headersObj = {}) {
  const map = new Map(
    Object.entries(headersObj).map(([k, v]) => [k.toLowerCase(), v])
  );
  return {
    headers: {
      get(name) {
        return map.get(String(name).toLowerCase()) ?? null;
      },
    },
  };
}

const VALID_META = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
const VALID_HDR_UNSAMPLED = '00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-00';

test('1. Valid params._meta.traceparent extracts trace_id, parent_span_id, sampled=true, source=_meta', () => {
  const ctx = extractTraceContext(mockReq(), { traceparent: VALID_META });
  assert.deepEqual(ctx, {
    version: '00',
    trace_id: '4bf92f3577b34da6a3ce929d0e0e4736',
    parent_span_id: '00f067aa0ba902b7',
    flags: '01',
    sampled: true,
    source: '_meta',
  });
});

test('2. Valid HTTP traceparent header only extracts source=header and sampled flag accurately', () => {
  const ctxSampled = extractTraceContext(mockReq({ traceparent: VALID_META }), undefined);
  assert.equal(ctxSampled.source, 'header');
  assert.equal(ctxSampled.trace_id, '4bf92f3577b34da6a3ce929d0e0e4736');
  assert.equal(ctxSampled.sampled, true);

  const ctxUnsampled = extractTraceContext(mockReq({ Traceparent: VALID_HDR_UNSAMPLED }), {});
  assert.equal(ctxUnsampled.source, 'header');
  assert.equal(ctxUnsampled.trace_id, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  assert.equal(ctxUnsampled.parent_span_id, 'bbbbbbbbbbbbbbbb');
  assert.equal(ctxUnsampled.sampled, false);
});

test('3. Precedence: params._meta.traceparent wins over HTTP traceparent header when both are valid', () => {
  const ctx = extractTraceContext(
    mockReq({ traceparent: VALID_HDR_UNSAMPLED }),
    { traceparent: VALID_META }
  );
  assert.equal(ctx.source, '_meta');
  assert.equal(ctx.trace_id, '4bf92f3577b34da6a3ce929d0e0e4736');
  assert.equal(ctx.sampled, true);
});

test('4. Rejects all-zero trace_id and all-zero parent_span_id', () => {
  assert.equal(
    parseTraceparent('00-00000000000000000000000000000000-00f067aa0ba902b7-01'),
    null
  );
  assert.equal(
    parseTraceparent('00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01'),
    null
  );
  assert.equal(
    parseTraceparent('00-00000000000000000000000000000000-0000000000000000-00'),
    null
  );
});

test('5. Rejects invalid W3C formats, uppercase hex, version ff, CRLF log-injection, and garbage', () => {
  const badInputs = [
    '',
    'not-a-traceparent',
    '00-4BF92F3577B34DA6A3CE929D0E0E4736-00F067AA0BA902B7-01', // uppercase
    'ff-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01', // invalid version ff
    '00-4bf92f3577b34da6a3ce929d0e0e473-00f067aa0ba902b7-01',  // short trace_id
    '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01-extra',
    `${VALID_META}\r\n{"injected":true}`,
    '00-zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz-00f067aa0ba902b7-01',
  ];
  for (const bad of badInputs) {
    assert.equal(parseTraceparent(bad), null, `Expected null for ${JSON.stringify(bad)}`);
    const ctx = extractTraceContext(mockReq({ traceparent: bad }), { traceparent: bad });
    assert.equal(ctx, null);
    const log = JSON.stringify(traceLogFields(ctx));
    assert.equal(log.includes('injected'), false);
    assert.equal(log.includes('not-a-traceparent'), false);
  }
});

test('6. Handles oversized (>128 chars) and non-string inputs safely without throwing', () => {
  const huge = 'a'.repeat(50_000);
  assert.equal(parseTraceparent(huge), null);
  assert.equal(parseTraceparent(null), null);
  assert.equal(parseTraceparent(undefined), null);
  assert.equal(parseTraceparent(12345), null);
  assert.equal(parseTraceparent([VALID_META]), null);
  assert.equal(parseTraceparent({ traceparent: VALID_META }), null);
  assert.equal(extractTraceContext(mockReq({ traceparent: huge }), [VALID_META]), null);
});

test('7. Ignores tracestate and baggage completely (never read, logged, or echoed)', () => {
  const ctx = extractTraceContext(
    mockReq({
      traceparent: VALID_META,
      tracestate: 'vendor=secret_pii_email@example.com',
      baggage: 'user_id=alice,ssn=123-45-6789',
    }),
    {
      traceparent: VALID_META,
      tracestate: 'vendor=meta_secret',
      baggage: 'token=super_secret',
    }
  );
  const serialized = JSON.stringify({
    ctx,
    log: traceLogFields(ctx),
    result: attachTraceMeta({ content: [{ type: 'text', text: '{}' }] }, ctx),
  });
  assert.equal(serialized.includes('secret_pii'), false);
  assert.equal(serialized.includes('123-45-6789'), false);
  assert.equal(serialized.includes('meta_secret'), false);
  assert.equal(serialized.includes('super_secret'), false);
  assert.equal(serialized.includes('tracestate'), false);
  assert.equal(serialized.includes('baggage'), false);
});

test('8. Absent traceparent yields byte-identical tool result (no _meta key added)', () => {
  const baseResult = {
    content: [{ type: 'text', text: '{"match_count":0,"matches":[]}' }],
  };
  const before = JSON.stringify(baseResult);
  const out = attachTraceMeta(baseResult, null);
  assert.equal(JSON.stringify(out), before);
  assert.equal('_meta' in out, false);
});

test('9. Valid traceparent additively echoes _meta.trace_id without altering content or verdict fields', () => {
  const ctx = extractTraceContext(mockReq(), { traceparent: VALID_META });
  const baseResult = {
    content: [{ type: 'text', text: '{"guard_verdict":"CLEAR","match_count":0}' }],
  };
  const out = attachTraceMeta(baseResult, ctx);
  assert.deepEqual(out.content, baseResult.content);
  assert.deepEqual(out._meta, { trace_id: '4bf92f3577b34da6a3ce929d0e0e4736' });
});
