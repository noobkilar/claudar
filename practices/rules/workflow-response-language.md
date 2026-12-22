## Response language, and the language of files

**Reply in the language the user writes in.** An error, a log or a query they paste is not them
speaking: it never switches the language.

The `response-language.mjs` hook (in `practices/hooks/`) guesses the language each turn. To stop it guessing,
write `French` or `English` to `~/.config/claudar/response-language` (`auto`, or no file, guesses).

**Everything written to disk is in English**: instruction files, rules, skills, docs, code
comments, commit messages. Conversation in the user's language, files in English, in the same
session, without conflict.

A team may set another language for its tracker or its pull requests, where its readers are; say
so in a repo rule, and it wins there.
