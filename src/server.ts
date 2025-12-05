import {
  createConnection,
  TextDocuments,
  ProposedFeatures,
  InitializeParams,
  InitializeResult,
  TextDocumentSyncKind,
  Diagnostic,
  DiagnosticSeverity as VSDiagnosticSeverity,
  CompletionItem,
  CompletionItemKind,
  Hover,
  MarkupKind,
  CodeAction,
  CodeActionKind,
  TextEdit,
  SemanticTokensBuilder,
  DocumentHighlight,
  DocumentHighlightKind,
  InlayHint,
  InlayHintKind,
  Location,
  WorkspaceEdit,
  Range,
  DocumentSymbol,
  SymbolKind,
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { parseDBML } from './parser';
import { runAllRules } from './rules';
import {
  DiagnosticSeverity,
  LinterConfig,
  AIRTABLE_FIELD_TYPES,
  AIRTABLE_TYPE_NAMES,
} from './types';

// Create connection and document manager
const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);

// Configuration
let linterConfig: LinterConfig = {
  requireBidirectionalLinks: true,
  strictFieldTypes: true,
};

// Semantic token legend
const TOKEN_TYPES = ['linkedField'];
const TOKEN_MODIFIERS: string[] = [];

connection.onInitialize((_params: InitializeParams): InitializeResult => {
  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      completionProvider: {
        triggerCharacters: [' '],
        resolveProvider: true,
      },
      hoverProvider: true,
      codeActionProvider: {
        codeActionKinds: [CodeActionKind.QuickFix],
      },
      semanticTokensProvider: {
        legend: {
          tokenTypes: TOKEN_TYPES,
          tokenModifiers: TOKEN_MODIFIERS,
        },
        full: true,
      },
      documentHighlightProvider: true,
      inlayHintProvider: true,
      definitionProvider: true,
      renameProvider: {
        prepareProvider: true,
      },
      documentSymbolProvider: true,
    },
  };
});

// Handle configuration changes
connection.onDidChangeConfiguration((change) => {
  if (change.settings?.dbmlAirtable) {
    const settings = change.settings.dbmlAirtable;
    linterConfig = {
      requireBidirectionalLinks: settings.requireBidirectionalLinks ?? true,
      strictFieldTypes: settings.strictFieldTypes ?? true,
    };

    // Revalidate all open documents
    documents.all().forEach(validateDocument);
  }
});

// Validate document when it changes
documents.onDidChangeContent((change) => {
  validateDocument(change.document);
});

/**
 * Validate a document and send diagnostics
 */
function validateDocument(document: TextDocument): void {
  const text = document.getText();
  const schema = parseDBML(text);
  const lintResults = runAllRules(schema, linterConfig);

  const diagnostics: Diagnostic[] = lintResults.map((result) => ({
    severity: mapSeverity(result.severity),
    range: {
      start: { line: result.range.start.line, character: result.range.start.character },
      end: { line: result.range.end.line, character: result.range.end.character },
    },
    message: result.message,
    source: result.source,
    code: result.code,
    data: result.data,
  }));

  connection.sendDiagnostics({ uri: document.uri, diagnostics });
}

/**
 * Map internal severity to VS Code severity
 */
function mapSeverity(severity: DiagnosticSeverity): VSDiagnosticSeverity {
  switch (severity) {
    case DiagnosticSeverity.Error:
      return VSDiagnosticSeverity.Error;
    case DiagnosticSeverity.Warning:
      return VSDiagnosticSeverity.Warning;
    case DiagnosticSeverity.Information:
      return VSDiagnosticSeverity.Information;
    case DiagnosticSeverity.Hint:
      return VSDiagnosticSeverity.Hint;
    default:
      return VSDiagnosticSeverity.Warning;
  }
}

// Provide completions for Airtable field types
connection.onCompletion((params): CompletionItem[] => {
  const document = documents.get(params.textDocument.uri);
  if (!document) {
    return [];
  }

  const text = document.getText();
  const offset = document.offsetAt(params.position);
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const linePrefix = text.substring(lineStart, offset);

  // Complete field types after field name (e.g., "name ")
  if (linePrefix.match(/^\s*\w+\s+$/)) {
    return AIRTABLE_TYPE_NAMES.map((typeName) => {
      const typeInfo = AIRTABLE_FIELD_TYPES[typeName];
      return {
        label: typeName,
        kind: CompletionItemKind.TypeParameter,
        detail: typeInfo.description,
        documentation: {
          kind: MarkupKind.Markdown,
          value: `**${typeName}**\n\n${typeInfo.description}`,
        },
        insertText: typeName,
      };
    });
  }

  return [];
});

// Resolve completion item
connection.onCompletionResolve((item: CompletionItem): CompletionItem => {
  return item;
});

// Provide hover information
connection.onHover((params): Hover | null => {
  const document = documents.get(params.textDocument.uri);
  if (!document) {
    return null;
  }

  const text = document.getText();
  const schema = parseDBML(text);
  const position = params.position;

  // Find what's under the cursor
  for (const table of schema.tables) {
    for (const field of table.fields) {
      if (isPositionInRange(position, field.position)) {
        const typeInfo = field.isAirtableType ? AIRTABLE_FIELD_TYPES[field.type] : null;

        let content = `**Field: ${field.name}**\n\n`;
        content += `- Type: \`${field.type}\`\n`;

        if (typeInfo) {
          content += `- Description: ${typeInfo.description}\n`;
        }

        if (field.note) {
          content += `- Note: ${field.note}\n`;
        }

        // Add link relationship info for multipleRecordLinks fields
        if (field.type === 'multipleRecordLinks') {
          const fieldKey = `${table.name}.${field.name}`;

          // Check outgoing links (this field declares a ref)
          for (const rel of schema.relationships) {
            if (rel.sourceTable === table.name && rel.sourceField === field.name) {
              content += `\n**Links to:** \`${rel.targetTable}.${rel.targetField || '*'}\`\n`;
            }
            // Check incoming links (another field refs this one)
            if (rel.targetTable === table.name && rel.targetField === field.name) {
              content += `\n**Linked from:** \`${rel.sourceTable}.${rel.sourceField}\`\n`;
            }
          }
        }

        return {
          contents: {
            kind: MarkupKind.Markdown,
            value: content,
          },
        };
      }
    }
  }

  return null;
});

/**
 * Check if a position is within a range
 */
function isPositionInRange(
  position: { line: number; character: number },
  range: { start: { line: number; column: number }; end: { line: number; column: number } }
): boolean {
  if (position.line < range.start.line || position.line > range.end.line) {
    return false;
  }
  if (position.line === range.start.line && position.character < range.start.column) {
    return false;
  }
  if (position.line === range.end.line && position.character > range.end.column) {
    return false;
  }
  return true;
}

/**
 * Find a field within a specific table
 * Returns { line, char, length } or null if not found
 */
function findFieldInTable(
  lines: string[],
  tableName: string,
  fieldName: string,
  fieldType: string
): { line: number; char: number; length: number } | null {
  let inTargetTable = false;

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];

    // Check for table start
    const tableMatch = lineText.match(/^Table\s+(\w+)/);
    if (tableMatch) {
      inTargetTable = tableMatch[1] === tableName;
      continue;
    }

    // Check for table end
    if (lineText.match(/^\}/)) {
      if (inTargetTable) {
        // We've exited the target table without finding the field
        return null;
      }
      continue;
    }

    // If we're in the target table, look for the field
    if (inTargetTable) {
      const regex = new RegExp(`^(\\s*)(${fieldName})\\s+${fieldType}`);
      const match = lineText.match(regex);
      if (match) {
        return {
          line: i,
          char: match[1].length,
          length: fieldName.length,
        };
      }
    }
  }

  return null;
}

// Provide code actions (quick fixes)
connection.onCodeAction((params): CodeAction[] => {
  const diagnostics = params.context.diagnostics;
  const actions: CodeAction[] = [];

  for (const diagnostic of diagnostics) {
    if (diagnostic.data?.quickFix) {
      const quickFix = diagnostic.data.quickFix;
      actions.push({
        title: quickFix.title,
        kind: CodeActionKind.QuickFix,
        diagnostics: [diagnostic],
        edit: {
          changes: {
            [params.textDocument.uri]: [
              TextEdit.insert(
                { line: quickFix.edit.range.start.line, character: quickFix.edit.range.start.character },
                quickFix.edit.newText
              ),
            ],
          },
        },
      });
    }
  }

  return actions;
});

// Semantic tokens - color multipleRecordLinks fields
connection.languages.semanticTokens.on((params) => {
  const document = documents.get(params.textDocument.uri);
  if (!document) {
    return { data: [] };
  }

  const text = document.getText();
  const lines = text.split('\n');
  const schema = parseDBML(text);
  const builder = new SemanticTokensBuilder();

  // Collect all linked fields with their positions
  const tokens: { line: number; char: number; length: number }[] = [];

  // Try to use parsed schema first
  if (schema.tables.length > 0) {
    for (const table of schema.tables) {
      for (const field of table.fields) {
        if (field.type === 'multipleRecordLinks') {
          const pos = findFieldInTable(lines, table.name, field.name, field.type);
          if (pos) {
            tokens.push(pos);
          }
        }
      }
    }
  }

  // Fallback: use regex to find multipleRecordLinks even when parsing fails
  if (tokens.length === 0) {
    const regex = /^(\s*)(\w+)\s+multipleRecordLinks/;
    for (let i = 0; i < lines.length; i++) {
      const match = lines[i].match(regex);
      if (match) {
        tokens.push({
          line: i,
          char: match[1].length,
          length: match[2].length,
        });
      }
    }
  }

  // Sort tokens by line then character (required by LSP)
  tokens.sort((a, b) => a.line - b.line || a.char - b.char);

  for (const token of tokens) {
    builder.push(token.line, token.char, token.length, 0, 0);
  }

  return builder.build();
});

// Document highlights - highlight both ends of a link relationship
connection.onDocumentHighlight((params): DocumentHighlight[] | null => {
  const document = documents.get(params.textDocument.uri);
  if (!document) {
    return null;
  }

  const text = document.getText();
  const schema = parseDBML(text);
  const position = params.position;

  // Find the field under cursor
  let currentTable: string | null = null;
  let currentField: string | null = null;
  let currentFieldPosition: { start: { line: number; column: number }; end: { line: number; column: number } } | null = null;

  for (const table of schema.tables) {
    for (const field of table.fields) {
      if (isPositionInRange(position, field.position)) {
        currentTable = table.name;
        currentField = field.name;
        currentFieldPosition = field.position;
        break;
      }
    }
    if (currentField) break;
  }

  if (!currentField || !currentTable || !currentFieldPosition) {
    return null;
  }

  const highlights: DocumentHighlight[] = [];

  // Add highlight for current field
  highlights.push({
    range: {
      start: { line: currentFieldPosition.start.line, character: currentFieldPosition.start.column },
      end: { line: currentFieldPosition.end.line, character: currentFieldPosition.end.column },
    },
    kind: DocumentHighlightKind.Text,
  });

  // Find relationships involving this field and highlight the other end
  for (const rel of schema.relationships) {
    let otherTableName: string | null = null;
    let otherFieldName: string | null = null;

    if (rel.sourceTable === currentTable && rel.sourceField === currentField) {
      otherTableName = rel.targetTable;
      otherFieldName = rel.targetField || null;
    } else if (rel.targetTable === currentTable && rel.targetField === currentField) {
      otherTableName = rel.sourceTable;
      otherFieldName = rel.sourceField;
    }

    if (otherTableName && otherFieldName) {
      const otherTable = schema.tables.find(t => t.name === otherTableName);
      if (otherTable) {
        const otherField = otherTable.fields.find(f => f.name === otherFieldName);
        if (otherField) {
          highlights.push({
            range: {
              start: { line: otherField.position.start.line, character: otherField.position.start.column },
              end: { line: otherField.position.end.line, character: otherField.position.end.column },
            },
            kind: DocumentHighlightKind.Read,
          });
        }
      }
    }
  }

  return highlights.length > 1 ? highlights : null;
});

// Inlay hints - show -> table.field for backlink fields that don't declare their own ref
connection.languages.inlayHint.on((params): InlayHint[] | null => {
  const document = documents.get(params.textDocument.uri);
  if (!document) {
    return null;
  }

  const text = document.getText();
  const lines = text.split('\n');
  const schema = parseDBML(text);
  const hints: InlayHint[] = [];

  // Build map of fields that are part of a ref but on the "other side"
  // With ref: < syntax, sourceField is the field WITHOUT the ref declaration
  // and targetField is the field WITH the ref declaration
  const linkedFrom = new Map<string, { table: string; field: string }>();
  for (const rel of schema.relationships) {
    // sourceField doesn't have the ref declaration - it points to targetField which does
    const sourceKey = `${rel.sourceTable}.${rel.sourceField}`;
    if (rel.targetField) {
      linkedFrom.set(sourceKey, { table: rel.targetTable, field: rel.targetField });
    }
  }

  // Show hint for multipleRecordLinks fields that are linked FROM another field
  for (const table of schema.tables) {
    for (const field of table.fields) {
      if (field.type !== 'multipleRecordLinks') {
        continue;
      }

      const fieldKey = `${table.name}.${field.name}`;
      const link = linkedFrom.get(fieldKey);

      if (link) {
        // Find the actual line containing this field in the correct table
        const pos = findFieldInTable(lines, table.name, field.name, field.type);
        if (pos) {
          const lineLength = lines[pos.line]?.length || 0;
          hints.push({
            position: { line: pos.line, character: lineLength },
            label: ` -> ${link.table}.${link.field}`,
            kind: InlayHintKind.Type,
            paddingLeft: true,
          });
        }
      }
    }
  }

  return hints;
});

// Go-to-definition - navigate to linked field
connection.onDefinition((params): Location | null => {
  const document = documents.get(params.textDocument.uri);
  if (!document) {
    return null;
  }

  const text = document.getText();
  const schema = parseDBML(text);
  const position = params.position;

  // Find the field under cursor
  for (const table of schema.tables) {
    for (const field of table.fields) {
      if (field.type !== 'multipleRecordLinks') {
        continue;
      }
      if (!isPositionInRange(position, field.position)) {
        continue;
      }

      // Find relationships for this field
      for (const rel of schema.relationships) {
        let targetTableName: string | null = null;
        let targetFieldName: string | null = null;

        if (rel.sourceTable === table.name && rel.sourceField === field.name && rel.targetField) {
          // This field declares a ref - go to target
          targetTableName = rel.targetTable;
          targetFieldName = rel.targetField;
        } else if (rel.targetTable === table.name && rel.targetField === field.name) {
          // This field is a target - go to source
          targetTableName = rel.sourceTable;
          targetFieldName = rel.sourceField;
        }

        if (targetTableName && targetFieldName) {
          const targetTable = schema.tables.find(t => t.name === targetTableName);
          if (targetTable) {
            const targetField = targetTable.fields.find(f => f.name === targetFieldName);
            if (targetField) {
              return {
                uri: params.textDocument.uri,
                range: {
                  start: { line: targetField.position.start.line, character: targetField.position.start.column },
                  end: { line: targetField.position.end.line, character: targetField.position.end.column },
                },
              };
            }
          }
        }
      }
    }
  }

  return null;
});

// Document symbols - provide outline view with tables, table groups, and fields
connection.onDocumentSymbol((params): DocumentSymbol[] => {
  const document = documents.get(params.textDocument.uri);
  if (!document) {
    return [];
  }

  const text = document.getText();
  const lines = text.split('\n');
  const symbols: DocumentSymbol[] = [];

  let currentTable: DocumentSymbol | null = null;
  let currentTableGroup: DocumentSymbol | null = null;
  let tableStartLine = 0;
  let tableGroupStartLine = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Check for TableGroup start
    const tableGroupMatch = line.match(/^TableGroup\s+"([^"]+)"\s*\{/);
    if (tableGroupMatch) {
      currentTableGroup = {
        name: tableGroupMatch[1],
        kind: SymbolKind.Namespace,
        range: {
          start: { line: i, character: 0 },
          end: { line: i, character: line.length },
        },
        selectionRange: {
          start: { line: i, character: line.indexOf(tableGroupMatch[1]) },
          end: { line: i, character: line.indexOf(tableGroupMatch[1]) + tableGroupMatch[1].length },
        },
        children: [],
      };
      tableGroupStartLine = i;
      continue;
    }

    // Check for TableGroup end
    if (currentTableGroup && line.match(/^\}/)) {
      currentTableGroup.range.end = { line: i, character: line.length };
      symbols.push(currentTableGroup);
      currentTableGroup = null;
      continue;
    }

    // Check for Table start
    const tableMatch = line.match(/^Table\s+(\w+)/);
    if (tableMatch) {
      // Close previous table if any
      if (currentTable) {
        currentTable.range.end = { line: i - 1, character: 0 };
        symbols.push(currentTable);
      }

      currentTable = {
        name: tableMatch[1],
        kind: SymbolKind.Class,
        range: {
          start: { line: i, character: 0 },
          end: { line: i, character: line.length },
        },
        selectionRange: {
          start: { line: i, character: line.indexOf(tableMatch[1]) },
          end: { line: i, character: line.indexOf(tableMatch[1]) + tableMatch[1].length },
        },
        children: [],
      };
      tableStartLine = i;
      continue;
    }

    // Check for Table end
    if (currentTable && line.match(/^\}/)) {
      currentTable.range.end = { line: i, character: line.length };
      symbols.push(currentTable);
      currentTable = null;
      continue;
    }

    // Check for field definition inside a table
    if (currentTable) {
      const fieldMatch = line.match(/^(\s*)(\w+)\s+(\w+)/);
      if (fieldMatch && fieldMatch[2] !== 'Table') {
        const fieldName = fieldMatch[2];
        const fieldType = fieldMatch[3];
        const fieldStart = fieldMatch[1].length;

        const fieldSymbol: DocumentSymbol = {
          name: fieldName,
          detail: fieldType,
          kind: fieldType === 'multipleRecordLinks' ? SymbolKind.Reference : SymbolKind.Field,
          range: {
            start: { line: i, character: 0 },
            end: { line: i, character: line.length },
          },
          selectionRange: {
            start: { line: i, character: fieldStart },
            end: { line: i, character: fieldStart + fieldName.length },
          },
        };

        currentTable.children?.push(fieldSymbol);
      }
    }
  }

  // Close any remaining open table
  if (currentTable) {
    currentTable.range.end = { line: lines.length - 1, character: 0 };
    symbols.push(currentTable);
  }

  return symbols;
});

// Prepare rename - check if cursor is on a renameable symbol
connection.onPrepareRename((params) => {
  const document = documents.get(params.textDocument.uri);
  if (!document) {
    return null;
  }

  const text = document.getText();
  const lines = text.split('\n');
  const line = lines[params.position.line] || '';

  // Check if cursor is on a table name in "Table tablename {"
  const tableMatch = line.match(/^Table\s+(\w+)/);
  if (tableMatch) {
    const tableNameStart = line.indexOf(tableMatch[1]);
    const tableNameEnd = tableNameStart + tableMatch[1].length;
    if (params.position.character >= tableNameStart && params.position.character <= tableNameEnd) {
      return {
        range: {
          start: { line: params.position.line, character: tableNameStart },
          end: { line: params.position.line, character: tableNameEnd },
        },
        placeholder: tableMatch[1],
      };
    }
  }

  // Check if cursor is on a field name in a field definition "fieldname type [...]"
  const fieldDefMatch = line.match(/^(\s*)(\w+)\s+\w+/);
  if (fieldDefMatch && !line.match(/^Table\s/)) {
    const fieldNameStart = fieldDefMatch[1].length;
    const fieldNameEnd = fieldNameStart + fieldDefMatch[2].length;
    if (params.position.character >= fieldNameStart && params.position.character <= fieldNameEnd) {
      return {
        range: {
          start: { line: params.position.line, character: fieldNameStart },
          end: { line: params.position.line, character: fieldNameEnd },
        },
        placeholder: fieldDefMatch[2],
      };
    }
  }

  // Check if cursor is on a field name in a ref "tablename.fieldname"
  const refFieldRegex = /(\w+)\.(\w+)/g;
  let refMatch;
  while ((refMatch = refFieldRegex.exec(line)) !== null) {
    const fieldStart = refMatch.index + refMatch[1].length + 1; // after "tablename."
    const fieldEnd = fieldStart + refMatch[2].length;
    if (params.position.character >= fieldStart && params.position.character <= fieldEnd) {
      return {
        range: {
          start: { line: params.position.line, character: fieldStart },
          end: { line: params.position.line, character: fieldEnd },
        },
        placeholder: refMatch[2],
      };
    }
  }

  return null;
});

// Helper to find which table a line belongs to
function findTableForLine(lines: string[], lineNum: number): string | null {
  for (let i = lineNum; i >= 0; i--) {
    const tableMatch = lines[i].match(/^Table\s+(\w+)/);
    if (tableMatch) {
      return tableMatch[1];
    }
  }
  return null;
}

// Rename - find all references and return edits
connection.onRenameRequest((params): WorkspaceEdit | null => {
  const document = documents.get(params.textDocument.uri);
  if (!document) {
    return null;
  }

  const text = document.getText();
  const lines = text.split('\n');
  const line = lines[params.position.line] || '';

  // Use a Set to track edit positions and avoid duplicates
  const editPositions = new Set<string>();
  const edits: TextEdit[] = [];

  const addEdit = (lineNum: number, start: number, length: number) => {
    const key = `${lineNum}:${start}`;
    if (!editPositions.has(key)) {
      editPositions.add(key);
      edits.push({
        range: { start: { line: lineNum, character: start }, end: { line: lineNum, character: start + length } },
        newText: params.newName,
      });
    }
  };

  // Check if renaming a table
  const tableMatch = line.match(/^Table\s+(\w+)/);
  if (tableMatch) {
    const oldName = tableMatch[1];
    const tableNameStart = line.indexOf(oldName);
    const tableNameEnd = tableNameStart + oldName.length;

    if (params.position.character >= tableNameStart && params.position.character <= tableNameEnd) {
      // Find all occurrences of the table name
      let inTableGroup = false;

      for (let i = 0; i < lines.length; i++) {
        const currentLine = lines[i];

        // Track if we're inside a TableGroup block
        if (currentLine.match(/^TableGroup\s/)) {
          inTableGroup = true;
        }
        if (inTableGroup && currentLine.match(/^\}/)) {
          inTableGroup = false;
        }

        // Table definition: "Table tablename {"
        const tableDef = currentLine.match(new RegExp(`^(Table\\s+)(${oldName})(\\s*\\{?)`));
        if (tableDef) {
          addEdit(i, tableDef[1].length, oldName.length);
          continue;
        }

        // Table name inside TableGroup (just the table name on its own line)
        if (inTableGroup) {
          const tableGroupEntry = currentLine.match(new RegExp(`^(\\s*)(${oldName})(\\s*)$`));
          if (tableGroupEntry) {
            addEdit(i, tableGroupEntry[1].length, oldName.length);
            continue;
          }
        }

        // Find tablename.fieldname pattern anywhere in the line
        const tableRefRegex = new RegExp(`(?<![\\w])(${oldName})\\.\\w+`, 'g');
        let refMatch;
        while ((refMatch = tableRefRegex.exec(currentLine)) !== null) {
          addEdit(i, refMatch.index, oldName.length);
        }
      }

      return { changes: { [params.textDocument.uri]: edits } };
    }
  }

  // Check if renaming a field in a field definition
  const fieldDefMatch = line.match(/^(\s*)(\w+)\s+\w+/);
  if (fieldDefMatch && !line.match(/^Table\s/)) {
    const fieldNameStart = fieldDefMatch[1].length;
    const fieldNameEnd = fieldNameStart + fieldDefMatch[2].length;

    if (params.position.character >= fieldNameStart && params.position.character <= fieldNameEnd) {
      const oldFieldName = fieldDefMatch[2];
      const tableName = findTableForLine(lines, params.position.line);

      if (tableName) {
        // Find all occurrences of tablename.fieldname and the field definition
        for (let i = 0; i < lines.length; i++) {
          const currentLine = lines[i];

          // Field definition in its table
          if (i === params.position.line) {
            addEdit(i, fieldNameStart, oldFieldName.length);
            continue;
          }

          // Find tablename.fieldname pattern
          const fieldRefRegex = new RegExp(`(${tableName})\\.(${oldFieldName})(?![\\w])`, 'g');
          let refMatch;
          while ((refMatch = fieldRefRegex.exec(currentLine)) !== null) {
            const fieldStart = refMatch.index + tableName.length + 1;
            addEdit(i, fieldStart, oldFieldName.length);
          }
        }

        return { changes: { [params.textDocument.uri]: edits } };
      }
    }
  }

  // Check if renaming a field in a ref "tablename.fieldname"
  const refFieldRegex = /(\w+)\.(\w+)/g;
  let refMatch;
  while ((refMatch = refFieldRegex.exec(line)) !== null) {
    const tableName = refMatch[1];
    const oldFieldName = refMatch[2];
    const fieldStart = refMatch.index + tableName.length + 1;
    const fieldEnd = fieldStart + oldFieldName.length;

    if (params.position.character >= fieldStart && params.position.character <= fieldEnd) {
      // Find all occurrences of tablename.fieldname and the field definition
      for (let i = 0; i < lines.length; i++) {
        const currentLine = lines[i];

        // Check if this line is the field definition in the target table
        const currentTable = findTableForLine(lines, i);
        if (currentTable === tableName) {
          const fieldDefInTable = currentLine.match(new RegExp(`^(\\s*)(${oldFieldName})\\s+\\w+`));
          if (fieldDefInTable) {
            addEdit(i, fieldDefInTable[1].length, oldFieldName.length);
          }
        }

        // Find tablename.fieldname pattern
        const fieldRefPattern = new RegExp(`(${tableName})\\.(${oldFieldName})(?![\\w])`, 'g');
        let fieldRef;
        while ((fieldRef = fieldRefPattern.exec(currentLine)) !== null) {
          const start = fieldRef.index + tableName.length + 1;
          addEdit(i, start, oldFieldName.length);
        }
      }

      return { changes: { [params.textDocument.uri]: edits } };
    }
  }

  return null;
});

// Listen for document events
documents.listen(connection);

// Start the connection
connection.listen();
