import {
  LintDiagnostic,
  DiagnosticSeverity,
  ParsedSchema,
  TableRelationship,
  QuickFix,
} from '../types';
import { findTable } from '../parser';

/**
 * Validate that all refs have corresponding backlinks
 * In Airtable, linked record fields always create a field in both tables
 */
export function validateBidirectionalLinks(schema: ParsedSchema): LintDiagnostic[] {
  const diagnostics: LintDiagnostic[] = [];

  for (const relationship of schema.relationships) {
    if (!relationship.hasBacklink) {
      const sourceTable = findTable(schema.tables, relationship.sourceTable);
      const targetTable = findTable(schema.tables, relationship.targetTable);

      if (!sourceTable || !targetTable) {
        continue;
      }

      // Find the field that defines this relationship
      const sourceField = sourceTable.fields.find(
        f => f.name === relationship.sourceField
      );

      if (!sourceField) {
        continue;
      }

      // Generate a suggested backlink field name
      const suggestedBacklinkName = generateBacklinkName(relationship.sourceTable);

      // Create the quick fix - add a ref in the target table
      const quickFix: QuickFix = {
        title: `Add backlink '${suggestedBacklinkName}' in '${targetTable.name}'`,
        edit: {
          range: {
            start: { line: targetTable.position.end.line, character: 0 },
            end: { line: targetTable.position.end.line, character: 0 },
          },
          newText: `  ${suggestedBacklinkName} multipleRecordLinks [ref: > ${sourceTable.name}.${sourceField.name}]\n`,
        },
      };

      diagnostics.push({
        code: 'missing-backlink',
        message: `Missing backlink: '${targetTable.name}' needs a linkedRecord field pointing back to '${sourceTable.name}'. Airtable links always create fields in both tables.`,
        severity: DiagnosticSeverity.Warning,
        range: {
          start: { line: sourceField.position.start.line, character: sourceField.position.start.column },
          end: { line: sourceField.position.end.line, character: sourceField.position.end.column },
        },
        source: 'dbml-airtable',
        data: { quickFix },
      });
    }
  }

  return diagnostics;
}

/**
 * Generate a suggested name for a backlink field
 */
function generateBacklinkName(sourceTable: string): string {
  const tableLower = sourceTable.toLowerCase();
  return pluralize(tableLower);
}

/**
 * Simple pluralization
 */
function pluralize(word: string): string {
  if (word.endsWith('s') || word.endsWith('x') || word.endsWith('ch') || word.endsWith('sh')) {
    return word + 'es';
  }
  if (word.endsWith('y') && !['a', 'e', 'i', 'o', 'u'].includes(word[word.length - 2])) {
    return word.slice(0, -1) + 'ies';
  }
  return word + 's';
}

/**
 * Check if a relationship represents a self-referential link
 */
export function isSelfReferential(relationship: TableRelationship): boolean {
  return relationship.sourceTable === relationship.targetTable;
}

/**
 * Get all missing backlinks for a specific table
 */
export function getMissingBacklinks(
  schema: ParsedSchema,
  tableName: string
): TableRelationship[] {
  return schema.relationships.filter(
    rel => rel.targetTable === tableName && !rel.hasBacklink
  );
}
