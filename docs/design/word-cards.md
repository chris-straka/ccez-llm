# Word cards

[User guide](../README.md) · [Try the café example](../../README.md#try-the-local-demo) · [Lookup implementation](../architecture.md#looking-up-a-word)

A word card answers two questions a dictionary entry alone can leave
open. Which form am I looking at? What does it mean in this sentence?

For example, in _Wir sind spazieren gegangen_, the card for _gegangen_
can identify the verb _gehen_, connect _sind … gegangen_ as the perfect
tense, and translate _sind spazieren gegangen_ as “went for a walk.”
The literal meaning of a word and the meaning of the phrase have
separate places on the card.

## How to read a card

- The heading gives the word’s meaning. A phrase below it shows how the
  surrounding words change or complete that meaning.
- Colored pieces identify the stem, prefixes, and endings. A verb can
  carry an irregular marker, and a noun can show its gender.
- When several words work together, the card can name the construction,
  show its words in context, and give a word-for-word gloss. A warning
  is reserved for a specific trap, such as a change of meaning with a
  different preposition.
- Star the word to mark it for practice. On a computer, press **R** in
  the open card to ask about its explanation.

## Dictionary and model contributions

[Dictionary packs](../../scripts/dict-pack.ts) store information about
individual forms. The [morphology builder](../../scripts/dict-morph.ts)
uses inflection tables to identify stems and endings, and Wiktionary
etymology templates for derivations. A pack can supply an early meaning,
a base word, and a split while the model reads the sentence.

When a split is known, the card keeps those pieces and asks the model
for notes. Japanese uses a tokenizer. Arabic vowels and Chinese pinyin
can require model input. A form with competing base words waits for a
contextual answer. The browser version uses the model without native
dictionary packs.

## Managing downloads

In the installed app, open **Settings → Chat → Dictionaries**.
Open **Manage dictionaries** to filter languages, see sizes and remove
packs stored by LLM. With the shared service installed, **Words** marks
languages it manages on Android or Mac. LLM leaves existing copies in
place until you choose to remove them. On Mac, downloading a missing
Words language installs it in the shared folder. Languages outside the Words list
stay available for manual download.

On a standalone installation, **Download dictionaries automatically**
fetches a pack on first use. Removing one excludes it from automatic
downloads until you add it again.
