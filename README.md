# Prism Log (棱记)

English | [简体中文](README.zh-CN.md)

Prism Log is an Obsidian plugin for multi-role, multi-project work item management. Structured fields live in a Markdown ledger table, progress lives in weekly journals kept as plain logs, and work item status is derived automatically from the journal content. Three views — Gantt chart, work log, and weekly/monthly report — read the same files under a configurable scope folder. The interface and the data are both bilingual (English and Chinese), the work item type can be left empty or customized, and the plugin has zero third-party runtime dependencies.

All data stays in your own vault as plain Markdown files, under the scope folder `Prism Log/` by default. The plugin relies on no proprietary format and never accesses the network.

## Features

| Area | What it does |
|---|---|
| **Ledger** | One row per work item in a Markdown table; columns are fields, holding the project, roles, type and plan dates. Hierarchy is stored in a required, plugin-maintained Outline Number column (`1`, `1.1`, `1.2.3`); the prefix gives parent and level, while row order gives sibling order. Project, roles and type inherit along the parent chain and are overridden when a row declares its own value; plan dates never inherit. Names only need to be unique within the same parent. Every field except the outline number and work item name is optional. |
| **Work item dialog** | Create or edit a work item with title, parent, project, type, roles, plan start and plan end. Duplicate names under the same parent are rejected. Saving writes to the ledger and opens it at the row. The parent can also be changed for an existing item: the whole subtree moves to the end of the new parent's children, and heading levels and parent chains in existing weekly journals are migrated with it (this version migrates all history). Roles are picked from the vocabulary as checkboxes, with free typing as a fallback. |
| **Gantt chart** | Work items as a collapsible ledger tree with one indentation step per level. Bars colored by status (Not Started, In Progress, Blocked, Done); four swappable plan/actual display schemes (Milestone diamond, Dual-track, Plan background band, Work-hour heatmap); today line, weekend shading, week/month ticks, sticky header, draggable work-item column width, role filter, locate-today, date-column hover highlight, and drag to reorder within a level (the ledger follows). The Work-hour heatmap colors one cell per day by that day's recorded hours ÷ the daily target in five equal intensity steps (setting, default 8h) and keeps only a thin span baseline instead of a solid bar; parent rows show self + direct children. Click a row title to edit the item, or a date cell to open that week's journal at the matching day with the editor focused. A hover action on each row marks it done or reopens it by writing today's marker into the journal; the **Hide completed** toolbar checkbox filters finished rows and finished-only subtrees while keeping ancestors of active items. |
| **Work log** | Journal entries merged per work item, with project/type/roles/status/plan-end chips appearing only once in the group header and days in ascending order. Search by title or content, filter by date range, project, roles or status, and click the group header or a day entry to jump back to the exact journal position. |
| **Weekly / monthly report** | Pick a week or month, page through periods, and read a project → role → status aggregation with status recomputed as of the period end. Entries carry their outline numbers in an aligned column, with the text column flush; items with no project or no role are grouped under **Uncategorized**. Copy as Markdown with one click, or export the report as a Markdown file into the `Reports/` (`周报/` in Chinese) subfolder of the scope folder. |
| **Due-date reminders** | Scan plan end dates plus derived status. Overdue and due-today items always remind; upcoming items follow a configurable lead time. Notices and a status-bar badge; at most one reminder per item per day. Done items are exempt; blocked items are flagged. |
| **Role vocabulary** | A controlled role list stored in the config file. Add, remove, rename and describe roles in settings; anything that changes existing ledger declarations asks for confirmation first. |
| **Scope folder** | All data lives under a configurable root folder (default `Prism Log/`). The plugin follows renames and moves made in Obsidian, warns when a data file is moved out of scope, and never deletes data files. |
| **Bilingual** | Interface in English or Chinese, following Obsidian automatically or set manually. The parser accepts English and Chinese ledger headers, status marker words, type values and day/week headings; write-back keeps the dialect already used by the document. The data file name language can be switched. |
| **Journal editor** | Amber wavy underline on work-item headings that are missing from the ledger, heading indentation guides, landing flash after jumps from the Gantt chart or work log, work-item heading completion, status-word completion, a jump-to-today-section command, a register-heading-to-ledger command, and flattened heading sizes in edit mode for a code-editor feel. |
| **Journal maintenance** | On opening or jumping into a journal, remove empty heading shells from past days, order day sections chronologically, and reorder work items to ledger order. Today's section is exempt; content and prose lines are not deleted. Each part can be switched off in settings; a manual cleanup command is also available. |
| **Plain Markdown data** | No database and no proprietary format. The ledger, config, journals and exported reports are plain-text Markdown files that remain readable and editable without the plugin. The plugin never goes online; uninstalling or rolling back the plugin never damages your data. |

## Installation

### From a GitHub release

1. Download the latest `main.js`, `manifest.json` and `styles.css` from this repository's GitHub Releases page.
2. Place the three files in `<Vault>/.obsidian/plugins/prism-log/` (create the folders if they do not exist).
3. In Obsidian, open **Settings → Community plugins**, turn off Restricted mode, and enable **Prism Log**.

```
main.js / manifest.json / styles.css  →  <Vault>/.obsidian/plugins/prism-log/
```

Those three files are all the plugin needs at runtime, so the same steps work on offline machines: no Node.js, npm or network access is required.

### From source

Requires Node.js 22.18 or newer and npm.

```bash
npm ci
npm run build
```

`npm run build` runs the TypeScript type check and bundles the plugin with esbuild. The default output directory is `dist/`, containing a ready-to-install `main.js`, `manifest.json` and `styles.css`.

To build straight into a vault, set the output directory through the `PL_OUT_DIR` environment variable:

```bash
PL_OUT_DIR=/path/to/vault/.obsidian/plugins/prism-log npm run build
```

`PL_OUT_DIR` is a normal environment variable; on Windows PowerShell, set it with `$env:PL_OUT_DIR` before running the build:

```powershell
$env:PL_OUT_DIR = "C:\path\to\vault\.obsidian\plugins\prism-log"
npm run build
```

## Usage

### Quick start

1. Install and enable the plugin. On first enable with no data files yet, Prism Log opens a welcome dialog: choose the data file language, and it creates the scope folder (default `Prism Log/`), the config file and the ledger. Existing data files are never renamed or converted. The guide can be reopened later from the command palette (**Open welcome guide**) or the settings page.
2. Run **New work item** from the command palette and fill in the title. Project, type, roles and plan dates can be left empty.
3. Write this week's journal. Use **Jump to today's section** to create the current week's file and today's day heading, or create `YYYYMMDD-YYYYMMDD.md` in the scope folder yourself. Add `###` work-item headings and `-` bullet entries underneath.
4. Open the Gantt chart from the left ribbon icon. The work log and weekly/monthly report views open from the command palette (**Open work log view**, **Open weekly report view**), and all three views can also be opened through the URI `obsidian://prism-log?view=gantt`, `?view=log`, `?view=report`.
5. Adjust the scope folder, data file language, interface language and other options in **Settings → Prism Log**.

The plugin ships without default hotkeys. Bind your own under **Settings → Hotkeys** if you want quick access to the views or to **New work item**.

### Ledger fields

| Column | Meaning |
|---|---|
| **Outline Number** | Required. A dotted number such as `1`, `1.1`, `1.2.3` (1–4 levels). The prefix decides parent and level; document row order decides sibling order. The plugin assigns and renumbers it on create and same-level reorder; hand edits are checked while editing, after saving and at startup, and **Correct outline numbers** rewrites stale values. |
| **Work Item** | Required. The item name. Names only need to be unique within the same parent. |
| **Project** | Optional. Free text. Inherited by child items along the parent chain unless they declare their own value. |
| **Roles** | Optional. Multiple role names separated by commas, inherited along the parent chain; pick several from the role vocabulary or type new words directly. The only separators are commas, enumeration commas (、) and semicolons, so a role name cannot contain them; spaces belong to the role name: `Architect,Security` is two roles and `Security officer` is one. |
| **Type** | Optional and free-form; the cell may be left empty. `Requirement` and `Initiative` are common examples; your own labels work too. |
| **Plan Start** | Optional. `YYYY-MM-DD`. Not inherited; either plan date can be filled on its own. |
| **Plan End** | Optional. `YYYY-MM-DD`. Not inherited; either plan date can be filled on its own. Due-date reminders are based on it. |

Empty cells mean "not declared". Columns are located by header name, so adding custom columns does not affect parsing. Plan dates are not inherited. Status and progress are not stored in the ledger; they are derived from the weekly journal logs.

### Weekly journals

Each week gets one journal file. Journals are plain logs with no plugin-specific syntax and can be written entirely by hand:

- File naming: one file per week named `YYYYMMDD-YYYYMMDD.md`, covering Monday to Sunday, for example `20261109-20261115.md`. The first line is a week title such as `20261109~20261115 (2026W46)`.
- A `##` heading that contains a date is the day heading.
- `###` through `######` headings are work items; the heading level gives the item level.
- `-` bullet lines under a work-item heading are that item's records; everything else is same-day prose.
- Status needs no manual entry: it is derived automatically from the record content, by the rules under Status derivation below.
- The report views use the ISO basic week label (`2026W46`), and exports go to `Reports/` under the scope folder when the interface is English (`周报/` when it is Chinese).

### Language and type

- **Interface language** — pick **Follow Obsidian host language**, **English** or **中文(Chinese)** in settings; commands, the settings page and the views switch accordingly. The follow option uses the host language API where the host exposes it and otherwise falls back to English; the manual setting always wins.
- **Data file language** — the ledger and config file names default to English (`Ledger.md` / `Config.md`) and can be switched to Chinese (`台账.md` / `配置.md`). The setting controls the file names and the template used for newly created data files. Existing files under either name are recognized automatically; when both names exist, the setting decides, and files are never renamed.
- **Data dialect** — ledger headers, status marker words, type values, and day and week headings are accepted in both English and Chinese; write-back keeps the dialect the document already uses, so existing Chinese headers need no renaming.
- **Type** — the work item type can be left empty or set to a common word or a custom value; the type is likewise inherited along the parent chain and overridden when the row declares its own.

## Data format

All data the plugin reads and writes lives under the **scope folder**, default `Prism Log/`, which can be changed in settings. Directory names are data identifiers and are not localized. The folder holds the ledger, the config and the week-by-week journals; report exports use a `Reports/` subfolder in English and `周报/` in Chinese.

### Ledger

`Ledger.md` (or `台账.md`) is the single home of structured fields: a standard Markdown table with one row per work item, where columns are fields.

```markdown
# Ledger

| Outline Number | Work Item | Project | Roles | Type | Plan Start | Plan End |
|---|---|---|---|---|---|---|
| 1 | REQ-A Example feature | Project A | Architect,Security | Requirement | 2026-10-27 | 2026-11-20 |
| 2 | Project Alpha | Project B | Security,Manager | Initiative | 2026-11-09 | 2026-11-13 |
| 2.1 | Progress follow-up |  | Security |  |  |  |
| 2.1.1 | Nudge the development team |  |  |  |  | 2026-11-10 |
```

- Every work item has a required **Outline Number** (`1`, `1.1`, `1.2.3`; at most four levels). The prefix decides parent and level, while row order decides sibling order; the plugin assigns numbers when you create items in the app and renumbers on same-level reorder. After hand edits (deleting rows, changing a prefix, moving rows), it checks while editing, after saving and at startup, and **Correct outline numbers** rewrites stale values. Names only need to be unique within their parent.
- If hand-editing leaves outline numbers inconsistent, the plugin detects it while editing, after saving, and at startup. Run **Correct outline numbers** from the command palette to reorder rows to the canonical tree order and rewrite stale numbers; ambiguous cases (duplicate numbers, missing parents, duplicate titles) are reported instead of guessed.
- A ledger without the Outline Number column cannot be modeled: it is reported and its rows are not loaded.
- Columns are located by header name, so harmless extra columns are allowed.
- A name containing a pipe must be written as `\|`.
- Project, roles and type inherit along the parent chain and are overridden when the row declares its own; plan dates are not inherited.
- Empty cells mean "not declared". Invalid values in known columns, such as an impossible date, are treated as missing; the cell text is preserved and unrelated saves do not clean it up.
- The ledger has no status or progress columns; status is derived from the weekly journal logs.
- Content after the table — conventionally under a `## Reserved` heading — is skipped while parsing and preserved verbatim on write-back. Use it for free notes or data that does not fit the table.
- Ledger headers in either language are recognized, and write-back keeps the header dialect the file already uses.
- The ledger and journals are plain Markdown. Rolling the plugin back or uninstalling it never deletes your content.

### Config

`Config.md` (or `配置.md`) holds the controlled role vocabulary.

```markdown
# Configuration

## Roles

| Name | Description |
|---|---|
| Architect | Solution design and review |
| Security | Security checks |
```

The table is hand-edit friendly: add or remove rows directly. Unknown columns, other sections and comment lines are preserved verbatim, and plugin write-backs touch only the target cell. The vocabulary is the candidate list and governance entry point; the source of truth for a work item's roles remains the ledger.

### Weekly journals

```markdown
# 20261109~20261115 (2026W46)

## 20261109 (Monday)
Kick-off meeting for Project Alpha; scope and roles agreed.
### REQ-A Example feature
- Confirmed the example-service refactor plan with the backend team
### Project Alpha
- Project kick-off meeting
#### Progress follow-up
- Sent out the data-entry template
```

- File name format: `YYYYMMDD-YYYYMMDD.md`, covering Monday to Sunday, for example `20261109-20261115.md`. The first line is a week title such as `20261109~20261115 (2026W46)`.
- Week labels use the ISO basic format throughout, such as `2026W46`.

Three rules are enough to read a journal:

1. A `##` heading carrying a date is a day heading. `20261109 (Monday)` and `20261109（星期一）` both work, as do common variants such as `2026-11-11`, `11-11`, `11/09` and weekday-only headings.
2. A `###` to `######` heading is a work item. Its level is the heading level; its parent is the nearest shallower work-item heading above it on the same day.
3. Bullet lines under a work-item heading are its records; `*` and `+` markers and indentation are tolerated. Everything else is same-day prose.
4. A record may end with a work-hour token: one whitespace, then `2.5h` or `2.5小时` (case-insensitive, optional spaces before the unit, optional trailing punctuation). The value is that item's hours for that day; several lines on the same day are summed. A token in the middle of a sentence, or written without the separating whitespace (`方案2.5h`), is plain text. Tokens accept 0–24 hours per line; anything outside that range is ignored.

### Status derivation

Status is never stored; it is recomputed from the journal records.

- No records for an item: **Not Started**. At least one record: **In Progress**.
- A content line that is exactly `done` or `closed` (Chinese `完成` / `办结` also accepted) marks the item **Done**.
- A content line that is exactly `blocked` (Chinese `阻塞` also accepted) marks it **Blocked**.
- List markers and trailing punctuation are ignored. The last record in chronological order wins: a normal record written after Done reopens the item, and one written after Blocked lifts the block.
- A marker word inside a longer sentence does not count, and an empty bullet is not a record.
- Work-hour tokens do not affect status derivation. A line such as `done 2h` is not a marker (the whole line must be exactly the marker word), and an hour-only line written after Done reopens the item like any other plain record.

### Work hours

Work-hour entries stay in the weekly journal - the same single source of truth as status. The Gantt **Work-hour heatmap** scheme reads them and colors one cell per day:

- Cell intensity = that day's hours ÷ the daily target. Five equal steps: under 25%, 25–50%, 50–75%, 75–100%, and at/over the target (accent color at 20/40/60/80/100%); values above the target are capped visually while the tooltip still shows the real number and percentage.
- Days with no records stay blank. Days that were touched (a heading, a check-in, a status marker) but have no hour token get a 10% neutral gray cell, so "not filled in" is not confused with "no work". An explicit `0h` shares that neutral cell; its tooltip still says 0h.
- A parent row shows its own hours plus its direct children's hours; because each child already includes its own descendants, the rule applies level by level.
- The daily target is a setting (default 8 hours; clamped to 1–24). Only the heatmap scheme uses it; the other three schemes are unchanged.
- Hover any cell for the date, hours, target and percentage.

### Bilingual data

The parser accepts both languages and normalizes them to the same values, while write-back keeps whichever dialect the document already uses:

- Ledger headers accept `Outline Number` / `Work Item` / `Project` / `Roles` / `Type` / `Plan Start` / `Plan End` and the Chinese equivalents `层级编号` / `工作项` / `项目` / `角色` / `类型` / `计划开始` / `计划结束`, case-insensitively.
- Status words accept `done` / `closed` / `blocked` and `完成` / `办结` / `阻塞`.
- Work-hour tokens accept `h` and `小时` (for example `2.5h` / `2.5小时`).
- Day headings accept English weekday names and Chinese weekday suffixes.
- The config vocabulary section accepts `## Roles` with `Name` / `Description` and `## 角色` with `名称` / `说明`.
- Existing Chinese headers need no renaming: every write-back preserves the file's own dialect.

## Development

### Build and test

```bash
npm ci
npm run build   # type check + production bundle into dist/
npm run dev     # esbuild watch build, no type check
npm test        # full test suite
```

- The build runs `tsc -noEmit -skipLibCheck` followed by esbuild, with `obsidian` and the CodeMirror packages kept external. The output is `main.js`, `manifest.json` and `styles.css` under `dist/`; use `PL_OUT_DIR` to choose another output directory.
- `npm test` runs the full suite and passes on a clean checkout. The sample-data tests (`tests/samples.test.ts` for the English dialect, `tests/dialect-samples.test.ts` for the Chinese dialect) read the fixtures checked in under `tests/fixtures/en/` and `tests/fixtures/zh/`, so on a fresh clone they run like every other test and nothing is skipped. Coverage includes ledger and journal parsing, outline-number integrity and repair, inheritance and overrides, status derivation, write-back safety, edge cases, seeded fuzzing, performance, editor helper logic, internationalization and the bilingual data dialect.

### Project layout

- Code size: 42 files (src 20 + tests 14 + .debug 6 + styles.css + esbuild.mjs), plus 12 sample data files under `tests/fixtures/` that the tests read.
- `src/` holds the plugin source and `tests/` the tests. `.debug/` holds development-time scripts that are not distributed with the plugin build: its `.mjs` scripts require Obsidian to be started with `--remote-debugging-port=8123` and act on the first Obsidian window found on that port, whichever vault it has open; its `.ps1` scripts are Windows-only desktop helpers (focusing the window, mouse clicks, key strokes, screen capture).
- The modules provided by the host and kept external are `obsidian`, `@codemirror/state` and `@codemirror/view`; `main.js` bundles no third-party code.

## Supported versions

- Current version: **0.3.0**.
- Minimum Obsidian version: **1.8.7**, as declared by `minAppVersion` in `manifest.json`. The plugin uses `getLanguage` for host-language detection, which first appeared in 1.8.7 (`removeCommand`, used on startup, requires 1.7.2).
- Desktop only: the manifest sets `isDesktopOnly: true`.
- Interface-language auto-detection uses the host language API when available; on older hosts it falls back to English. English or Chinese can always be chosen manually in settings.
- Newer host capabilities are used behind feature detection, with a fallback when unavailable.

## License

Prism Log is released under the [MIT License](LICENSE); the license text is in the repository root.

- **Runtime:** zero third-party dependencies. The modules provided by the host and kept external are `obsidian`, `@codemirror/state` and `@codemirror/view`; `main.js` bundles no third-party code.
- **Build time:** the toolchain consists of TypeScript, esbuild, Node type definitions and the CodeMirror type packages, all under MIT or Apache-2.0 licenses.
- **No copyleft:** no GPL, AGPL, LGPL or MPL components are used.
