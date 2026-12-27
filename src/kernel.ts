/** Asks the running kernel for column names. */
import * as vscode from 'vscode';
import { Path } from './context';

/** The part of the Jupyter extension API that is used here: github.com/microsoft/vscode-jupyter, src/api.d.ts */
interface Jupyter {
    kernels: { getKernel(uri: vscode.Uri): Thenable<Kernel | undefined> };
}
interface Kernel {
    readonly status: string;
    readonly language: string;
    readonly onDidChangeStatus: vscode.Event<string>;
    executeCode(
        code: string,
        token: vscode.CancellationToken,
    ): AsyncIterable<{ items: { mime: string; data: Uint8Array }[] }>;
}

export interface Column {
    name: string;
    type: string;
}

const MIME = 'application/vnd.pandas-columns+json';
/** How long to wait for a busy kernel, and for its answer, before using remembered columns. */
const IDLE_TIMEOUT = 400;
const ANSWER_TIMEOUT = 1500;

/**
 * Runs in the kernel. It only reads: no user code is called while looking a table up, so items are taken from plain
 * dicts and lists, and attributes from modules and from the object's own __dict__.
 */
const PYTHON = `
import json, sys, types

def find(path):
    value = ns.get(path[0])
    for step in path[1:]:
        if "item" in step:
            item = step["item"]
            if type(value) is dict:
                value = value.get(item)
            elif type(value) in (list, tuple) and type(item) is int and item < len(value):
                value = value[item]
            else:
                return None
        else:
            value = getattr(value, "__dict__", {}).get(step["attr"])
    return value

def columns(table):
    result, seen = [], set()
    for column, dtype in zip(table.columns[:2000], table.dtypes.iloc[:2000]):
        name = column[0] if isinstance(column, tuple) else column
        if isinstance(name, str) and name not in seen:
            seen.add(name)
            result.append({"name": name, "type": "" if isinstance(column, tuple) else str(dtype)})
    return result

pandas = sys.modules.get("pandas")
answer = {"found": None, "tables": {}}
if pandas is not None and hasattr(pandas, "DataFrame"):
    table = find(path)
    if isinstance(table, pandas.DataFrame):
        answer["found"] = columns(table)
    tables = [(k, v) for k, v in list(ns.items()) if not k.startswith("_") and isinstance(v, pandas.DataFrame)]
    answer["tables"] = {name: columns(table) for name, table in tables[-50:]}
shell.display_pub.publish({mime: answer})
`;

export function query(path: Path): string {
    // exec with its own namespace leaves no names behind in the notebook.
    const literal = (value: unknown) => JSON.stringify(value);
    return (
        `exec(${literal(PYTHON)}, (lambda shell: {"shell": shell, "ns": shell.user_ns, "mime": ${literal(MIME)}, ` +
        `"path": __import__("json").loads(${literal(literal(path))})})(__import__("IPython").get_ipython()))`
    );
}

export class Kernels {
    /** Last known columns of each table, for the time when the kernel is busy with a long cell. */
    private readonly known = new WeakMap<vscode.NotebookDocument, Map<string, Column[]>>();
    private readonly running = new Map<string, Promise<Column[]>>();

    constructor(private readonly log: vscode.LogOutputChannel) {}

    /** Columns of the table, or an empty list. The same question asked twice at once is sent to the kernel once. */
    async columns(notebook: vscode.NotebookDocument, path: Path): Promise<Column[]> {
        const key = JSON.stringify(path);
        const id = `${notebook.uri} ${key}`;
        let answer = this.running.get(id);
        if (!answer) {
            answer = this.ask(notebook, path, key).finally(() => this.running.delete(id));
            this.running.set(id, answer);
        }
        const late = new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ANSWER_TIMEOUT));
        return (await Promise.race([answer, late])) ?? this.remembered(notebook, key);
    }

    private remembered(notebook: vscode.NotebookDocument, key: string): Column[] {
        return this.known.get(notebook)?.get(key) ?? [];
    }

    private async ask(notebook: vscode.NotebookDocument, path: Path, key: string): Promise<Column[]> {
        try {
            const jupyter = vscode.extensions.getExtension<Jupyter>('ms-toolsai.jupyter');
            const api = jupyter && (jupyter.isActive ? jupyter.exports : await jupyter.activate());
            const kernel = await api?.kernels.getKernel(notebook.uri);
            if (!kernel || kernel.language !== 'python') {
                return [];
            }
            if (!(await idle(kernel))) {
                return this.remembered(notebook, key);
            }
            // The token must never be cancelled: Jupyter would interrupt the kernel, and with it possibly a cell.
            const token = new vscode.CancellationTokenSource().token;
            for await (const output of kernel.executeCode(query(path), token)) {
                const item = output.items.find((i) => i.mime === MIME);
                if (item) {
                    const answer = JSON.parse(new TextDecoder().decode(item.data));
                    const tables = Object.entries<Column[]>(answer.tables);
                    const known = new Map(tables.map(([name, columns]) => [JSON.stringify([name]), columns]));
                    if (answer.found) {
                        known.set(key, answer.found);
                    }
                    this.known.set(notebook, known);
                    return answer.found ?? [];
                }
                for (const { mime, data } of output.items) {
                    this.log.warn(`Unexpected output ${mime}: ${new TextDecoder().decode(data).slice(0, 2000)}`);
                }
            }
        } catch (error) {
            this.log.error(error as Error);
        }
        return [];
    }
}

/** Whether the kernel is idle, or becomes idle soon: other completions keep it busy for a moment. */
function idle(kernel: Kernel): Promise<boolean> {
    if (kernel.status === 'idle') {
        return Promise.resolve(true);
    }
    return new Promise((resolve) => {
        const finish = (result: boolean) => {
            clearTimeout(timer);
            listener.dispose();
            resolve(result);
        };
        const timer = setTimeout(() => finish(false), IDLE_TIMEOUT);
        const listener = kernel.onDidChangeStatus((status) => status === 'idle' && finish(true));
    });
}
