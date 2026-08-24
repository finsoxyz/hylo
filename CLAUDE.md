## Project: Gradation

A course that builds native metric intuition. Not a conversion trainer.
Vanilla HTML + ES modules. No build step, no bundler, no framework.
Deploys to GitHub Pages under a subpath.

### Inviolable product rules

1. No conversion tables, conversion widgets, or conversion practice anywhere.
2. Imperial equivalents appear ONLY in error-contingent feedback: after a bad
   miss, deferred to the end of a drill block, once per anchor maximum.
   Once a unit is marked done, imperial equivalents for that unit are
   permanently suppressed.
3. The correction panel names the reasoning error. It never states an
   imperial figure.
4. Teaching content is at least half the product. Every unit needs a minimum
   of two `explain` segments with prose and an inline SVG visual.

### Technical rules

5. All paths are relative. Never a leading slash in src, href, or import.
   A leading slash breaks the GitHub Pages subpath deploy.
6. localStorage keys are versioned. Changing a key shape requires a migration.
7. Node and npm exist in this repo for verification tooling only. Nothing in
   node_modules ships. The site must run by opening index.html.

### Language rules

8. No em dashes anywhere, in code comments, UI copy, or commit messages.
9. Banned vocabulary in all user-facing copy: calibrated, order, embark. (overly thematic words can be confusing to the user and is advised against in favor for regular lexis)

### Verification

Run `npm run check` after every change. Do not report a task complete until
it passes. If it fails, fix the code, not the check.