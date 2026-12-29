# Care rules changelog

## 2026-12-29 - AW-11: apple, pear, plum, cherry

Added `apple.json` (11 rules), `pear.json` (9), `plum.json` (7), `cherry.json` (7).

- Pruning (dormant, formative with age bounds, summer or post-harvest), fertilizing
  (timing and purpose only), spraying (timing and purpose only, `safety: "label-notice"`),
  watering of young trees, harvest windows.
- Apple and pear declare the `summer`, `autumn` and `winter` variety groups; harvest
  rules differ by group. Plum and cherry declare no groups.
- Every rule records its source (title, URL) and retrieval date 2026-12-29.
- Where sources disagreed (stone-fruit pruning season, apple harvest timing) the
  narrower window was used and the rule's `reason` says so.
- Calendar windows for spraying are approximations of phenological stages for
  central Lithuania (LT-central) and need agronomist review.

### 2026-12-29 - AW-11 content QA fixes

- `source` now matches the document that supports each window: LAMMC pear guidance
  for `apple.prune.dormant`, `apple.prune.formative`; LAMMC plum guidance for
  `plum.prune.young`, `plum.prune.summer`. RHS dates are labelled "RHS (UK)" in reasons.
- Removed unsourced claims from reasons (storage and ripening advice, "dry day").
  Anonymous "general sources" wording replaced by the named VLE article, labelled as context.
- `apple.harvest.summer` narrowed to 08-21..08-31; `plum.prune.summer` to 07-15..07-31.
- `apple.prune.formative` timing is stated as inferred from pome-fruit guidance.
- Lithuanian wording fixes: `vilkūgliai`, `sidabraligė`, `reikalauja laistymo`.

### 2026-12-29 - AW-16: dataset lint fixes

Found by the new lint (`src/lib/care/dataset-lint.test.ts`):

- `apple.json`, `pear.json`, `plum.json`, `cherry.json`: `catalogName` set to the existing
  plant-catalog names (Obelis, Kriaušė, Slyva, Vyšnia); it was `null` although the catalog has these entries.
- `raspberry.fertilize.nitrogen-spring` (`reason.lt`): "didesnės normos" (a dose word) reworded to
  "daugiau trąšų". Meaning unchanged; the English text already avoided the word.
