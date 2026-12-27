/** Decides whether the string under the cursor is a column name, and of which table. */
import { OpenString, scan, Token } from './tokens';

/** How to reach an object from a notebook variable: `data["body"].raw` is ['data', {item: 'body'}, {attr: 'raw'}]. */
export type Step = { attr: string } | { item: string | number };
export type Path = [string, ...Step[]];

export interface ColumnContext {
    table: Path;
    string: OpenString;
}

/** Which arguments of a pandas method take column names. */
interface Method {
    /** Positions of such positional arguments. */
    at?: number[];
    /** Names of such keyword arguments; '*' means any. */
    names?: string[];
    /** `dict`: columns are dictionary keys only; `tuple`: also the first item of a tuple, as in named aggregation. */
    only?: 'dict' | 'dict or tuple';
}

const METHODS: Record<string, Method> = {
    groupby: { at: [0], names: ['by'] },
    sort_values: { at: [0], names: ['by'] },
    set_index: { at: [0], names: ['keys'] },
    drop: { names: ['columns'] },
    drop_duplicates: { at: [0], names: ['subset'] },
    duplicated: { at: [0], names: ['subset'] },
    dropna: { names: ['subset'] },
    value_counts: { at: [0], names: ['subset'] },
    explode: { at: [0], names: ['column'] },
    pop: { at: [0], names: ['item'] },
    get: { at: [0], names: ['key'] },
    nlargest: { at: [1], names: ['columns'] },
    nsmallest: { at: [1], names: ['columns'] },
    pivot: { names: ['columns', 'index', 'values'] },
    pivot_table: { at: [0, 1, 2], names: ['values', 'index', 'columns'] },
    melt: { at: [0, 1], names: ['id_vars', 'value_vars'] },
    merge: { names: ['on', 'left_on', 'right_on'] },
    join: { names: ['on'] },
    hist: { at: [0], names: ['column', 'by'] },
    boxplot: { at: [0], names: ['column', 'by'] },
    plot: { names: ['x', 'y'] },
    rename: { names: ['columns'], only: 'dict' },
    astype: { at: [0], names: ['dtype'], only: 'dict' },
    fillna: { at: [0], names: ['value'], only: 'dict' },
    replace: { at: [0], names: ['to_replace'], only: 'dict' },
    round: { at: [0], names: ['decimals'], only: 'dict' },
    agg: { at: [0], names: ['*'], only: 'dict or tuple' },
    aggregate: { at: [0], names: ['*'], only: 'dict or tuple' },
};

/** pandas functions that take the table as the first argument. */
const PANDAS = new Set(['pd', 'pandas']);
const PANDAS_FUNCTIONS = new Set(['merge', 'pivot', 'pivot_table', 'melt']);

/** Arguments of plotting functions that name a column when the call also has `data=table`. */
const PLOT_ARGUMENTS = new Set([
    'x', 'y', 'hue', 'size', 'style', 'col', 'row', 'units', 'weights', 'vars', 'x_vars', 'y_vars', 'c', 's',
]);

/** Methods whose result still has the columns of the table. */
const KEEPS_COLUMNS = new Set([
    'assign', 'astype', 'convert_dtypes', 'copy', 'drop_duplicates', 'dropna', 'fillna', 'groupby', 'head', 'mask',
    'nlargest', 'nsmallest', 'query', 'replace', 'reset_index', 'round', 'sample', 'sort_index', 'sort_values', 'tail',
    'where',
]);

const KEYWORDS = new Set([
    'and', 'as', 'assert', 'await', 'del', 'elif', 'else', 'for', 'from', 'if', 'import', 'in', 'is', 'lambda', 'not',
    'or', 'print', 'raise', 'return', 'while', 'with', 'yield',
]);

export function columnContext(textBeforeCursor: string): ColumnContext | undefined {
    const { tokens, open } = scan(textBeforeCursor);
    const table = open && new Finder(tokens).table(tokens.length, undefined);
    return table && { table, string: open };
}

type Wrapper = 'list' | 'dict' | 'tuple' | undefined;

class Finder {
    constructor(private readonly tokens: Token[]) {}

    /**
     * The table whose column is expected at position `at`.
     * `wrapper` is the literal around the string: `at` is then the position of its opening bracket.
     */
    table(at: number, wrapper: Wrapper): Path | undefined {
        const open = this.enclosing(at);
        if (open === undefined) {
            return undefined;
        }
        const bracket = this.tokens[open].text;
        const follows = this.isOp(at - 1, ',') || at - 1 === open;
        if (this.isValueEnd(open - 1)) {
            if (bracket === '[') {
                return this.subscript(open, at, wrapper);
            }
            return bracket === '(' ? this.call(open, at, wrapper) : undefined;
        }
        if (wrapper || !follows) {
            return undefined;
        }
        if (bracket === '(') {
            // ("column", "mean"): only the first item is a column.
            return at - 1 === open ? this.table(open, 'tuple') : undefined;
        }
        return this.table(open, bracket === '[' ? 'list' : 'dict');
    }

    /** table["…"], table[["…"]], table.loc[rows, "…"] */
    private subscript(open: number, at: number, wrapper: Wrapper): Path | undefined {
        if (wrapper && wrapper !== 'list') {
            return undefined;
        }
        const indexer = this.isOp(open - 2, '.') ? this.tokens[open - 1].text : '';
        if (indexer === 'loc' || indexer === 'at') {
            const comma = this.commas(open, at);
            const start = this.isOp(at - 1, ',') || this.isOp(at - 1, ':');
            return comma === 1 && start ? this.expression(open - 3) : undefined;
        }
        return at - 1 === open ? this.expression(open - 1) : undefined;
    }

    /** table.groupby("…"), table.merge(other, on="…"), plot(data=table, x="…") */
    private call(open: number, at: number, wrapper: Wrapper): Path | undefined {
        const keyword = this.isOp(at - 1, '=') ? this.tokens[at - 2].text : undefined;
        if (!keyword && at - 1 !== open && !this.isOp(at - 1, ',')) {
            return undefined;
        }
        if (keyword && PLOT_ARGUMENTS.has(keyword) && wrapper !== 'dict') {
            const data = this.argument(open, at, 'data');
            if (data !== undefined) {
                return this.expression(data);
            }
        }
        const name = this.tokens[open - 1].text;
        const isMethod = this.isOp(open - 2, '.');
        const isPlot = isMethod && this.tokens[open - 3]?.text === 'plot' && this.isOp(open - 4, '.');
        const method = isPlot ? METHODS.plot : METHODS[name];
        if (!isMethod || !method || !Object.hasOwn(METHODS, isPlot ? 'plot' : name)) {
            return undefined;
        }
        const isFunction =
            PANDAS.has(this.tokens[open - 3].text) && !this.isOp(open - 4, '.') && PANDAS_FUNCTIONS.has(name);
        const position = this.commas(open, at) - (isFunction ? 1 : 0);
        const fits = keyword
            ? method.names?.includes(keyword) || (method.names?.includes('*') && wrapper === 'tuple')
            : method.at?.includes(position);
        const allowed =
            wrapper === 'dict' ? method.only
            : wrapper === 'tuple' ? method.only === 'dict or tuple' && keyword
            : !method.only;
        if (!fits || !allowed) {
            return undefined;
        }
        if (keyword === 'right_on') {
            const right = this.argument(open, at, 'right') ?? this.argument(open, at, isFunction ? 1 : 0);
            return right === undefined ? undefined : this.expression(right);
        }
        if (isFunction) {
            const table = this.argument(open, at, name === 'merge' ? 'left' : 'data') ?? this.argument(open, at, 0);
            return table === undefined ? undefined : this.expression(table);
        }
        return this.expression(open - (isPlot ? 5 : 3));
    }

    /** The table an expression ends with, when its last token is at `end`. */
    private expression(end: number): Path | undefined {
        const steps: Step[] = [];
        let same = true; // everything read so far (from the right) leaves the columns as they were
        let i = end;
        for (;;) {
            const token = this.tokens[i];
            if (!token) {
                return undefined;
            }
            if (token.kind === 'op' && (token.text === ')' || token.text === ']')) {
                const open = this.opening(i);
                if (open === undefined) {
                    return undefined;
                }
                if (token.text === ')') {
                    const isMethod = this.isOp(open - 2, '.') && KEEPS_COLUMNS.has(this.tokens[open - 1].text);
                    if (!isMethod || !same) {
                        return undefined;
                    }
                    i = open - 3;
                    continue;
                }
                if (!this.isValueEnd(open - 1)) {
                    return undefined;
                }
                const only = i - open === 2 ? this.tokens[open + 1] : undefined;
                if (only?.kind === 'string' || (only?.kind === 'number' && /^\d+$/.test(only.text))) {
                    // tables["body"], tables[0]
                    steps.unshift({ item: only.kind === 'string' ? only.text : Number(only.text) });
                    same = false;
                    i = open - 1;
                    continue;
                }
                // table[condition] and table.loc[condition] keep the columns, a choice of columns does not.
                if (!same || this.isOp(open + 1, '[') || this.commas(open, i) > 0) {
                    return undefined;
                }
                const indexer = this.isOp(open - 2, '.') && /^i?loc$/.test(this.tokens[open - 1].text);
                i = open - (indexer ? 3 : 1);
                continue;
            }
            if (token.kind !== 'name' || KEYWORDS.has(token.text)) {
                return undefined;
            }
            if (!this.isOp(i - 1, '.')) {
                return [token.text, ...steps];
            }
            steps.unshift({ attr: token.text });
            same = false;
            i -= 2;
        }
    }

    /** Position of the last token of an argument of the call opened at `open`, found by name or number. */
    private argument(open: number, end: number, which: string | number): number | undefined {
        let position = 0;
        let start = open + 1;
        for (let i = start, depth = 0; i <= end; i++) {
            const token = this.tokens[i];
            const isOp = token?.kind === 'op';
            if (isOp && '([{'.includes(token.text)) {
                depth++;
            } else if (isOp && ')]}'.includes(token.text)) {
                depth--;
            } else if (i === end || (isOp && token.text === ',' && depth === 0)) {
                const named = this.isOp(start + 1, '=');
                const found = named ? this.tokens[start].text === which : position === which;
                if (found && i > start + (named ? 2 : 0)) {
                    return i - 1;
                }
                position++;
                start = i + 1;
            }
        }
        return undefined;
    }

    /** Commas directly inside the bracket opened at `open`, before `end`. */
    private commas(open: number, end: number): number {
        let count = 0;
        for (let i = open + 1, depth = 0; i < end; i++) {
            const { kind, text } = this.tokens[i];
            if (kind !== 'op') {
                continue;
            }
            if ('([{'.includes(text)) {
                depth++;
            } else if (')]}'.includes(text)) {
                depth--;
            } else if (text === ',' && depth === 0) {
                count++;
            }
        }
        return count;
    }

    /** Position of the bracket still open at `at`. */
    private enclosing(at: number): number | undefined {
        for (let i = at - 1, depth = 0; i >= 0; i--) {
            const { kind, text } = this.tokens[i];
            if (kind !== 'op') {
                continue;
            }
            if (')]}'.includes(text)) {
                depth++;
            } else if ('([{'.includes(text) && depth-- === 0) {
                return i;
            }
        }
        return undefined;
    }

    /** Position of the bracket closed at `close`. */
    private opening(close: number): number | undefined {
        return this.enclosing(close);
    }

    private isOp(i: number, text: string): boolean {
        return this.tokens[i]?.kind === 'op' && this.tokens[i].text === text;
    }

    /** Whether a bracket after token `i` is an index or a call, not a list or a tuple. */
    private isValueEnd(i: number): boolean {
        const token = this.tokens[i];
        return token?.kind === 'name' ? !KEYWORDS.has(token.text) : token?.kind === 'op' && ')]'.includes(token.text);
    }
}
