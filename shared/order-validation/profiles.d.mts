/** Runtime validator checks the complete descriptor before use. */
export const syntheticOrderProfileV2: {
  id: string; version: string; service: string; purpose: "test-only";
  headers: { collection: string; keys: string[] };
  items: { collection: string; keys: string[] };
  coverage: { assumptions: string[] };
  [key: string]: unknown;
};
