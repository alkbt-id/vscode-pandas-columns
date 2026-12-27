# Pandas Columns

Suggests DataFrame column names in Jupyter notebooks in VS Code. The names come from the running kernel, so they are
the real columns of the table as it is now, with their types.

The list opens when you type a quote:

| Where | Example |
| --- | --- |
| One column, several columns | `body["`, `body[["BMXWT", "` |
| `loc`, `at` | `body.loc[:, "`, `body.loc[body["BMXWT"] > 50, ["` |
| Arguments of pandas methods | `demo.groupby("`, `demo.sort_values(by=["`, `demo.drop(columns=["`, `demo.rename(columns={"` |
| Joins | `demo.merge(body, left_on="`, `pd.merge(demo, body, on="` |
| Aggregation | `demo.groupby("sex").agg({"`, `demo.groupby("sex").agg(mean=("` |
| Plots | `demo.plot(x="`, `sns.histplot(data=demo, x="` |
| After a filter, a sort and so on | `demo[demo["age"] > 18]["`, `demo.query("age > 18").groupby("` |
| Tables inside other objects | `tables["body"]["`, `self.body["` |

## Install

Requires VS Code 1.106 or later and the Jupyter extension.

```
npm install
npm run package
code --install-extension pandas-columns-0.1.0.vsix
```

On the first suggestion the Jupyter extension asks whether Pandas Columns may use the kernel. Choose **Allow**, then
type the quote again. You can change this later with the command *Jupyter: Manage Access To Jupyter Kernels*.

## Good to know

- The cell that creates the table must have been run. Until then there is nothing to ask the kernel about.
- While a long cell is running, the columns from the last answer are shown.
- The extension only reads column names and types. It sends nothing over the network, leaves no variables in the
  notebook and does not change the cell numbers.
- In a plotting call, put `data=` before the column arguments.
- Jupyter adds its own suggestions below the columns, such as argument names. They do not come from this extension.
- Python files (`.py`) are not supported, only notebooks.

## Development

`npm test` builds the extension and checks how the code before the cursor is understood. To add a pandas method, extend
the `METHODS` table in `src/context.ts` and add a line to `test/context.test.js`.

- `src/tokens.ts`: splits Python code into tokens
- `src/context.ts`: decides whether the string is a column name, and of which table
- `src/kernel.ts`: asks the kernel for the columns
- `src/extension.ts`: shows them in the editor
