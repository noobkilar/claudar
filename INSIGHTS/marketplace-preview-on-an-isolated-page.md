# Previewing a marketplace addon on the isolated page

The page only clones `https` and `ssh` addresses, so a local catalog folder is refused. Put a fake
`ssh` first on the isolated server's `PATH` and add the catalog as `ssh://git@fake.invalid/<folder>`:

```sh
#!/bin/sh
for last; do :; done
exec sh -c "$last"
```

git then runs `git-upload-pack` locally, through the real preview and install routes.
