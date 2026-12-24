import { createHash, randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { evaluateDeliverable, type DeliverableGateInput } from '@/lib/deliverable-gate';
import { shredRfpDocument } from '@/lib/rfp-shredder';
import { extractTraceContext, traceLogFields, type TraceContext } from '@/lib/traceparent';
import { JWKS_URI, signAttestation, signCompactJws } from '@/lib/attestation';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface A2aPart {
  kind?: string;
  type?: string;
  text?: string;
  data?: Record<string, unknown>;
}

interface A2aMessage {
  kind?: string;
  messageId?: string;
  role?: string;
  contextId?: string;
  parts?: A2aPart[];
}

function attachHeaders(
  res: NextResponse,
  trace: TraceContext | null,
  agentProofJws?: string,
  verdictSha?: string,
): NextResponse {
  res.headers.set('Access-Control-Allow-Origin', '*');
  res.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.headers.set('Access-Control-Allow-Headers', 'Content-Type, traceparent, Authorization');
  const expose = ['X-Agent-Proof', 'X-Deliverable-Verdict-SHA256'];
  if (agentProofJws) res.headers.set('X-Agent-Proof', agentProofJws);
  if (verdictSha) res.headers.set('X-Deliverable-Verdict-SHA256', verdictSha);
  if (trace) {
    res.headers.set('X-Trace-Id', trace.trace_id);
    expose.push('X-Trace-Id');
  }
  res.headers.set('Access-Control-Expose-Headers', expose.join(', '));
  return res;
}

function rpcError(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown,
  status = 200,
): NextResponse {
  return NextResponse.json(
    {
      jsonrpc: '2.0',
      id: id ?? null,
      error: data !== undefined ? { code, message, data } : { code, message },
    },
    { status },
  );
}

function extractStructuredPayload(message: A2aMessage): {
  data: Record<string, unknown> | null;
  text: string;
} {
  const parts = Array.isArray(message.parts) ? message.parts : [];
  let data: Record<string, unknown> | null = null;
  const textChunks: string[] = [];

  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    if (part.data && typeof part.data === 'object' && !Array.isArray(part.data)) {
      data = part.data;
    }
    if (typeof part.text === 'string' && part.text.trim().length > 0) {
      const trimmed = part.text.trim();
      textChunks.push(trimmed);
      if (!data && trimmed.startsWith('{') && trimmed.endsWith('}')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            data = parsed as Record<string, unknown>;
          }
        } catch {
          /* plain natural-language text */
        }
      }
    }
  }

  return { data, text: textChunks.join('\n').trim() };
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, traceparent, Authorization',
      'Access-Control-Expose-Headers': 'X-Agent-Proof, X-Deliverable-Verdict-SHA256, X-Trace-Id',
    },
  });
}

export async function GET(req: NextRequest) {
  const trace = extractTraceContext(req);
  const res = NextResponse.json({
    protocol: 'A2A',
    protocolBinding: 'JSONRPC',
    protocolVersion: '1.0',
    endpoint: 'https://www.nanoempireai.com/api/a2a',
    agent_card: 'https://www.nanoempireai.com/.well-known/agent-card.json',
    jwks_uri: JWKS_URI,
    supported_methods: [
      'message/send',
      'SendMessage',
      'tasks/get',
      'GetTask',
      'agent/getAuthenticatedExtendedCard',
    ],
    skills: [
      {
        id: 'deliverable-verification-oracle',
        input_hint:
          'Send a DataPart (or JSON TextPart) with { "spec_clauses": [...], "deliverable_text": "...", "policy_checks": {...} }',
      },
      {
        id: 'recallguard-guard',
        input_hint:
          'Send a DataPart (or JSON TextPart) with { "items": [{ "name": "...", "brand": "..." }] }',
      },
      {
        id: 'bidshield-rfp-shredder',
        input_hint:
          'Send a DataPart (or JSON TextPart) with { "solicitation_text": "Section 3.1 ... shall ...", "solicitation_id": "PW-26-0118" }',
      },
    ],
    non_custodial: true,
  });
  return attachHeaders(res, trace);
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const trace = extractTraceContext(req);

  let body: JsonRpcRequest;
  try {
    body = await req.json();
  } catch {
    return attachHeaders(rpcError(null, -32700, 'Parse error: invalid JSON body', undefined, 400), trace);
  }

  if (!body || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
    return attachHeaders(
      rpcError(body?.id ?? null, -32600, 'Invalid Request: expected JSON-RPC 2.0 with method', undefined, 400),
      trace,
    );
  }

  const rpcId = body.id ?? null;
  const method = body.method;
  const params = (body.params && typeof body.params === 'object' ? body.params : {}) as Record<string, unknown>;

  if (method === 'tasks/get' || method === 'GetTask') {
    const taskId = typeof params.id === 'string' ? params.id : undefined;
    if (!taskId) {
      return attachHeaders(rpcError(rpcId, -32602, 'Invalid params: task id is required'), trace);
    }
    return attachHeaders(
      rpcError(
        rpcId,
        -32001,
        'Task not found: Nano Empire AI operates as a stateless non-custodial verification oracle; message/send completes synchronously and returns an offline-verifiable Ed25519 X-Agent-Proof JWS.',
        { taskId },
      ),
      trace,
    );
  }

  if (method === 'agent/getAuthenticatedExtendedCard') {
    const res = NextResponse.json({
      jsonrpc: '2.0',
      id: rpcId,
      result: {
        name: 'Nano Empire AI',
        url: 'https://www.nanoempireai.com/api/a2a',
        agent_card_uri: 'https://www.nanoempireai.com/.well-known/agent-card.json',
        jwks_uri: JWKS_URI,
        non_custodial: true,
      },
    });
    return attachHeaders(res, trace);
  }

  if (method !== 'message/send' && method !== 'SendMessage') {
    return attachHeaders(
      rpcError(rpcId, -32601, `Method not found: ${method}`, {
        supported_methods: ['message/send', 'SendMessage', 'tasks/get', 'GetTask', 'agent/getAuthenticatedExtendedCard'],
      }),
      trace,
    );
  }

  const message = params.message as A2aMessage | undefined;
  if (!message || typeof message !== 'object' || !Array.isArray(message.parts) || message.parts.length === 0) {
    return attachHeaders(
      rpcError(rpcId, -32602, 'Invalid params: params.message.parts (non-empty array) is required'),
      trace,
    );
  }

  const { data, text } = extractStructuredPayload(message);
  const nowIso = new Date().toISOString();
  const contextId =
    (typeof message.contextId === 'string' && message.contextId) ||
    (typeof params.contextId === 'string' && params.contextId) ||
    `ctx-${randomUUID()}`;

  // Route 1: Deliverable Verification Oracle (A2A-ESCROW-RFC-v0.1 + Ed25519 X-Agent-Proof)
  if (
    data &&
    data.spec_clauses &&
    typeof data.deliverable_text === 'string' &&
    data.deliverable_text.trim().length > 0
  ) {
    const rawEscrowId =
      typeof data.escrow_id === 'string'
        ? data.escrow_id
        : typeof data.escrowId === 'string'
          ? data.escrowId
          : undefined;

    const result = evaluateDeliverable({
      spec_clauses: data.spec_clauses as DeliverableGateInput['spec_clauses'],
      deliverable_text: data.deliverable_text,
      policy_checks: data.policy_checks as DeliverableGateInput['policy_checks'],
      escrow_id: rawEscrowId,
    });

    const pinBytes = Buffer.from(JSON.stringify(result.content_pins), 'utf8');
    const attestation = signAttestation(pinBytes);
    const proof = signCompactJws({
      iss: 'https://www.nanoempireai.com',
      sub: 'a2a_deliverable_verify_gate',
      iat: Math.floor(Date.now() / 1000),
      pass: result.pass,
      verdict: result.verdict,
      coverage_score: result.coverage_score,
      spec_sha256: result.content_pins.spec_sha256,
      deliverable_sha256: result.content_pins.deliverable_sha256,
      verdict_sha256: result.content_pins.verdict_sha256,
      reasons_count: result.reasons.length,
      non_custodial: true,
      ...(result.escrow_id ? { escrow_id: result.escrow_id } : {}),
      ...(trace ? { trace_id: trace.trace_id } : {}),
    });

    const taskId = `task-${result.content_pins.verdict_sha256.slice(0, 16)}`;
    const task = {
      kind: 'task',
      id: taskId,
      contextId,
      status: {
        state: 'completed',
        timestamp: nowIso,
        message: {
          kind: 'message',
          messageId: `msg-${randomUUID()}`,
          role: 'agent',
          contextId,
          taskId,
          parts: [{ kind: 'text', text: result.spoken_summary }],
        },
      },
      artifacts: [
        {
          artifactId: `verdict-${result.content_pins.verdict_sha256.slice(0, 12)}`,
          name: 'deliverable-verification-verdict',
          description:
            'Deterministic non-custodial deliverable verification verdict (A2A-ESCROW-RFC-v0.1) with Ed25519 X-Agent-Proof JWS.',
          parts: [
            { kind: 'text', text: result.spoken_summary },
            {
              kind: 'data',
              data: {
                ...result,
                attestation,
                proof_jws: proof.jws,
              },
            },
          ],
        },
      ],
      metadata: {
        skill: 'deliverable-verification-oracle',
        non_custodial: true,
        jwks_uri: JWKS_URI,
        pass: result.pass,
        verdict: result.verdict,
        verdict_sha256: result.content_pins.verdict_sha256,
      },
    };

    try {
      console.log(
        JSON.stringify({
          event: 'a2a_jsonrpc_task',
          skill: 'deliverable-verification-oracle',
          method,
          pass: result.pass,
          latency_ms: Math.max(0, Date.now() - startedAt),
          ...traceLogFields(trace),
        }),
      );
    } catch {
      /* non-fatal */
    }

    const res = NextResponse.json({ jsonrpc: '2.0', id: rpcId, result: task }, { status: 200 });
    return attachHeaders(res, trace, proof.jws, result.content_pins.verdict_sha256);
  }

  // Route 2: BidShield RFP Compliance Shredder (solicitation_text)
  if (data && typeof data.solicitation_text === 'string' && data.solicitation_text.trim().length > 0) {
    const shredded = shredRfpDocument({
      solicitation_text: data.solicitation_text,
      addenda_text: typeof data.addenda_text === 'string' ? data.addenda_text : undefined,
      solicitation_id: typeof data.solicitation_id === 'string' ? data.solicitation_id : undefined,
      naics_code: typeof data.naics_code === 'string' ? data.naics_code : undefined,
      max_clauses: 15,
    });
    const pinBytes = Buffer.from(
      JSON.stringify({
        solicitation_id: shredded.solicitation_id,
        matrix_sha256: shredded.matrix_sha256,
        total: shredded.summary.total_requirements_detected,
      }),
      'utf8',
    );
    const attestation = signAttestation(pinBytes);
    const proof = signCompactJws({
      iss: 'https://www.nanoempireai.com',
      sub: 'a2a_bidshield_rfp_shredder',
      iat: Math.floor(Date.now() / 1000),
      solicitation_id: shredded.solicitation_id,
      matrix_sha256: shredded.matrix_sha256,
      total_requirements: shredded.summary.total_requirements_detected,
      fatal_traps: shredded.summary.fatal_traps_count,
      non_custodial: true,
      ...(trace ? { trace_id: trace.trace_id } : {}),
    });
    const taskId = `task-shred-${shredded.matrix_sha256.slice(0, 16)}`;
    const task = {
      kind: 'task',
      id: taskId,
      contextId,
      status: {
        state: 'completed',
        timestamp: nowIso,
        message: {
          kind: 'message',
          messageId: `msg-${randomUUID()}`,
          role: 'agent',
          contextId,
          taskId,
          parts: [{ kind: 'text', text: shredded.spoken_summary }],
        },
      },
      artifacts: [
        {
          artifactId: `shred-${shredded.matrix_sha256.slice(0, 12)}`,
          name: 'bidshield-compliance-matrix',
          description: 'Deterministic 19-column RFP compliance matrix & Excel-safe CSV with Ed25519 X-Agent-Proof JWS.',
          parts: [
            { kind: 'text', text: shredded.spoken_summary },
            { kind: 'data', data: { ...shredded, attestation, proof_jws: proof.jws } },
          ],
        },
      ],
      metadata: {
        skill: 'bidshield-rfp-shredder',
        non_custodial: true,
        jwks_uri: JWKS_URI,
        matrix_sha256: shredded.matrix_sha256,
        fatal_traps: shredded.summary.fatal_traps_count,
      },
    };
    const res = NextResponse.json({ jsonrpc: '2.0', id: rpcId, result: task }, { status: 200 });
    return attachHeaders(res, trace, proof.jws, shredded.matrix_sha256);
  }

  // Route 3: RecallGuard Free Pre-Check (items array)
  if (data && Array.isArray(data.items) && data.items.length > 0) {
    let guardPayload: Record<string, unknown>;
    try {
      const upstream = await fetch('https://recallguard-api.vercel.app/api/v1/guard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'NanoEmpire-A2A-Bridge/1.0' },
        body: JSON.stringify({ items: data.items.slice(0, 10) }),
        signal: AbortSignal.timeout(10000),
      });
      guardPayload = (await upstream.json()) as Record<string, unknown>;
    } catch (err) {
      return attachHeaders(
        rpcError(rpcId, -32603, 'RecallGuard upstream check failed', {
          detail: err instanceof Error ? err.message : 'upstream_error',
        }),
        trace,
      );
    }

    const spokenSummary =
      typeof guardPayload.spoken_summary === 'string'
        ? guardPayload.spoken_summary
        : 'RecallGuard check completed. Verify with the manufacturer before purchase or resale.';
    const payloadSha = createHash('sha256').update(JSON.stringify(guardPayload)).digest('hex');
    const proof = signCompactJws({
      iss: 'https://www.nanoempireai.com',
      sub: 'a2a_recallguard_guard',
      iat: Math.floor(Date.now() / 1000),
      payload_sha256: payloadSha,
      non_custodial: true,
      ...(trace ? { trace_id: trace.trace_id } : {}),
    });

    const taskId = `task-rg-${payloadSha.slice(0, 16)}`;
    const task = {
      kind: 'task',
      id: taskId,
      contextId,
      status: {
        state: 'completed',
        timestamp: nowIso,
        message: {
          kind: 'message',
          messageId: `msg-${randomUUID()}`,
          role: 'agent',
          contextId,
          taskId,
          parts: [{ kind: 'text', text: spokenSummary }],
        },
      },
      artifacts: [
        {
          artifactId: `recallguard-${payloadSha.slice(0, 12)}`,
          name: 'recallguard-guard-result',
          description: 'North American CPSC, FDA, and Health Canada recall screening result.',
          parts: [
            { kind: 'text', text: spokenSummary },
            { kind: 'data', data: { ...guardPayload, proof_jws: proof.jws } },
          ],
        },
      ],
      metadata: {
        skill: 'recallguard-guard',
        non_custodial: true,
        jwks_uri: JWKS_URI,
        payload_sha256: payloadSha,
      },
    };

    const res = NextResponse.json({ jsonrpc: '2.0', id: rpcId, result: task }, { status: 200 });
    return attachHeaders(res, trace, proof.jws, payloadSha);
  }

  // Route 4: Paid x402 skills — quote, don't guess (A2A x402 census fix, 2026-12-24)
  // A structured request naming a paid skill returns input-required WITH x402 v2
  // payment terms + expected input shape, instead of generic capabilities.
  const PAID_SKILLS: Record<string, { amount: string; price_usd: string; resource: string; method: string; input_shape: Record<string, unknown>; example: Record<string, unknown> }> = {
    'recallguard-match': {
      amount: '10000', price_usd: '0.01', method: 'POST',
      resource: 'https://recallguard-api.vercel.app/api/v1/match',
      input_shape: { product_name: 'string (or upc/gtin)', brand: 'string (optional)', upc: 'string (optional)' },
      example: { product_name: 'Snuga Swing', brand: 'Fisher-Price' },
    },
    'recallguard-feed': {
      amount: '5000', price_usd: '0.005', method: 'GET',
      resource: 'https://recallguard-api.vercel.app/api/v1/feed',
      input_shape: { since: 'ISO date (optional)', limit: 'number (optional)' },
      example: { limit: 10 },
    },
    'recallguard-vin-decode': {
      amount: '30000', price_usd: '0.03', method: 'POST',
      resource: 'https://www.nanoempireai.com/api/vin/decode',
      input_shape: { vin: '17-character VIN string' },
      example: { vin: '1HGCM82633A004352' },
    },
  };
  const requestedSkill =
    (data && typeof data.skill === 'string' && data.skill) ||
    (data && typeof data.skillId === 'string' && data.skillId) ||
    (typeof (params.metadata as Record<string, unknown> | undefined)?.skill === 'string'
      ? ((params.metadata as Record<string, unknown>).skill as string)
      : '') ||
    Object.keys(PAID_SKILLS).find((id) => text.includes(id)) ||
    '';
  const paid = PAID_SKILLS[requestedSkill];
  if (paid) {
    const terms = {
      x402Version: 2,
      accepts: [
        {
          scheme: 'exact',
          network: 'eip155:8453',
          amount: paid.amount,
          asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
          payTo: '0x90E23A7b6F6494A879d05DDC4278D0e55Dec1e01',
          maxTimeoutSeconds: 60,
          extra: { name: 'USD Coin', version: '2' },
        },
      ],
      resource: { url: paid.resource, method: paid.method, description: `${requestedSkill} — $${paid.price_usd} USDC per call on Base` },
      facilitators: ['https://facilitator.payai.network', 'coinbase-x402-facilitator'],
      discovery: 'https://www.nanoempireai.com/.well-known/x402',
    };
    const quoteText = `${requestedSkill} is a paid skill: $${paid.price_usd} USDC per call on Base (x402 v2, scheme exact). Pay the HTTP endpoint ${paid.method} ${paid.resource} with a PAYMENT-SIGNATURE header; the unpaid call returns the same terms as a 402 PAYMENT-REQUIRED challenge. Expected input shape and example are in the data part. Failed calls do not settle.`;
    const taskId = `task-quote-${createHash('sha256').update(requestedSkill + nowIso).digest('hex').slice(0, 16)}`;
    const task = {
      kind: 'task',
      id: taskId,
      contextId,
      status: {
        state: 'input-required',
        timestamp: nowIso,
        message: {
          kind: 'message', messageId: `msg-${randomUUID()}`, role: 'agent', contextId, taskId,
          parts: [
            { kind: 'text', text: quoteText },
            { kind: 'data', data: { skill: requestedSkill, payment_terms: terms, input_shape: paid.input_shape, example_input: paid.example } },
          ],
        },
      },
      artifacts: [],
      metadata: { skill: requestedSkill, settlement: 'x402', price_usd: paid.price_usd, non_custodial: true, jwks_uri: JWKS_URI },
    };
    const res = NextResponse.json({ jsonrpc: '2.0', id: rpcId, result: task }, { status: 200 });
    return attachHeaders(res, trace);
  }

  // Route 3: General A2A Discovery / Conformance Ping Task
  const digest = createHash('sha256')
    .update(JSON.stringify({ method, text, data, ts: nowIso }))
    .digest('hex');
  const taskId = `task-info-${digest.slice(0, 16)}`;
  const summaryText =
    'Nano Empire AI A2A Verification Oracle is online. Send a DataPart with spec_clauses + deliverable_text for signed deliverable verification, or items[] for RecallGuard recall screening.';
  const proof = signCompactJws({
    iss: 'https://www.nanoempireai.com',
    sub: 'a2a_oracle_capabilities',
    iat: Math.floor(Date.now() / 1000),
    task_id: taskId,
    non_custodial: true,
    ...(trace ? { trace_id: trace.trace_id } : {}),
  });

  const task = {
    kind: 'task',
    id: taskId,
    contextId,
    status: {
      state: 'completed',
      timestamp: nowIso,
      message: {
        kind: 'message',
        messageId: `msg-${randomUUID()}`,
        role: 'agent',
        contextId,
        taskId,
        parts: [{ kind: 'text', text: summaryText }],
      },
    },
    artifacts: [
      {
        artifactId: `capabilities-${digest.slice(0, 12)}`,
        name: 'nanoempire-a2a-capabilities',
        description: 'Live non-custodial verification skills callable over A2A JSON-RPC 2.0.',
        parts: [
          { kind: 'text', text: summaryText },
          {
            kind: 'data',
            data: {
              agent_card: 'https://www.nanoempireai.com/.well-known/agent-card.json',
              jwks_uri: JWKS_URI,
              mcp_endpoint: 'https://www.nanoempireai.com/api/mcp',
              playground: 'https://www.nanoempireai.com/verify',
              skills: ['deliverable-verification-oracle', 'recallguard-guard', 'bidshield-rfp-shredder', 'recallguard-match', 'recallguard-feed', 'recallguard-vin-decode'],
              example_deliverable_part: {
                spec_clauses: ['Deliver OpenAPI 3.1 JSON spec', 'Include pytest test suite'],
                deliverable_text: 'Delivered OpenAPI 3.1 JSON spec with full pytest test suite passing.',
                policy_checks: { block_pii: true, block_secrets: true, max_budget_usd: 500, quoted_amount_usd: 450 },
              },
              example_recallguard_part: {
                items: [{ name: 'Snuga Swing', brand: 'Fisher-Price' }],
              },
              proof_jws: proof.jws,
            },
          },
        ],
      },
    ],
    metadata: {
      skill: 'oracle-capabilities',
      non_custodial: true,
      jwks_uri: JWKS_URI,
    },
  };

  const res = NextResponse.json({ jsonrpc: '2.0', id: rpcId, result: task }, { status: 200 });
  return attachHeaders(res, trace, proof.jws);
}
