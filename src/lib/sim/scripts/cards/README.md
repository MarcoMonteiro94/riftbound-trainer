Card scripts, one module per card (or family of identical cards). `index.ts` builds
`CARD_SCRIPTS`, the validated registry keyed by card name; `toCardDefinition` attaches a card's
script abilities to its definition.

Add new modules to `modules.ts` and run `pnpm cards:coverage` to refresh the report.
