# The marketplace routes answer `page_only` to a plain curl

`POST /marketplace/*` asks for what only a browser sends: besides `x-claudar-secret` and `origin`,
add `-H 'sec-fetch-mode: cors'`, as `test/addons-api-rig.mjs` does in `rig.page`. Without it the
answer is `{"code":"page_only"}`, and `GET /x/<id>/…` of the addon then says `not_found`.
