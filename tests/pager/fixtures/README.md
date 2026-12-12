# Pager test set

Rule 3 of 4.0: our pages match Final Draft's. Target: 18 of 20 real scripts page-exact.

Each script is two files made by `scripts/pager-fixture.mjs` from one Final Draft file:

- `<name>.fdx`: the script, with Final Draft's own page and element settings.
- `<name>.expected.json`: page count and the first body line of each page from Final Draft's PDF.

Add one:

```
node scripts/pager-fixture.mjs erotomania-d3 ~/Desktop/Erotomania.fdx ~/Desktop/Erotomania.pdf
npx vitest run tests/pager
```

Wanted: a mix of features, shorts, TV, dialogue-heavy and action-heavy scripts, at least one with locked A-pages and coloured revisions, one A4. Only scripts we're allowed to keep in a private repo.
