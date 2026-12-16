/**
 * W3C Trace Context (`traceparent`) extractor & strict validator (Phase 1).
 *
 * Dual-channel support per Anthropic / W3C specs:
 *   1. MCP `params._meta.traceparent` (Messages API / Managed Agents MCP connector)
 *   2. HTTP `traceparent` header fallback (Claude Code & standard REST callers)
 *
 * Security & privacy invariants:
 *   - Strict W3C regex: ^[0-9a-f]{2}-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$
 *   - Rejects version "ff", all-zero trace_id, all-zero parent_span_id, and oversized inputs (>128 chars)
 *   - Never logs or returns raw header strings (only validated parsed hex IDs)
 *   - Explicitly ignores `tracestate` and `baggage` (PII & log-injection surface)
 *   - Invalid or absent input always returns null (never fails a caller request)
 */

export type TraceSource = '_meta' | 'header';

export interface ParsedTraceparent {
  version: string;
  trace_id: string;
  parent_span_id: string;
  flags: string;
  sampled: boolean;
}

export interface TraceContext extends ParsedTraceparent {
  source: TraceSource;
}

const TRACEPARENT_RE = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_TRACE_ID = '00000000000000000000000000000000';
const ZERO_PARENT_ID = '0000000000000000';
const MAX_RAW_LENGTH = 128;

/**
 * Strictly parse a W3C `traceparent` value. Returns null on any invalid,
 * all-zero, wrong-case, non-string, or oversized input.
 */
export function parseTraceparent(raw: unknown): ParsedTraceparent | null {
  if (typeof raw !== 'string') return null;
  if (raw.length === 0 || raw.length > MAX_RAW_LENGTH) return null;

  const candidate = raw.trim();
  if (candidate.length !== 55) return null;

  const match = TRACEPARENT_RE.exec(candidate);
  if (!match) return null;

  const [, version, trace_id, parent_span_id, flags] = match;
  if (version === 'ff') return null;
  if (trace_id === ZERO_TRACE_ID || parent_span_id === ZERO_PARENT_ID) return null;

  const flagsByte = parseInt(flags, 16);
  const sampled = (flagsByte & 0x01) === 1;

  return { version, trace_id, parent_span_id, flags, sampled };
}

/**
 * Extract validated trace context from MCP `params._meta.traceparent` first,
 * falling back to HTTP `traceparent` header. Never reads `tracestate` or `baggage`.
 */
export function extractTraceContext(
  req: { headers?: { get(name: string): string | null } } | null | undefined,
  paramsMeta?: unknown,
): TraceContext | null {
  if (paramsMeta && typeof paramsMeta === 'object' && !Array.isArray(paramsMeta)) {
    const metaVal = (paramsMeta as Record<string, unknown>).traceparent;
    const parsedMeta = parseTraceparent(metaVal);
    if (parsedMeta) {
      return { ...parsedMeta, source: '_meta' };
    }
  }

  const headerVal = req?.headers?.get('traceparent') ?? null;
  const parsedHeader = parseTraceparent(headerVal);
  if (parsedHeader) {
    return { ...parsedHeader, source: 'header' };
  }

  return null;
}

/**
 * Build a safe, log-injection-free trace field object containing ONLY parsed
 * W3C hex identifiers (never raw strings, tracestate, or baggage).
 */
export function traceLogFields(trace: TraceContext | null): {
  trace_id: string | null;
  parent_span_id: string | null;
  sampled: boolean | null;
  source: TraceSource | null;
} {
  if (!trace) {
    return { trace_id: null, parent_span_id: null, sampled: null, source: null };
  }
  return {
    trace_id: trace.trace_id,
    parent_span_id: trace.parent_span_id,
    sampled: trace.sampled,
    source: trace.source,
  };
}

/**
 * Additively attach `_meta.trace_id` to an MCP tool result when valid trace
 * context is present. Returns `result` untouched (byte-identical) when absent.
 */
export function attachTraceMeta<T extends Record<string, unknown>>(
  result: T,
  trace: TraceContext | null,
): T & { _meta?: { trace_id: string } } {
  if (!trace) return result;
  return {
    ...result,
    _meta: { trace_id: trace.trace_id },
  };
}
