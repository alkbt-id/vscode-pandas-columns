/** A small Python tokenizer: just enough to see brackets, names and strings before the cursor. */

export interface Token {
    kind: 'name' | 'number' | 'string' | 'op';
    /** Source text; for strings, the text between the quotes. */
    text: string;
}

export interface OpenString {
    quote: '"' | "'";
    /** Offset of the first character after the opening quote. */
    start: number;
}

export interface Scan {
    tokens: Token[];
    /** Set when the text ends inside an ordinary one-line string. */
    open?: OpenString;
}

const NAME = /[\p{L}_][\p{L}\p{N}_]*/uy;
const NUMBER = /\d[\w.]*/y;
const STRING_PREFIX = /^(?:[rbuft]|[rR][bBfFtT]|[bBfFtT][rR])$/i;

export function scan(text: string): Scan {
    const tokens: Token[] = [];
    let i = 0;
    while (i < text.length) {
        const char = text[i];
        if (/\s/.test(char) || char === '\\') {
            i++;
        } else if (char === '#') {
            const end = text.indexOf('\n', i);
            if (end < 0) {
                return { tokens };
            }
            i = end;
        } else if (char === '"' || char === "'") {
            const previous = tokens.at(-1);
            const prefix =
                previous?.kind === 'name' && STRING_PREFIX.test(previous.text) && text.endsWith(previous.text, i)
                    ? previous.text.toLowerCase()
                    : '';
            if (prefix) {
                tokens.pop();
            }
            const triple = text.startsWith(char.repeat(3), i);
            const start = i + (triple ? 3 : 1);
            const end = stringEnd(text, start, char, triple);
            if (end === undefined) {
                // Column names are not written in f-strings, bytes or triple-quoted text.
                const plain = !triple && !/[bft]/.test(prefix);
                return plain ? { tokens, open: { quote: char, start } } : { tokens };
            }
            tokens.push({ kind: 'string', text: text.slice(start, end) });
            i = end + (triple ? 3 : 1);
        } else {
            const name = matchAt(NAME, text, i);
            const number = name ? undefined : matchAt(NUMBER, text, i);
            const operator = matchAt(/[=!<>]=/y, text, i) ?? char;
            const value = name ?? number ?? operator;
            tokens.push({ kind: name ? 'name' : number ? 'number' : 'op', text: value });
            i += value.length;
        }
    }
    return { tokens };
}

/**
 * Offset of the closing quote, or undefined when the text ends first.
 * An unfinished one-line string on an earlier line ends at its line break.
 */
function stringEnd(text: string, start: number, quote: string, triple: boolean): number | undefined {
    for (let i = start; i < text.length; i++) {
        if (text[i] === '\\') {
            i++;
        } else if (triple ? text.startsWith(quote.repeat(3), i) : text[i] === quote || text[i] === '\n') {
            return i;
        }
    }
    return undefined;
}

function matchAt(pattern: RegExp, text: string, index: number): string | undefined {
    pattern.lastIndex = index;
    return pattern.exec(text)?.[0];
}
