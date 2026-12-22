---
name: code-naming
description: Use before naming a variable, function, type or test, or making a naming remark in review. What proves a name wrong, finding versus preference.
---

# Naming

The rule is `workflow-code-naming`. This is the table behind it.

> A name is wrong when the code **proves** it wrong. It is not wrong because someone would have
> picked another one.

## Proof, not preference

`$orderList` and `$orders` are both fine. `$order` holding forty rows is a finding, because the
next line disproves the name. Report the proof, never the preference: "this is called `$user`
and holds a collection of accounts, three lines down" ends the discussion; "rename this" starts one.

## The failure modes, all decidable by reading

| Failure | What proves it | Instead |
|---|---|---|
| **The name lies about cardinality** | it is iterated, counted, or assigned an array | `orders`, `orderIds` |
| **The name contradicts the type** | `count` holds a string, `date` holds a timestamp, `id` holds an object | say what it is |
| **A placeholder survived** | `d`, `tmp`, `data2`, `foo`, `res`, `x` outside a two-line scope | anything the next reader can resolve |
| **A boolean lacks `is` or `has`** | its type is boolean; the prefix is the rule. Exceptions: a permission check (`can...`), a name imposed by code you do not own | `isActive`, `hasAccess` |
| **A verb says nothing** | `handle()`, `process()`, `manage()`, `execute()` | the actual verb: `revokeAccessToken()` |
| **The name leaves the domain vocabulary** | the surrounding code, the table and the ticket say `customer`; this says `user` | the word the domain already uses |
| **An abbreviation nobody else uses** | it appears once in the codebase | spell it, or use the one the codebase standardised |

A single-letter loop index and a parameter in a one-line callback are **not** findings. Scope is
the discriminator: a name only has to survive as far as its reader's eye.

## Per kind

- **Variables and properties**: a noun, plural when it holds many; a quantity says its unit
  (`delayDays`, not `delay`).
- **Functions and methods**: a verb phrase. Keep queries and commands apart, because mixing them
  is how `getX()` ends up writing to the database. A query is named for what it returns and must
  not write (`findByAccount()`, `isLocked()`); a command is named for what it changes
  (`lockPeriod()`).
- **Types**: the thing, not its role in one call site. `Customer`, not `CustomerData`. Drop
  `Interface`, `Type`, `Object`, `Info` suffixes unless the codebase standardises one.
- **Tests**: say what is proven, as a sentence: `rejects an overlapping request`.

## In review

- **Say the proof.** "Rename this" is an opinion. "This is called `user` and holds a collection
  of customers, three lines down" is a fact.
- **A name the code proves wrong blocks**: it is a written rule broken on a changed line.
  A name you would merely have picked differently is a suggestion, never a finding.
- **Never a sweep.** A diff of thirty renames is one nobody can review.
