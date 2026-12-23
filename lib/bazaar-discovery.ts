// Coinbase CDP Bazaar / Agentic Market discovery declarations (x402 v2).
// Shape per @x402/extensions/bazaar declareDiscoveryExtension():
// extensions.bazaar = { info: { input, output }, schema: <JSON Schema validating info> }
// The legacy `listing` block is preserved alongside info/schema for existing parsers.

export const BAZAAR_ICON_URL = 'https://www.nanoempireai.com/logo-400.png';
export const BAZAAR_SERVICE_NAME = 'RecallGuard';

type JsonSchema = Record<string, unknown>;

function bodyDiscovery(opts: {
  method: 'POST';
  bodyExample: Record<string, unknown>;
  bodySchema: JsonSchema;
  outputExample: Record<string, unknown>;
  outputSchema: JsonSchema;
}) {
  const info = {
    input: { type: 'http', method: opts.method, bodyType: 'json', body: opts.bodyExample },
    output: { type: 'json', example: opts.outputExample },
  };
  const schema = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    properties: {
      input: {
        type: 'object',
        properties: {
          type: { type: 'string', const: 'http' },
          method: { type: 'string', const: opts.method },
          bodyType: { type: 'string', const: 'json' },
          body: opts.bodySchema,
        },
        required: ['type', 'method', 'bodyType', 'body'],
      },
      output: {
        type: 'object',
        properties: {
          type: { type: 'string', const: 'json' },
          example: opts.outputSchema,
        },
        required: ['type', 'example'],
      },
    },
    required: ['input', 'output'],
  };
  return { info, schema };
}

function queryDiscovery(opts: {
  queryExample: Record<string, unknown>;
  querySchema: JsonSchema;
  outputExample: Record<string, unknown>;
  outputSchema: JsonSchema;
}) {
  const info = {
    input: { type: 'http', method: 'GET', queryParams: opts.queryExample },
    output: { type: 'json', example: opts.outputExample },
  };
  const schema = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    properties: {
      input: {
        type: 'object',
        properties: {
          type: { type: 'string', const: 'http' },
          method: { type: 'string', const: 'GET' },
          queryParams: opts.querySchema,
        },
        required: ['type', 'method', 'queryParams'],
      },
      output: {
        type: 'object',
        properties: {
          type: { type: 'string', const: 'json' },
          example: opts.outputSchema,
        },
        required: ['type', 'example'],
      },
    },
    required: ['input', 'output'],
  };
  return { info, schema };
}

const itemSchema: JsonSchema = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Product name, e.g. "Snuga Swing"' },
    brand: { type: 'string', description: 'Brand or manufacturer, e.g. "Fisher-Price"' },
    upc: { type: 'string', description: 'UPC/GTIN barcode digits for exact matching' },
  },
  anyOf: [{ required: ['name'] }, { required: ['upc'] }],
};

export const MATCH_DESCRIPTION =
  'RecallGuard Match ($0.01 USDC/call, x402 on Base): screen 1-100 inventory items by name, brand, or UPC/GTIN against 54,000+ US and Canadian product-recall records (US CPSC, US FDA food/drug/device, Health Canada), rebuilt daily. Returns scored recall matches with severity, hazard, remedy, and official record links. Use before listing, buying, or shipping consumer products.';

export const MATCH_BAZAAR = bodyDiscovery({
  method: 'POST',
  bodyExample: { items: [{ name: 'Snuga Swing', brand: 'Fisher-Price' }] },
  bodySchema: {
    type: 'object',
    properties: {
      items: { type: 'array', minItems: 1, maxItems: 100, items: itemSchema },
    },
    required: ['items'],
  },
  outputExample: {
    matches: [
      {
        recall_id: 'example-recall-id',
        severity: 'serious',
        hazard: 'Example hazard description from the official recall notice.',
        remedy: 'Example remedy from the official recall notice.',
      },
    ],
  },
  outputSchema: {
    type: 'object',
    properties: {
      matches: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            recall_id: { type: 'string' },
            severity: { type: 'string' },
            hazard: { type: 'string' },
            remedy: { type: 'string' },
          },
          additionalProperties: true,
        },
      },
    },
    additionalProperties: true,
  },
});

export const FEED_DESCRIPTION =
  'RecallGuard Feed ($0.005 USDC/call, x402 on Base): one page of normalized US and Canadian product recalls from a 54,000+ record corpus (US CPSC, US FDA food/drug/device, Health Canada), rebuilt daily. Filter by date, source, and severity; paginate with the opaque cursor. Use to monitor new recalls affecting a catalogue or inventory.';

export const FEED_BAZAAR = queryDiscovery({
  queryExample: { limit: 50 },
  querySchema: {
    type: 'object',
    properties: {
      since: { type: 'string', format: 'date', description: 'Only recalls with recall_date >= since (YYYY-MM-DD)' },
      until: { type: 'string', format: 'date', description: 'Only recalls with recall_date <= until (YYYY-MM-DD)' },
      source: {
        type: 'string',
        description: 'Comma-separated sources: cpsc, fda-food, fda-drug, fda-device, health-canada',
      },
      severity: {
        type: 'string',
        description: 'Comma-separated severities: serious, standard, class-i, class-ii, class-iii',
      },
      limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
      cursor: { type: 'string', description: 'Opaque cursor from next_cursor of the previous page' },
    },
  },
  outputExample: {
    data: [
      {
        recall_id: 'example-recall-id',
        source: 'cpsc',
        product: 'Example recalled product',
        hazard: 'Example hazard description from the official recall notice.',
        severity: 'serious',
        recall_date: '2026-12-01',
      },
    ],
    total: 54664,
    limit: 50,
    next_cursor: null,
    dataset_built_at: '2026-12-12T01:09:23Z',
  },
  outputSchema: {
    type: 'object',
    properties: {
      data: { type: 'array', items: { type: 'object', additionalProperties: true } },
      total: { type: 'integer' },
      limit: { type: 'integer' },
      next_cursor: { type: ['string', 'null'] },
      dataset_built_at: { type: 'string' },
    },
    additionalProperties: true,
  },
});

export const VIN_DESCRIPTION =
  'RecallGuard VIN Decode ($0.03 USDC/call, x402 on Base): decode an 11-17 character VIN via NHTSA vPIC (make, model, year, body class, plant) and match it against NHTSA safety recall campaigns for that vehicle. Use before buying, listing, or insuring a used vehicle.';

export const VIN_BAZAAR = bodyDiscovery({
  method: 'POST',
  bodyExample: { vin: '1HGCM82633A004352' },
  bodySchema: {
    type: 'object',
    properties: {
      vin: {
        type: 'string',
        pattern: '^[A-HJ-NPR-Za-hj-npr-z0-9]{11,17}$',
        description: '11-17 character vehicle identification number',
      },
      modelyear: { type: 'string', pattern: '^\\d{4}$', description: 'Optional 4-digit model year' },
    },
    required: ['vin'],
  },
  outputExample: {
    vin: '1HGCM82633A004352',
    decoded: { Make: 'HONDA', Model: 'Accord', ModelYear: '2003' },
    recall_campaigns: [],
    campaign_count: 0,
    cached: false,
  },
  outputSchema: {
    type: 'object',
    properties: {
      vin: { type: 'string' },
      decoded: { type: 'object', additionalProperties: { type: 'string' } },
      recall_campaigns: { type: 'array', items: { type: 'object', additionalProperties: true } },
      campaign_count: { type: 'integer' },
      cached: { type: 'boolean' },
    },
    additionalProperties: true,
  },
});

// Merge info+schema into an existing extensions object, preserving `listing`.
export function withBazaarDiscovery(
  extensions: Record<string, unknown> | undefined,
  discovery: { info: unknown; schema: unknown },
): Record<string, unknown> {
  const existing = (extensions?.bazaar ?? {}) as Record<string, unknown>;
  return {
    ...(extensions ?? {}),
    bazaar: { ...existing, info: discovery.info, schema: discovery.schema },
  };
}

export function enrichResource(
  resource: Record<string, unknown> | undefined,
  description: string,
  tags: string[],
): Record<string, unknown> {
  return {
    ...(resource ?? {}),
    description,
    mimeType: 'application/json',
    iconUrl: BAZAAR_ICON_URL,
    serviceName: BAZAAR_SERVICE_NAME,
    tags,
  };
}

export const TENDERS_DESCRIPTION =
  'BidShield Tender Feed ($0.05 USDC/call, x402 on Base): filtered live government tenders from an 800+ solicitation index rebuilt daily. Filter by keyword, closing window, minimum contract value, and jurisdiction. Returns solicitation id, buyer, NAICS, contract midpoint, closing time, mandatory gates, missing-annex count, and official notice URL. Free counts at ?preview=1. Use to find biddable work before deadlines.';

export const TENDERS_BAZAAR = queryDiscovery({
  queryExample: { closing_within_hours: 72, limit: 25 },
  querySchema: {
    type: 'object',
    properties: {
      keyword: { type: 'string', description: 'Match title, buyer, category, or description' },
      closing_within_hours: { type: 'number', description: 'Only tenders closing within this many hours' },
      min_value_usd: { type: 'number', description: 'Minimum contract midpoint in USD' },
      jurisdiction: { type: 'string', description: 'Substring match, e.g. Canada Federal' },
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
    },
  },
  outputExample: {
    data: [{ solicitation_id: 'MX-000000000000', title: 'Example tender', buyer: 'Example buyer',
      closes_at: '2026-12-20T14:00:00', contract_midpoint_usd: 250000,
      mandatory_gates: [], notice_url: 'https://example.invalid/notice' }],
    total_matching: 40, returned: 25, total_tenders: 932, closing_within_72h: 40,
    dataset_last_updated: '2026-12-14T02:21:43Z',
  },
  outputSchema: {
    type: 'object',
    properties: {
      data: { type: 'array', items: { type: 'object', additionalProperties: true } },
      total_matching: { type: 'integer' }, returned: { type: 'integer' },
      total_tenders: { type: 'integer' }, closing_within_72h: { type: 'integer' },
      dataset_last_updated: { type: ['string', 'null'] },
    },
    additionalProperties: true,
  },
});
