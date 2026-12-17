# Argo · read-only school agenda for Wollie

[![Install in Wollie](https://simonerom.github.io/Wollie-releases/install/badge.svg)](https://simonerom.github.io/Wollie-releases/install/#simonerom/Wollie-App-Argo/0.2.0)

## Install

This preview requires a compatible Apple client, a Wollie server with mini/read-v1 over HTTPS and at least one school already linked on that server. In Apps, review the publisher, select the schools to share and confirm. Only the selected schools can be read. You can revoke access at any time.

When installing manually, use `simonerom/Wollie-App-Argo` and version `0.2.0`. Verify the downloaded app.wollie asset with `python -m wollie_sdk.mini_cli verify app.wollie`. The client and host must both support this preview. A link alone never grants access.

A school agenda built against Wollie's mini/read-v1 development SDK. It has no affiliation with Argo Software. No private Wollie source or account is required to develop or test it. The workflow/v1-only client cannot load this preview contract.

## Try it locally

Use Python 3.11+, Docker and the [preview SDK](https://github.com/simonerom/Wollie-SDK/blob/v0.3.0/MINI_LAB.md).

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install https://github.com/simonerom/Wollie-SDK/archive/refs/tags/v0.3.0.zip
docker pull node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070
python -m unittest -v test_argo
python -m wollie_sdk.mini_cli preview . --out preview.html
```

Open preview.html. Switch between two fictional schools, select 1C at each, filter events by family visibility and try the empty class 3B. The interface uses Italian labels. An unknown visibility is excluded from both the visible and hidden filters. UTC times are rendered for Europe/Rome. Local timestamps without an offset are treated as school time.

## Files and permissions

- manifest.json declares two tools and three exact read routes. The host chooses the reference date and authorized school.
- backend.js relies on a compatible host to check the school, year and class on each calendar request. In offline fixtures it checks these directly. It maps the provider response into a small calendar. It does not expose provider event keys to the UI.
- index.html owns the UI, including school and class selectors. It only uses the public Wollie bridge.
- connector.json is a proposed operator policy. It stays outside the app package. A host must review and independently pin it before connecting an account. It specifies read parameters, session handling, teacher role, response fields and a class membership constraint.
- fixtures.json contains only fictional examples. The SDK cannot use these to access a school. Do not add tokens, records or account identifiers.

The pilot supports the provider's calendar window for the selected date. It does not load student rosters, marks or attendance, edit records or schedule notifications. A host that offers existing OAuth connections remains responsible for authorization, expiry, refresh and account isolation. Changing a connector requires a separate review even when the app is signed.
