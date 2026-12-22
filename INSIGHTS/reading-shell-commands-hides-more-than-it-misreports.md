# A shell reader fails by dropping commands, not by misreading them

The Effects addon reads commands without running them. Its first version passed its tests while
whole changes vanished: a `cd` inside `( )` or `if` moved later paths under `/tmp`; a backslash
in single quotes, `((x<<2))` or an apostrophe in a heredoc swallowed the rest of the command;
`bash -c '…' > file` lost the file; `xargs rm` had no operand to report.

Test a new rule with what follows the construct (`<construct>; rm -rf build` must still report),
and prefer « unknown » to nothing whenever a value cannot be read.
