## AI attribution on commits

**Every commit an agent authors carries the trailer**, naming the model actually running:

```
Co-Authored-By: Claude <model name> <noreply@anthropic.com>
```

**A commit made from the shell gets nothing automatically.** Put the trailer in the message body,
or amend it on, then verify it landed. Put it at the end of the pull request description too.

**Never add it with a git hook.** Only the agent that wrote the commit adds it.

Load the `commits-and-branches` skill before a commit or a pull request.
