# The isolated page is opened on localhost, not 127.0.0.1

Opening `http://127.0.0.1:<port>/` lands on `localhost` still asking for the access code, after the
right code was submitted. Open `http://localhost:<port>/` first. The code is in
`$HOME/.local/state/claudar/access-code` of the throwaway `HOME`.
