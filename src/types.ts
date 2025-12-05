/**
 * Airtable Field Types - used directly as DBML types
 */

export interface AirtableFieldTypeInfo {
  description: string;
  isLink?: boolean;
  requiresRef?: boolean;
}

export const AIRTABLE_FIELD_TYPES: Record<string, AirtableFieldTypeInfo> = {
  // Basic fields
  singleLineText: { description: 'Single line of text' },
  multilineText: { description: 'Long text with multiple lines' },
  richText: { description: 'Rich text with formatting' },
  number: { description: 'Numeric value' },
  percent: { description: 'Percentage value' },
  currency: { description: 'Currency value' },
  checkbox: { description: 'Boolean checkbox' },
  date: { description: 'Date without time' },
  dateTime: { description: 'Date with time' },
  email: { description: 'Email address' },
  url: { description: 'URL/web address' },
  phoneNumber: { description: 'Phone number' },
  duration: { description: 'Duration in seconds' },
  rating: { description: 'Star rating' },

  // Selection fields
  singleSelect: { description: 'Single selection from options' },
  multipleSelects: { description: 'Multiple selections from options' },

  // Attachment fields
  multipleAttachments: { description: 'File attachments' },

  // Link fields - these require refs
  multipleRecordLinks: {
    description: 'Link to records in another table',
    isLink: true,
    requiresRef: true,
  },

  // Computed fields
  formula: { description: 'Calculated value from formula' },
  rollup: { description: 'Aggregation from linked records' },
  lookup: { description: 'Value from linked record' },
  count: { description: 'Count of linked records' },

  // Auto fields
  autoNumber: { description: 'Auto-incrementing number' },
  createdTime: { description: 'Record creation timestamp' },
  lastModifiedTime: { description: 'Last modification timestamp' },
  createdBy: { description: 'User who created the record' },
  lastModifiedBy: { description: 'User who last modified' },

  // Special fields
  button: { description: 'Button to trigger actions' },
  barcode: { description: 'Barcode scanner field' },
};

export type AirtableFieldType = keyof typeof AIRTABLE_FIELD_TYPES;

export const AIRTABLE_TYPE_NAMES = Object.keys(AIRTABLE_FIELD_TYPES) as AirtableFieldType[];

/**
 * Parsed field information
 */
export interface AirtableField {
  name: string;
  type: string;
  isAirtableType: boolean;
  note?: string;
  linkedTable?: string;
  linkedField?: string;
  isRequired: boolean;
  isPrimaryKey: boolean;
  position: {
    start: { line: number; column: number };
    end: { line: number; column: number };
  };
}

/**
 * Parsed table information
 */
export interface AirtableTable {
  name: string;
  alias?: string;
  fields: AirtableField[];
  note?: string;
  position: {
    start: { line: number; column: number };
    end: { line: number; column: number };
  };
}

/**
 * Relationship between tables
 */
export interface TableRelationship {
  sourceTable: string;
  sourceField: string;
  targetTable: string;
  targetField?: string;
  hasBacklink: boolean;
}

/**
 * Lint diagnostic severity
 */
export enum DiagnosticSeverity {
  Error = 1,
  Warning = 2,
  Information = 3,
  Hint = 4,
}

/**
 * Lint diagnostic result
 */
export interface LintDiagnostic {
  code: string;
  message: string;
  severity: DiagnosticSeverity;
  range: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
  source: string;
  data?: {
    quickFix?: QuickFix;
  };
}

/**
 * Quick fix suggestion
 */
export interface QuickFix {
  title: string;
  edit: {
    range: {
      start: { line: number; character: number };
      end: { line: number; character: number };
    };
    newText: string;
  };
}

/**
 * Linter configuration
 */
export interface LinterConfig {
  requireBidirectionalLinks: boolean;
  strictFieldTypes: boolean;
}

/**
 * Parsed schema result
 */
export interface ParsedSchema {
  tables: AirtableTable[];
  relationships: TableRelationship[];
  errors: LintDiagnostic[];
}
