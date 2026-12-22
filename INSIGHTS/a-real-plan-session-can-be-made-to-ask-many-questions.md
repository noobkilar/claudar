# Many real questions on a throwaway Claudar, without a real feature

- `start_work` through `/mcp?o=o1` puts the request text in the plan session's mission file: a request saying "call AskUserQuestion once per probe, one at a time, 22 probes" is obeyed. Answer each with `answer_question` (`toolUseId` is the last `AskUserQuestion` tool_use with no `tool_result` in the child's transcript; `list_sessions` gives the child id).
- The session ends with no proofs afterwards: the engine logs `fail` and opens a retry plan session at once. Call `stop_work` as soon as the loop ends, or each retry runs the probes again.
- A verdict cannot carry control characters on a plan gate: `claudar-gate fail plan` answers `unknown_gate: gate plan is proven by a plan`, and the file must sit in the gate's folder. To see the CLI print one, edit `state.json` with the server stopped.
- `herdr --session <name> server` under the throwaway `HOME` keeps its sockets in that `HOME`: stop it with `HOME=<throwaway> herdr --session <name> server stop`.
