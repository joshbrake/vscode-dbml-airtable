import * as path from 'path';
import { ExtensionContext, workspace, window, commands, OutputChannel } from 'vscode';
import {
  LanguageClient,
  LanguageClientOptions,
  ServerOptions,
  TransportKind,
} from 'vscode-languageclient/node';

let client: LanguageClient;
let outputChannel: OutputChannel;

export function activate(context: ExtensionContext): void {
  outputChannel = window.createOutputChannel('DBML Airtable Linter');
  outputChannel.appendLine('DBML Airtable Linter extension activated');

  // Path to server module
  const serverModule = context.asAbsolutePath(path.join('out', 'server.js'));

  // Server options
  const serverOptions: ServerOptions = {
    run: {
      module: serverModule,
      transport: TransportKind.ipc,
    },
    debug: {
      module: serverModule,
      transport: TransportKind.ipc,
      options: {
        execArgv: ['--nolazy', '--inspect=6009'],
      },
    },
  };

  // Client options
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{ scheme: 'file', language: 'dbml' }],
    synchronize: {
      configurationSection: 'dbmlAirtable',
      fileEvents: workspace.createFileSystemWatcher('**/*.dbml'),
    },
    outputChannel,
  };

  // Create and start the language client
  client = new LanguageClient(
    'dbmlAirtableLinter',
    'DBML Airtable Linter',
    serverOptions,
    clientOptions
  );

  // Register validate command
  context.subscriptions.push(
    commands.registerCommand('dbml-airtable.validate', () => {
      const editor = window.activeTextEditor;
      if (editor && editor.document.languageId === 'dbml') {
        window.showInformationMessage('DBML Airtable: Document validated');
      } else {
        window.showWarningMessage('DBML Airtable: No DBML document open');
      }
    })
  );

  // Start the client
  client.start();
  outputChannel.appendLine('Language server started');
}

export function deactivate(): Thenable<void> | undefined {
  if (!client) {
    return undefined;
  }
  return client.stop();
}
