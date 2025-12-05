import {
  LintDiagnostic,
  DiagnosticSeverity,
  ParsedSchema,
  AIRTABLE_FIELD_TYPES,
  AIRTABLE_TYPE_NAMES,
} from '../types';

/**
 * Validate that fields use recognized Airtable field types
 */
export function validateFieldTypes(schema: ParsedSchema): LintDiagnostic[] {
  const diagnostics: LintDiagnostic[] = [];

  for (const table of schema.tables) {
    for (const field of table.fields) {
      // Only warn if it looks like an Airtable type but isn't recognized
      if (!field.isAirtableType && looksLikeAirtableType(field.type)) {
        const suggestions = findSimilarTypes(field.type);
        diagnostics.push({
          code: 'unknown-airtable-type',
          message: `Unknown field type '${field.type}'.${suggestions.length > 0 ? ` Did you mean: ${suggestions.join(', ')}?` : ''}`,
          severity: DiagnosticSeverity.Warning,
          range: {
            start: { line: field.position.start.line, character: field.position.start.column },
            end: { line: field.position.end.line, character: field.position.end.column },
          },
          source: 'dbml-airtable',
        });
      }
    }
  }

  return diagnostics;
}

/**
 * Validate that multipleRecordLinks fields have a ref defined
 */
export function validateLinkedRecordRefs(schema: ParsedSchema): LintDiagnostic[] {
  const diagnostics: LintDiagnostic[] = [];

  // Build set of fields involved in relationships (as source or target)
  const linkedFields = new Set<string>();
  for (const rel of schema.relationships) {
    linkedFields.add(`${rel.sourceTable}.${rel.sourceField}`);
    if (rel.targetField) {
      linkedFields.add(`${rel.targetTable}.${rel.targetField}`);
    }
  }

  // Check all multipleRecordLinks fields
  for (const table of schema.tables) {
    for (const field of table.fields) {
      if (field.type === 'multipleRecordLinks') {
        const fieldKey = `${table.name}.${field.name}`;
        if (!linkedFields.has(fieldKey)) {
          diagnostics.push({
            code: 'missing-ref',
            message: `Field '${field.name}' is type multipleRecordLinks but has no ref defined. Add a ref to specify which table it links to.`,
            severity: DiagnosticSeverity.Warning,
            range: {
              start: { line: field.position.start.line, character: field.position.start.column },
              end: { line: field.position.end.line, character: field.position.end.column },
            },
            source: 'dbml-airtable',
          });
        }
      }
    }
  }

  return diagnostics;
}

/**
 * Check if a type name looks like it's trying to be an Airtable type
 */
function looksLikeAirtableType(typeName: string): boolean {
  const lower = typeName.toLowerCase();
  // Check if it contains keywords that suggest Airtable types
  const airtableKeywords = [
    'text', 'select', 'link', 'record', 'attach', 'formula',
    'rollup', 'lookup', 'count', 'created', 'modified', 'auto',
    'check', 'date', 'time', 'email', 'url', 'phone', 'currency',
    'percent', 'rating', 'barcode', 'button', 'number', 'rich'
  ];
  return airtableKeywords.some(kw => lower.includes(kw));
}

/**
 * Find similar type names for suggestions
 */
function findSimilarTypes(input: string): string[] {
  const normalizedInput = input.toLowerCase();
  const suggestions: string[] = [];

  for (const typeName of AIRTABLE_TYPE_NAMES) {
    const normalizedType = typeName.toLowerCase();

    if (normalizedType.startsWith(normalizedInput) || normalizedInput.startsWith(normalizedType)) {
      suggestions.push(typeName);
      continue;
    }

    if (normalizedType.includes(normalizedInput) || normalizedInput.includes(normalizedType)) {
      suggestions.push(typeName);
      continue;
    }

    if (levenshteinDistance(normalizedInput, normalizedType) <= 3) {
      suggestions.push(typeName);
    }
  }

  return suggestions.slice(0, 3);
}

/**
 * Calculate Levenshtein distance between two strings
 */
function levenshteinDistance(a: string, b: string): number {
  const matrix: number[][] = [];

  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }

  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b[i - 1] === a[j - 1]) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }

  return matrix[b.length][a.length];
}
