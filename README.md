# DBML Airtable Linter

A VS Code extension that lints DBML files for Airtable schemas. Use native Airtable field types directly in your DBML and get validation for linked record relationships.

## Features

- **Native Airtable Types**: Use `singleLineText`, `linkedRecord`, `formula`, etc. directly as DBML types
- **Link Validation**: Warns when linked record refs are missing backlinks
- **Type Suggestions**: Autocomplete for Airtable field types
- **Hover Info**: See field type descriptions on hover

## Quick Start

```dbml
Table Projects {
  id autoNumber [pk]
  name singleLineText [not null]
  description multilineText
  status singleSelect
  tasks linkedRecord [ref: > Tasks.project]  // owning side
}

Table Tasks {
  id autoNumber [pk]
  name singleLineText [not null]
  project linkedRecord  // backlink (no ref needed)
  due_date date
  completed checkbox
}
```

## Available Field Types

| Category | Types |
|----------|-------|
| **Text** | `singleLineText`, `multilineText`, `richText` |
| **Number** | `number`, `percent`, `currency`, `rating`, `duration` |
| **Boolean** | `checkbox` |
| **Date/Time** | `date`, `dateTime` |
| **Contact** | `email`, `url`, `phoneNumber` |
| **Selection** | `singleSelect`, `multipleSelects` |
| **Link** | `linkedRecord` |
| **Attachment** | `multipleAttachments` |
| **Computed** | `formula`, `rollup`, `lookup`, `count` |
| **Auto** | `autoNumber`, `createdTime`, `lastModifiedTime`, `createdBy`, `lastModifiedBy` |
| **Special** | `button`, `barcode` |

## Installation

1. Install the [vscode-dbml](https://marketplace.visualstudio.com/items?itemName=matt-meyers.vscode-dbml) extension (provides syntax highlighting)

2. Install this extension:
   ```bash
   code --install-extension dbml-airtable-linter-0.3.0.vsix
   ```

## Configuration

```json
{
  "dbmlAirtable.requireBidirectionalLinks": true,
  "dbmlAirtable.strictFieldTypes": true
}
```

## FAQ

### How should I think about linked record directionality?

In a traditional database, foreign keys are one-way pointers. In Airtable, linked record fields are **always bidirectional** — creating a link automatically creates a field in both tables.

When modeling in DBML, think about **ownership**: where would a user naturally create the link?

**Example: Projects ↔ Tasks**

When a user creates a Task, they select which Project it belongs to. So `Tasks.project` is the "owning" side:

```dbml
Table Projects {
  id autoNumber [pk]
  name singleLineText
  tasks linkedRecord        // backlink (Airtable auto-creates this)
}

Table Tasks {
  id autoNumber [pk]
  name singleLineText
  project linkedRecord [ref: > Projects.id]  // owning side
}
```

**General rules:**

| Relationship | Owner (has `ref`) | Backlink (no `ref`) |
|--------------|-------------------|---------------------|
| One-to-many | The "many" side | The "one" side |
| Many-to-many | Whichever side you'd manage from | The other side |
| Self-referential | The "child" field | The "parent" field |

The `ref` in DBML documents which side is "primary" for your mental model — Airtable itself treats both sides equally.

### Why use DBML for Airtable schemas?

- **Version control**: Track schema changes in git
- **Documentation**: Generate diagrams with [dbdocs.io](https://dbdocs.io)
- **Planning**: Design schemas before building in Airtable
- **Collaboration**: Review schema changes in PRs

### Can I use standard DBML types like `varchar` and `int`?

Yes, but the linter won't recognize them as Airtable types. Using native Airtable type names makes your schema self-documenting.

## Development

```bash
npm install
npm run build
npm run package
```

## License

MIT
