const assert = require('node:assert');
const { test } = require('node:test');
const { columnContext } = require('../out/context.js');

/** `|` marks the cursor. The answer is the path to the table, written as in Python. */
function table(code) {
    const found = columnContext(code.slice(0, code.indexOf('|')));
    return found?.table
        .map((s, i) => (i === 0 ? s : 'attr' in s ? `.${s.attr}` : `[${JSON.stringify(s.item)}]`))
        .join('');
}

const cases = {
    // indexing
    'body["|': 'body',
    "body['BMX|']": 'body',
    'body[["|"]]': 'body',
    'body[["BMXWT", "BMX|"]]': 'body',
    'body[[\n    "BMXWT",  # weight\n    "|': 'body',
    'x = body[["a"]].mean() + demo["|': 'demo',
    'body.loc[:, "|': 'body',
    'body.loc[body["a"] > 1, ["b", "|': 'body',
    'body.loc[:, "a":"|': 'body',
    'body.loc["|': undefined,
    'body.iloc[0, "|': undefined,
    'body[body["|': 'body',
    'body[body["sex"] == "|': undefined,
    'body[body["age"] > 18]["|': 'body',
    'body[body["age"] > 18][["|': 'body',
    'body[["a", "b"]]["|': undefined,
    'body.loc[body["age"] > 18]["|': 'body',
    'tables["body"]["|': 'tables["body"]',
    'tables[0][["|': 'tables[0]',
    'self.body["|': 'self.body',
    // methods
    'demo.groupby("|': 'demo',
    'demo.groupby(["sex", "|': 'demo',
    'demo.groupby("sex")["|': 'demo',
    'demo.groupby("sex")[["|': 'demo',
    'demo.query("a > 1").sort_values(by="|': 'demo',
    '(demo\n    .dropna(subset=["|': 'demo',
    'demo.drop(columns=["a", "|': 'demo',
    'demo.rename(columns={"|': 'demo',
    'demo.rename(columns={"a": "|': undefined,
    'demo.rename(columns={"a": "b", "|': 'demo',
    'demo.groupby("a").agg({"|': 'demo',
    'demo.groupby("a").agg("|': undefined,
    'demo.groupby("a").agg(m=("|': 'demo',
    'demo.groupby("a").agg(m=("b", "|': undefined,
    'demo.sort_values("a", ascending=False, key="|': undefined,
    'demo.nlargest(5, "|': 'demo',
    'demo.pivot_table(index="a", values="|': 'demo',
    'demo.merge(body, on="|': 'demo',
    'demo.merge(body, left_on="a", right_on="|': 'body',
    'demo.merge(body[["a"]], how="|': undefined,
    'pd.merge(demo, body, on="|': 'demo',
    'pd.merge(demo, body, left_on="a", right_on="|': 'body',
    'demo.plot(x="|': 'demo',
    'demo.plot.scatter(x="a", y="|': 'demo',
    'demo.plot(kind="|': undefined,
    // plotting functions
    'sns.histplot(data=demo, x="|': 'demo',
    'sns.histplot(data=demo[demo["a"] > 1], x="b", hue="|': 'demo',
    'sns.histplot(x="|': undefined,
    // not column names
    'print("|': undefined,
    'names = ["|': undefined,
    'load("|': undefined,
    'demo.head("|': undefined,
    'demo.toString("|': undefined,
    'demo.constructor("|': undefined,
    'body["a"]|': undefined,
    '# body["|': undefined,
    'f"{body["|': undefined,
    'body[f"|': undefined,
    '"""body["|': undefined,
    "text = 'it\\'s'\nbody[\"|": 'body',
    // an unfinished line above does not spoil the next one
    'x = "abc\nbody["|': 'body',
    'for name in ["|': undefined,
    'return ["|': undefined,
};

for (const [code, expected] of Object.entries(cases)) {
    test(JSON.stringify(code), () => assert.strictEqual(table(code), expected));
}

test('start of the string', () => {
    assert.deepStrictEqual(columnContext('body[["BMX').string, { quote: '"', start: 7 });
});
