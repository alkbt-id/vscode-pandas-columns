import * as vscode from 'vscode';
import { columnContext } from './context';
import { Kernels } from './kernel';

export function activate(context: vscode.ExtensionContext) {
    const log = vscode.window.createOutputChannel('Pandas Columns', { log: true });
    context.subscriptions.push(
        log,
        vscode.languages.registerCompletionItemProvider(
            { language: 'python', notebookType: 'jupyter-notebook' },
            new ColumnProvider(new Kernels(log)),
            '"',
            "'",
        ),
    );
}

class ColumnProvider implements vscode.CompletionItemProvider {
    constructor(private readonly kernels: Kernels) {}

    async provideCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position,
        token: vscode.CancellationToken,
    ): Promise<vscode.CompletionItem[] | undefined> {
        const offset = document.offsetAt(position);
        const found = columnContext(document.getText().slice(0, offset));
        const notebook = vscode.workspace.notebookDocuments.find((n) =>
            n.getCells().some((cell) => cell.document === document),
        );
        if (!found || !notebook) {
            return undefined;
        }
        const columns = await this.kernels.columns(notebook, found.table);
        if (token.isCancellationRequested) {
            return undefined;
        }
        const { quote, start } = found.string;
        const inserting = new vscode.Range(document.positionAt(start), position);
        const rest = document.lineAt(position).text.slice(position.character);
        const tail = rest.match(/^[^"'()[\]{},]*(?=["'])/)?.[0] ?? '';
        const replacing = new vscode.Range(inserting.start, position.translate(0, tail.length));
        return columns.map(({ name, type }, index) => {
            const item = new vscode.CompletionItem({ label: name, description: type }, vscode.CompletionItemKind.Field);
            // The quote is typed already, so only the inside of the string needs escaping.
            item.insertText = JSON.stringify(name).slice(1, -1).replaceAll('\\"', '"').replaceAll(quote, `\\${quote}`);
            item.filterText = item.insertText;
            item.range = { inserting, replacing };
            item.sortText = String(index).padStart(5, '0');
            return item;
        });
    }
}
