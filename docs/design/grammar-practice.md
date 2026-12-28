# How grammar practice chooses what to revisit

[User guide](../README.md) · [Architecture](../architecture.md) · [Practice tests](../../src/lib/grammarPractice.test.ts)

A learner who asks about the French conditional has shown interest in
it. A learner who writes _je voudrais_ in the right context has shown
they can use it. The app tracks those events separately so that reading
an example never earns credit for writing one.

## What changes a score

A higher score gives a construction more chances to appear in future
replies. Scores range from 0 to 6. **Settings → Chat → Practice history**
shows the latest interest, mistake, correct use, and example for each
construction.

| Event                                        | Effect                                                             |
| -------------------------------------------- | ------------------------------------------------------------------ |
| Looking up a construction or asking about it | Can start a topic at 1. Repeated lookups do not accumulate points. |
| Making a verified mistake                    | Adds 2 points.                                                     |
| Using an active construction correctly       | Subtracts 1 point. At 0 the topic leaves rotation.                 |
| Reading a verified example in a reply        | Records exposure without changing the score.                       |
| Hiding or restoring a topic                  | Changes eligibility while preserving the evidence.                 |

The [history module](../../src/lib/grammarHistory.ts) reconstructs scores
from the last 60 days of observations. This also lets two offline
devices contribute independent changes without replacing each other’s
scores.

## Checking a proposed correction

One [regression test](../../src/lib/grammarPractice.test.ts) uses a
sentence with two different agreement errors.

|            | Sentence                                             |
| ---------- | ---------------------------------------------------- |
| Learner    | Je **va** au marché et mon frère **vont** à la gare. |
| Correction | Je **vais** au marché et mon frère **va** à la gare. |

A model could propose changing _vont_ to _vais_. Both words occur in
the pair of sentences, but they belong to different clauses.
[The grader](../../src/lib/grammarPractice.ts) aligns the original and
corrected tokens around unchanged text. It accepts _va → vais_ and
_vont → va_ in their respective positions and rejects the crossed pair.

For eligible new writing, the answering provider can propose up to
three constructions. The app checks each proposed edit against the
visible correction. When no correction is available, it requests one
independent proofread for all proposed edits, withholding the suggested
changes. For a correct use, another check must locate the entire
construction in the learner’s text. All active topics are eligible.

This work can use API credit even if visible corrections are off.
Attachments, folded pastes, and reruns are excluded. A failed check
leaves the chat reply intact.

## How questions become practice topics

[Interest detection](../../src/lib/grammarInterests.ts) distinguishes a
question about a language from a passing mention. “Why does French use
the subjunctive here?” can lead to practice. “I like French music” does
not. The subject can differ from the chat’s reply language. Short
follow-ups can inherit a language hint from the preceding answer.

An explicit lookup keeps the selected occurrence in context. For a
construction, the model identifies its fixed parts before naming the
rule. Only the label goes into practice history. A preview alone has no
effect. Repeated words in a paragraph, competing interpretations, and
multiple proposed labels trigger a second check against the excerpt.

## Choosing the next example

[The scheduler](../../src/lib/grammarRotation.ts) favors higher scores
and leaves two replies between suggestions of the same construction.
Guidance from the shared service can filter out broad topics and space
related rules apart. A chat or news reply can include a suggested
construction alongside vocabulary due for review.

The provider may check up to 4,000 characters of reply prose for an
example. The cited excerpt must appear verbatim and contain each
required part. The schedule advances after a successful reply even if
the model skipped the suggestion or verification failed.

## History and sync

- **Review past chats** in **Settings → Chat** sends excerpts of retained
  study messages, corrections, and answered notes to the current provider,
  five items at a time. [Review](../../src/lib/grammarReview.ts) saves
  progress after each batch. It skips completed items and deliberate
  abstentions, retries malformed results, and adds interests only.
  Existing card labels can be imported locally. Undated items use the
  import date.
- **Sync** exchanges language codes, rule labels, event types, score
  changes, timestamps, random event and lookup IDs, import flags, and
  practice guidance with the private vocabulary service. The grammar
  journal excludes chat text, corrections, and temporary templates.
  Unsent events retry on reconnect. Stable IDs let a device retry after
  losing an acknowledgement.
- **Spacing and preferences** travel separately from scores. The service
  keeps the two latest suggestions or rests per language. Hide and
  Restore choices expire with the 60-day history.
- **Android recovery** retains the original language and suggestion with
  a pending reply. [The recovery path](../../src/lib/native-turns.svelte.ts)
  skips grading if the provider, server origin, or model changed.
