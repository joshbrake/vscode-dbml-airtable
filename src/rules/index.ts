export { validateBidirectionalLinks, getMissingBacklinks, isSelfReferential } from './bidirectional-links';
export { validateFieldTypes, validateLinkedRecordRefs } from './field-types';

import { ParsedSchema, LintDiagnostic, LinterConfig } from '../types';
import { validateBidirectionalLinks } from './bidirectional-links';
import { validateFieldTypes, validateLinkedRecordRefs } from './field-types';

const DEFAULT_CONFIG: LinterConfig = {
  requireBidirectionalLinks: true,
  strictFieldTypes: true,
};

/**
 * Run all validation rules on a parsed schema
 */
export function runAllRules(
  schema: ParsedSchema,
  config: LinterConfig = DEFAULT_CONFIG
): LintDiagnostic[] {
  const diagnostics: LintDiagnostic[] = [];

  // Include parse errors
  diagnostics.push(...schema.errors);

  // Always check that multipleRecordLinks fields have refs
  diagnostics.push(...validateLinkedRecordRefs(schema));

  // Run enabled rules
  if (config.requireBidirectionalLinks) {
    diagnostics.push(...validateBidirectionalLinks(schema));
  }

  if (config.strictFieldTypes) {
    diagnostics.push(...validateFieldTypes(schema));
  }

  return diagnostics;
}
