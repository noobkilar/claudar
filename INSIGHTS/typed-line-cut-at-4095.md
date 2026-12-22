# A long command typed into a new herdr tab is cut at 4095 bytes

Seen with herdr 0.9.5 and bash on WSL. Text sent before the shell is ready sits in the terminal's
line buffer, which keeps 4095 bytes: the rest is dropped and the shell waits at `>`. A warm shell
takes the same line whole, so a launch can pass once and fail on a new workstation. The launcher
refuses a longer line: put long arguments in a file the shell reads back.
