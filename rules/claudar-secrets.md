## sudo and secrets go through Claudar

Installed by Claudar's `install.sh`. A password or a token never transits the transcript or the
shell history. **Load the `claudar:claudar-secret` skill before `sudo` or before asking for one.**

Never read the value back and never copy its content into a command line or a log.
A destructive command stays confirmed with the developer, password or not.
The `claudar-secret` skill has the exit codes and the rest.
