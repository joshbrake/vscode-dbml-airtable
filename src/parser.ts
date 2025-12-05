import { Parser } from '@dbml/core';
import {
  AirtableField,
  AirtableTable,
  TableRelationship,
  ParsedSchema,
  LintDiagnostic,
  DiagnosticSeverity,
  AIRTABLE_FIELD_TYPES,
} from './types';

/**
 * Parse DBML content and extract schema information
 */
export function parseDBML(content: string): ParsedSchema {
  const tables: AirtableTable[] = [];
  const relationships: TableRelationship[] = [];
  const errors: LintDiagnostic[] = [];

  try {
    const database = Parser.parse(content, 'dbml');
    const schema = database.schemas[0];

    if (!schema) {
      return { tables, relationships, errors };
    }

    // Parse tables
    for (const table of schema.tables) {
      const parsedTable = parseTable(table);
      tables.push(parsedTable);
    }

    // Parse relationships from refs
    for (const ref of schema.refs) {
      const relationship = parseRef(ref);
      if (relationship) {
        relationships.push(relationship);
      }
    }

    // Update backlink status
    updateBacklinkStatus(relationships);

  } catch (e: any) {
    // Parse error from @dbml/core - extract message from various error formats
    let errorMessage = 'Unknown parse error';
    let startLine = 0;
    let startCol = 0;
    let endLine = 0;
    let endCol = 100;

    if (typeof e === 'string') {
      errorMessage = e;
    } else if (e?.message) {
      errorMessage = e.message;
    } else if (e?.diags && Array.isArray(e.diags) && e.diags.length > 0) {
      // @dbml/core may return errors in diags array
      const diag = e.diags[0];
      errorMessage = diag.message || JSON.stringify(diag);
      if (diag.location) {
        startLine = (diag.location.start?.line || 1) - 1;
        startCol = diag.location.start?.column || 0;
        endLine = (diag.location.end?.line || 1) - 1;
        endCol = diag.location.end?.column || 100;
      }
    } else {
      // Try to stringify the error
      try {
        errorMessage = JSON.stringify(e);
      } catch {
        errorMessage = String(e);
      }
    }

    // Also check for location on the error object itself
    if (e?.location) {
      startLine = (e.location.start?.line || 1) - 1;
      startCol = e.location.start?.column || 0;
      endLine = (e.location.end?.line || 1) - 1;
      endCol = e.location.end?.column || 100;
    }

    errors.push({
      code: 'parse-error',
      message: `DBML Parse Error: ${errorMessage}`,
      severity: DiagnosticSeverity.Error,
      range: {
        start: { line: startLine, character: startCol },
        end: { line: endLine, character: endCol },
      },
      source: 'dbml-airtable',
    });
  }

  return { tables, relationships, errors };
}

/**
 * Parse a table from DBML AST
 */
function parseTable(table: any): AirtableTable {
  const fields: AirtableField[] = [];

  for (const field of table.fields || []) {
    const parsedField = parseField(field);
    fields.push(parsedField);
  }

  return {
    name: table.name,
    alias: table.alias,
    fields,
    note: table.note,
    position: {
      // Convert from 1-based (parser) to 0-based (LSP) line numbers
      start: { line: (table.token?.start?.line || 1) - 1, column: table.token?.start?.column || 0 },
      end: { line: (table.token?.end?.line || 1) - 1, column: table.token?.end?.column || 0 },
    },
  };
}

/**
 * Parse a field from DBML AST
 */
function parseField(field: any): AirtableField {
  const typeName = field.type?.type_name || field.type || 'singleLineText';
  const isAirtableType = typeName in AIRTABLE_FIELD_TYPES;

  return {
    name: field.name,
    type: typeName,
    isAirtableType,
    note: field.note,
    isRequired: field.not_null || false,
    isPrimaryKey: field.pk || false,
    position: {
      // Convert from 1-based (parser) to 0-based (LSP) line numbers
      start: { line: (field.token?.start?.line || 1) - 1, column: field.token?.start?.column || 0 },
      end: { line: (field.token?.end?.line || 1) - 1, column: field.token?.end?.column || 0 },
    },
  };
}

/**
 * Parse a ref (relationship) from DBML AST
 */
function parseRef(ref: any): TableRelationship | null {
  const endpoints = ref.endpoints || [];
  if (endpoints.length !== 2) {
    return null;
  }

  const [source, target] = endpoints;

  return {
    sourceTable: source.tableName,
    sourceField: source.fieldNames?.[0] || '',
    targetTable: target.tableName,
    targetField: target.fieldNames?.[0],
    hasBacklink: false,
  };
}

/**
 * Update relationships with backlink status
 *
 * A relationship has a backlink if:
 * 1. The ref explicitly names both endpoints (targetField is set), OR
 * 2. There's another ref connecting the same two tables
 */
function updateBacklinkStatus(relationships: TableRelationship[]): void {
  for (const rel of relationships) {
    // If the ref explicitly names both fields, backlink is implicit
    if (rel.targetField) {
      rel.hasBacklink = true;
      continue;
    }

    // Otherwise check if there's another relationship between the same tables
    const hasBacklink = relationships.some(
      other =>
        other !== rel &&
        ((other.sourceTable === rel.targetTable && other.targetTable === rel.sourceTable) ||
         (other.sourceTable === rel.sourceTable && other.targetTable === rel.targetTable))
    );
    rel.hasBacklink = hasBacklink;
  }
}

/**
 * Find a table by name
 */
export function findTable(tables: AirtableTable[], name: string): AirtableTable | undefined {
  return tables.find(t => t.name === name || t.alias === name);
}

/**
 * Find a field in a table by name
 */
export function findField(table: AirtableTable, fieldName: string): AirtableField | undefined {
  return table.fields.find(f => f.name === fieldName);
}
