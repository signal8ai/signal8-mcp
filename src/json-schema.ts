/**
 * The JSON Schema a tool's `inputSchema` is advertised as in `tools/list`.
 *
 * Mirrors the v2 MCP SDK's own conversion (standardSchemaToJsonSchema): the
 * schema's Standard JSON Schema face (`~standard.jsonSchema`, zod >= 4.2),
 * input side, draft 2020-12, with an object root. Because the schema converts
 * itself, `.describe()` text survives whichever zod copy the SDK resolves
 * (the cross-instance loss that kept these schemas on zod/v3 under the v1 SDK).
 *
 * Used by tests and by scripts/mcp/generate-tool-catalog.ts, which cannot
 * reach the SDK's internal converter.
 */

interface StandardJsonSchemaFace {
  '~standard'?: {
    jsonSchema?: {
      input: (opts: { target: string }) => Record<string, unknown>;
    };
  };
}

export function toolInputJsonSchema(schema: unknown): Record<string, unknown> {
  const face = (schema as StandardJsonSchemaFace | null)?.['~standard']?.jsonSchema;
  if (!face) {
    throw new Error('Schema does not implement ~standard.jsonSchema (needs zod >= 4.2)');
  }
  return { type: 'object', ...face.input({ target: 'draft-2020-12' }) };
}
